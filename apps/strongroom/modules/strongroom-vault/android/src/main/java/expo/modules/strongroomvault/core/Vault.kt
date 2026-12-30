package expo.modules.strongroomvault.core

import java.security.MessageDigest
import java.util.UUID

// Reserved id of the tombstone setUp writes, so unlockWithKey always has a record to verify a key against.
internal const val KEY_CHECK_ID = "key-check"

// Then a login's id: the new password a fix made here, stamped 0 until the site has taken it and then with that time. Not an id the server
// accepts, so like the key check it is only on this phone and in its backup file.
private const val NEW_PASSWORD = "new-password/"

// How long after that another device that still has the old password can put it back and be noticed.
private const val KEEP_ACCEPTED_MS = 30 * 24 * 60 * 60_000L

private fun reserved(id: String?) = id == KEY_CHECK_ID || id?.startsWith(NEW_PASSWORD) == true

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

  @Synchronized fun rows(): List<Row> {
    val vault = contents()
    return vault.entries.mapNotNull { (id, e) ->
      when (e) {
        is Entry.Login -> Row(id, "login", if (vault.isKept(id)) OldPassword.label(e.name) else e.name, if (SignUps.unfinished(e)) SignUps.LABEL else e.username)
        is Entry.Card -> Row(id, "card", e.name, "\u2022\u2022\u2022\u2022 " + e.number.filter(Char::isDigit).takeLast(4))
        is Entry.Note -> Row(id, "note", e.name, "")
        is Entry.Pass -> Row(id, "pass", e.name, "")
        is Entry.Deleted -> null
      }
    }.sortedWith(compareBy({ it.name.lowercase() }, { it.id }))
  }

  @Synchronized fun get(id: String): Entry? {
    val k = requireKey()
    return store.all()[id]?.takeUnless { reserved(id) }?.let { VaultFormat.openEntry(k, id, it) }?.takeIf { it !is Entry.Deleted }
  }

  @Synchronized fun all(): Map<String, Entry> {
    val k = requireKey()
    return store.all().mapNotNull { (id, sealed) ->
      if (reserved(id)) null else VaultFormat.openEntry(k, id, sealed)?.takeIf { it !is Entry.Deleted }?.let { id to it }
    }.toMap()
  }

  @Synchronized fun put(id: String?, e: Entry): String {
    val k = requireKey()
    require(!reserved(id)) { "reserved id" }
    val rid = id ?: UUID.randomUUID().toString()
    store.putAll(mapOf(rid to VaultFormat.sealEntry(k, rid, e.stamped(clock()))))
    return rid
  }

  @Synchronized fun delete(id: String) {
    val k = requireKey()
    require(!reserved(id)) { "reserved id" }
    val made = (NEW_PASSWORD + id).takeUnless { free(k, it) }
    putSealed(k, *listOfNotNull(id, made).map { it to Entry.Deleted(clock()) }.toTypedArray())
  }

  /**
   * A new password for a login, its old one kept beside it as [OldPassword] and the new one kept once more for this phone only, all in one
   * transaction: no moment and no failed write leaves only the new one, which the site may not have, and another device that writes the old
   * one back can't make the new one disappear. Refused while an earlier fix waits, or when this version can't read what it would replace.
   */
  @Synchronized fun replacePassword(id: String, password: String) {
    val k = requireKey()
    val vault = contents()
    val login = vault.entries[id] as? Entry.Login ?: throw IllegalStateException("login gone")
    val oldId = OldPassword.ids(k)(id)
    check(id !in vault.waiting && free(k, oldId)) { "new password waiting" }
    putSealed(
      k,
      oldId to OldPassword.of(login).stamped(clock()),
      NEW_PASSWORD + id to OldPassword.newOne(login, password),
      id to login.copy(password = password, updatedAt = later(login)),
    )
  }

  private fun free(k: ByteArray, recordId: String) = store.all()[recordId].let { it == null || VaultFormat.openEntry(k, recordId, it) is Entry.Deleted }

  // Never the kept old password's own stamp, because entries that share one count as an import and deleting that would take both. And later
  // than a login stamped by a device whose clock is ahead, so this stays the newest edit.
  private fun later(login: Entry.Login) = maxOf(clock(), login.updatedAt) + 1

  @Synchronized fun contents(): Contents {
    val entries = all()
    val k = requireKey()
    val records = store.all()
    val oldIds = OldPassword.ids(k)
    val waiting = HashMap<String, Waiting>()
    for ((id, login) in entries) {
      if (login !is Entry.Login) continue
      val oldId = oldIds(id)
      val old = (entries[oldId] as? Entry.Login)?.password
      val copy = records[NEW_PASSWORD + id]?.let { VaultFormat.openEntry(k, NEW_PASSWORD + id, it) as? Entry.Login }
      val made = copy?.password
      // With the old one deleted and the new one in the login, nothing is left to do.
      if (old != null || (made != null && made != login.password)) {
        waiting[id] = Waiting(oldId.takeIf { old != null }, old, made, login.password, accepted = old == null && copy!!.updatedAt > 0)
      }
    }
    return Contents(entries, waiting)
  }

  /**
   * After every write, unlock and sync: drops this phone's copy of a new password [KEEP_ACCEPTED_MS] after the site took it. A fix finished by
   * deleting the old password by hand counts from here. A copy its login no longer holds stays until the person chooses. One whose login was
   * deleted elsewhere in the middle of a fix becomes a login of its own beside the kept old password, or nobody would ever see it.
   */
  @Synchronized fun forgetFinished() {
    val k = requireKey()
    val vault = contents()
    val oldIds = OldPassword.ids(k)
    val now = clock()
    val writes = ArrayList<Pair<String, Entry>>()
    for ((copyId, sealed) in store.all()) {
      val id = copyId.removePrefix(NEW_PASSWORD)
      if (id == copyId || id in vault.waiting) continue
      val copy = VaultFormat.openEntry(k, copyId, sealed) as? Entry.Login ?: continue
      when {
        copy.updatedAt == 0L && id !in vault.entries && oldIds(id) in vault.entries -> {
          writes += copyId to Entry.Deleted(now)
          writes += UUID.randomUUID().toString() to copy.stamped(now + writes.size) // never one stamp for two: that is an import
        }
        // Also a stamp from a clock that was ahead, which would keep it for as long as the clock was wrong.
        copy.updatedAt == 0L || copy.updatedAt > now -> writes += copyId to copy.stamped(now)
        now - copy.updatedAt >= KEEP_ACCEPTED_MS -> writes += copyId to Entry.Deleted(now)
      }
    }
    if (writes.isNotEmpty()) putSealed(k, *writes.toTypedArray())
  }

  @Synchronized fun oldPasswordId(id: String): String? = OldPassword.ids(requireKey())(id).takeIf { get(it) != null }

  /**
   * The site took the password the login holds: the old one goes, and this phone keeps a copy of the one it took for a while, because another
   * device can still write the old one back. For a login that changed after that, it says the change was wanted, and the copy goes at once.
   * [shown] is what the person was told the login holds, so one another device changed meanwhile is refused, as is one that holds the old
   * password again, and one that is gone, whose old password is the only one left.
   */
  @Synchronized fun acceptNewPassword(id: String, shown: Holds = Holds.NEW) {
    val k = requireKey()
    val vault = contents()
    val login = vault.entries[id] as? Entry.Login ?: throw IllegalStateException("login gone")
    val waiting = vault.waiting[id]
    check(waiting?.holds != Holds.OLD) { "old password back" }
    check(waiting == null || waiting.holds == shown) { "login changed" }
    if (waiting?.accepted == true) return putSealed(k, *finished(k, id))
    putSealed(k, *finished(k, id), NEW_PASSWORD + id to OldPassword.newOne(login, login.password).stamped(clock()))
  }

  /** The new password made on this phone goes back into a login that lost it; what the login holds is kept if no old password is yet. */
  @Synchronized fun putNewPasswordBack(id: String) {
    val k = requireKey()
    val vault = contents()
    val login = vault.entries[id] as? Entry.Login ?: throw IllegalStateException("login gone")
    val made = vault.waiting[id]?.made ?: throw IllegalStateException("new password gone")
    val oldId = OldPassword.ids(k)(id)
    // The old one's stamp comes first, so later() is later than it too: two that share one would count as an import.
    val kept = if (free(k, oldId)) arrayOf(oldId to OldPassword.of(login).stamped(clock())) else emptyArray()
    putSealed(k, *kept, id to login.copy(password = made, updatedAt = later(login)))
  }

  @Synchronized fun restoreOldPassword(id: String) {
    val k = requireKey()
    val vault = contents()
    val login = vault.entries[id] as? Entry.Login ?: throw IllegalStateException("login gone")
    val old = vault.waiting[id]?.old ?: throw IllegalStateException("old password gone")
    putSealed(k, id to login.copy(password = old, updatedAt = later(login)), *finished(k, id))
  }

  /** What ends a fix: the kept old password and this phone's copy of the new one, each as a tombstone. */
  private fun finished(k: ByteArray, id: String): Array<Pair<String, Entry>> =
    listOf(OldPassword.ids(k)(id), NEW_PASSWORD + id).filterNot { free(k, it) }.map { it to Entry.Deleted(clock()) }.toTypedArray()

  private fun putSealed(k: ByteArray, vararg entries: Pair<String, Entry>) = store.putAll(entries.associate { (id, e) -> id to VaultFormat.sealEntry(k, id, e) })

  /** Seals text this phone keeps outside the vault's records (it is never synced) under the vault key, so only an unlocked vault reads it. */
  @Synchronized fun sealLocal(name: String, text: String): ByteArray = VaultFormat.sealEntry(requireKey(), name, Entry.Note(name, text, clock()))

  /** Null for anything this vault's key didn't seal under [name]. */
  @Synchronized fun openLocal(name: String, sealed: ByteArray): String? = (VaultFormat.openEntry(requireKey(), name, sealed) as? Entry.Note)?.text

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
      require(!reserved(rid)) { "reserved id" }
      sealed[rid] = VaultFormat.sealEntry(k, rid, e.stamped(if (id == null) now else now + 1))
    }
    store.putAll(sealed)
    return now
  }

  // An import is the set of entries sharing putMany's stamp; an edit restamps an entry and takes it out. Only putMany shares stamps (bar two autofill saves in one ms), so a shared one counts even if [known] lacks it.
  @Synchronized fun imports(known: Set<Long>): List<Pair<Long, Int>> =
    all().values.groupingBy { it.updatedAt }.eachCount().filter { (at, n) -> n > 1 || at in known }.toList().sortedByDescending { it.first }

  // Tombstones keep the import's stamp: sync's tie goes to the delete, so untouched copies elsewhere go too, while an edit not yet pulled is newer and wins.
  @Synchronized fun deleteImport(at: Long): Int = deleteWhere(at) { it?.updatedAt == at }

  @Synchronized fun deleteAll(): Int = deleteWhere(clock()) { true }

  // [which] is asked about null for the copy of a new password whose login is gone.
  private fun deleteWhere(stamp: Long, which: (Entry?) -> Boolean): Int {
    val k = requireKey()
    val entries = all()
    val ids = entries.filterValues(which).keys
    val made = store.all().keys.filter { it.startsWith(NEW_PASSWORD) && which(entries[it.removePrefix(NEW_PASSWORD)]) }
    store.putAll((ids + made).associateWith { VaultFormat.sealEntry(k, it, Entry.Deleted(stamp)) })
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
