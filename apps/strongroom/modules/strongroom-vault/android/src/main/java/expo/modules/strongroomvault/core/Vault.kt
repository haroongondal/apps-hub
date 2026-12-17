package expo.modules.strongroomvault.core

import java.security.MessageDigest
import java.util.UUID

// Reserved id of the tombstone setUp writes, so unlockWithKey always has a record to verify a key against.
internal const val KEY_CHECK_ID = "key-check"

data class Row(val id: String, val type: String, val name: String, val subtitle: String)

/** The unlocked vault. Every member is synchronized so lock() can't zero the key under a seal in flight. [accountKey] reads the Keystore copy (a fresh array). */
class Vault(
  private val store: RecordStore,
  private val clock: () -> Long,
  private val elapsed: () -> Long,
  private val accountKey: () -> ByteArray? = { null },
) {
  private var key: ByteArray? = null
  private var lastUsedAt = 0L
  private var unreadableCount = 0
  private var timeoutMinutes = 5

  /** Called once each time a live session ends (lock, expiry, a key mismatch), never when already locked. Keep it quick: the vault's monitor is held. */
  @Volatile var onLock: (() -> Unit)? = null

  var autoLockMinutes: Int
    @Synchronized get() {
      live()
      return timeoutMinutes
    }
    @Synchronized set(m) {
      require(LockPolicy.validTimeout(m)) { "auto-lock is 1, 5 or 15 minutes" }
      live() // an expired session must not be revived by a longer timeout
      timeoutMinutes = m
    }

  @get:Synchronized val isSetUp: Boolean
    get() {
      live()
      return store.header() != null
    }

  @get:Synchronized val isUnlocked: Boolean get() = live() != null

  @get:Synchronized val unreadable: Int
    get() {
      live()
      return unreadableCount
    }

  @Synchronized fun setUp(password: CharArray, recoveryKey: ByteArray, kdf: KdfParams = KdfParams.DEFAULT) {
    check(store.header() == null) { "already set up" }
    val (header, k) = VaultFormat.create(password, recoveryKey, kdf)
    zeroOnThrow(k) {
      // Record first: a failed write then leaves no header, so setUp can be retried (the retry overwrites an orphan).
      store.putAll(mapOf(KEY_CHECK_ID to VaultFormat.sealEntry(k, KEY_CHECK_ID, Entry.Deleted(clock()))))
      store.putHeader(header.toJson())
      install(k, countUnreadable(k))
    }
  }

  @Synchronized fun unlock(password: CharArray): Boolean {
    val h = header()
    val k = keyed(h) { VaultFormat.unlockWithPassword(h, password, it) } ?: return false
    zeroOnThrow(k) { install(k, countUnreadable(k)) }
    return true
  }

  /** [accountKey] is a typed one, used only on a flagged vault whose Keystore copy is gone. [beforeWrite] gets the new header before it is written; a throw there stops the write (as for changePassword and newRecoveryKey). */
  @Synchronized fun recover(recoveryKey: ByteArray, newPassword: CharArray, accountKey: ByteArray? = null, beforeWrite: (Header) -> Unit = {}): Boolean {
    val h = header()
    val k = VaultFormat.unlockWithRecovery(h, recoveryKey) ?: return false
    zeroOnThrow(k) {
      val bad = countUnreadable(k) // before the header write, so a failed read changes nothing
      val next = keyed(h, accountKey) { VaultFormat.withNewPassword(h, k, newPassword, accountKey = it) }
      beforeWrite(next)
      store.putHeader(next.toJson())
      install(k, bad)
    }
    return true
  }

  @Synchronized fun unlockWithKey(vaultKey: ByteArray): Boolean {
    if (vaultKey.size != VaultFormat.VAULT_KEY_BYTES || store.header() == null) return false
    val k = vaultKey.copyOf()
    return zeroOnThrow(k) {
      val records = store.all()
      val bad = countUnreadable(k, records)
      val opensSomething = bad < records.size
      if (opensSomething) install(k, bad) else k.fill(0)
      opensSomething
    }
  }

  @Synchronized fun touch() {
    if (live() != null) lastUsedAt = elapsed()
  }

  @Synchronized fun lock() {
    val wasLive = key != null
    key?.fill(0)
    key = null
    if (wasLive) onLock?.invoke()
  }

  @Synchronized fun rows(): List<Row> =
    all().mapNotNull { (id, e) ->
      when (e) {
        is Entry.Login -> Row(id, "login", e.name, e.username)
        is Entry.Card -> Row(id, "card", e.name, "\u2022\u2022\u2022\u2022 " + e.number.filter(Char::isDigit).takeLast(4))
        is Entry.Note -> Row(id, "note", e.name, "")
        is Entry.Pass -> Row(id, "pass", e.name, "")
        is Entry.Deleted -> null
      }
    }.sortedWith(compareBy({ it.name.lowercase() }, { it.id }))

  @Synchronized fun get(id: String): Entry? {
    val k = requireKey()
    return store.all()[id]?.let { VaultFormat.openEntry(k, id, it) }?.takeIf { it !is Entry.Deleted }
  }

  @Synchronized fun all(): Map<String, Entry> {
    val k = requireKey()
    return store.all().mapNotNull { (id, sealed) ->
      VaultFormat.openEntry(k, id, sealed)?.takeIf { it !is Entry.Deleted }?.let { id to it }
    }.toMap()
  }

  @Synchronized fun put(id: String?, e: Entry): String {
    val k = requireKey()
    require(id != KEY_CHECK_ID) { "reserved id" }
    val rid = id ?: UUID.randomUUID().toString()
    store.putAll(mapOf(rid to VaultFormat.sealEntry(k, rid, e.stamped(clock()))))
    return rid
  }

  @Synchronized fun delete(id: String) {
    val k = requireKey()
    require(id != KEY_CHECK_ID) { "reserved id" }
    store.putAll(mapOf(id to VaultFormat.sealEntry(k, id, Entry.Deleted(clock()))))
  }

  // Same erased JVM signature as the pairs overload below; the Kotlin name stays putMany for call sites.
  @JvmName("putManyEntries")
  @Synchronized fun putMany(entries: List<Entry>): Long {
    val k = requireKey()
    val now = clock()
    store.putAll(entries.associate {
      val id = UUID.randomUUID().toString()
      id to VaultFormat.sealEntry(k, id, it.stamped(now))
    })
    return now
  }

  /**
   * An import commit in one store transaction (DESIGN §15.5): a null id creates a new
   * entry under the shared import stamp; a set id edits that entry, stamped one ms
   * later so it stays out of the import group (an edit must never be undone as part
   * of the import it joined). Returns the import stamp — the creates' stamp.
   */
  @Synchronized fun putMany(entries: List<Pair<String?, Entry>>): Long {
    val k = requireKey()
    val now = clock()
    val sealed = HashMap<String, ByteArray>()
    for ((id, e) in entries) {
      val rid = id ?: UUID.randomUUID().toString()
      require(rid != KEY_CHECK_ID) { "reserved id" }
      sealed[rid] = VaultFormat.sealEntry(k, rid, e.stamped(if (id == null) now else now + 1))
    }
    store.putAll(sealed)
    return now
  }

  // An import is the set of entries sharing putMany's stamp; an edit restamps an entry and takes it out. Only putMany shares stamps (bar two autofill saves in one ms), so a shared one counts even if [known] lacks it.
  @Synchronized fun imports(known: Set<Long>): List<Pair<Long, Int>> =
    all().values.groupingBy { it.updatedAt }.eachCount().filter { (at, n) -> n > 1 || at in known }.toList().sortedByDescending { it.first }

  // Tombstones keep the import's stamp: sync's tie goes to the delete, so untouched copies elsewhere go too, while an edit not yet pulled is newer and wins.
  @Synchronized fun deleteImport(at: Long): Int = deleteWhere(at) { it.updatedAt == at }

  @Synchronized fun deleteAll(): Int = deleteWhere(clock()) { true }

  private fun deleteWhere(stamp: Long, which: (Entry) -> Boolean): Int {
    val k = requireKey()
    val ids = all().filterValues(which).keys
    store.putAll(ids.associateWith { VaultFormat.sealEntry(k, it, Entry.Deleted(stamp)) })
    return ids.size
  }

  @Synchronized fun changePassword(old: CharArray, new: CharArray, beforeWrite: (Header) -> Unit = {}): Boolean {
    val k = requireKey()
    val h = header()
    if (!passwordMatches(h, old, k)) return false
    val next = keyed(h) { VaultFormat.withNewPassword(h, k, new, accountKey = it) }
    beforeWrite(next)
    store.putHeader(next.toJson())
    return true
  }

  @Synchronized fun newRecoveryKey(password: CharArray, beforeWrite: (Header, ByteArray) -> Unit = { _, _ -> }): ByteArray? {
    val k = requireKey()
    val h = header()
    if (!passwordMatches(h, password, k)) return null
    val recoveryKey = RecoveryKey.generate()
    val next = VaultFormat.withNewRecovery(h, k, recoveryKey)
    beforeWrite(next, recoveryKey)
    store.putHeader(next.toJson())
    return recoveryKey
  }

  @Synchronized fun vaultKeyCopy(password: CharArray): ByteArray? {
    val k = requireKey()
    return if (passwordMatches(header(), password, k)) k.copyOf() else null
  }

  /** For sync, which runs without the password: a copy the caller zeroes, null while locked. Not a use, so it doesn't hold the vault open. */
  @Synchronized fun keyCopy(): ByteArray? = live()?.copyOf()

  /** The sealed backup file (P8): the stored header and the records as they are sealed, with a MAC under the vault key. Needs the vault unlocked. */
  @Synchronized fun backup(): ByteArray {
    val k = requireKey()
    val header = store.header() ?: throw IllegalStateException("not set up")
    return VaultBackup.write(header, store.all(), k)
  }

  /**
   * Installs a backup the caller has opened with VaultBackup.open, on a phone with no vault, and unlocks it; returns how many records don't
   * open on this version (kept unchanged). One atomic write replaces everything, so orphans from an earlier failed restore never mix in.
   * A backup without the key-check record gets one.
   */
  @Synchronized fun installRestored(headerJson: String, records: Map<String, ByteArray>, vaultKey: ByteArray): Int {
    check(store.header() == null) { "already set up" }
    val k = vaultKey.copyOf()
    return zeroOnThrow(k) {
      val keyCheck = if (KEY_CHECK_ID in records) emptyMap() else mapOf(KEY_CHECK_ID to VaultFormat.sealEntry(k, KEY_CHECK_ID, Entry.Deleted(clock())))
      store.replaceAll(headerJson, records + keyCheck)
      val bad = countUnreadable(k)
      install(k, bad)
      bad
    }
  }

  /** "Prove my recovery key": whether [recoveryKey] opens this vault's header to the key in use. Reads only; needs the vault unlocked. */
  @Synchronized fun recoveryKeyOpens(recoveryKey: ByteArray): Boolean {
    val k = requireKey() // first, so a locked vault unwraps nothing
    return RecoveryCheck.proves(VaultFormat.unlockWithRecovery(header(), recoveryKey), k)
  }

  @Synchronized fun opensWith(vaultKey: ByteArray): Boolean =store.all().any { (id, s) -> VaultFormat.openEntry(vaultKey, id, s) != null }

  // The account key goes in only for a flagged header (DESIGN §10), and its copy is zeroed after the one use. [typed] stands in only when the Keystore has none.
  private inline fun <T> keyed(h: Header, typed: ByteArray? = null, block: (ByteArray?) -> T): T {
    val ak = if (h.accountKey) accountKey() ?: typed?.copyOf() else null
    try {
      return block(ak)
    } finally {
      ak?.fill(0)
    }
  }

  private fun header(): Header {
    val json = store.header() ?: throw IllegalStateException("not set up")
    return Header.fromJson(json) ?: throw IllegalStateException("header unreadable")
  }

  // Locks first when the timeout has passed, so nothing is ever served from an expired session.
  private fun live(): ByteArray? {
    val k = key ?: return null
    if (LockPolicy.expired(lastUsedAt, elapsed(), timeoutMinutes)) {
      lock()
      return null
    }
    return k
  }

  private fun requireKey(): ByteArray = live() ?: throw IllegalStateException("locked")

  private fun install(k: ByteArray, unreadable: Int) {
    val now = elapsed()
    key?.fill(0)
    key = k
    unreadableCount = unreadable
    lastUsedAt = now
  }

  private inline fun <T> zeroOnThrow(k: ByteArray, block: () -> T): T =
    try {
      block()
    } catch (e: Exception) {
      k.fill(0)
      throw e
    }

  private fun countUnreadable(k: ByteArray, records: Map<String, ByteArray> = store.all()) =
    records.count { (id, sealed) -> VaultFormat.openEntry(k, id, sealed) == null }

  // A password that unwraps a different key than the one in memory means the session key is wrong: lock.
  private fun passwordMatches(h: Header, password: CharArray, sessionKey: ByteArray): Boolean {
    val derived = keyed(h) { VaultFormat.unlockWithPassword(h, password, it) } ?: return false
    try {
      if (MessageDigest.isEqual(derived, sessionKey)) return true
      lock()
      return false
    } finally {
      derived.fill(0)
    }
  }
}

private fun Entry.stamped(t: Long): Entry = when (this) {
  is Entry.Login -> copy(updatedAt = t)
  is Entry.Card -> copy(updatedAt = t)
  is Entry.Note -> copy(updatedAt = t)
  is Entry.Pass -> copy(updatedAt = t)
  is Entry.Deleted -> copy(updatedAt = t)
}
