package expo.modules.strongroomvault.core

import java.security.MessageDigest

/** How many of each kind of entry there are. Tombstones (and so the key-check record) never count. */
data class EntryCounts(val logins: Int = 0, val cards: Int = 0, val notes: Int = 0, val passes: Int = 0) {
  companion object {
    fun of(entries: Iterable<Entry>): EntryCounts {
      var logins = 0
      var cards = 0
      var notes = 0
      var passes = 0
      for (e in entries) {
        when (e) {
          is Entry.Login -> logins++
          is Entry.Card -> cards++
          is Entry.Note -> notes++
          is Entry.Pass -> passes++
          is Entry.Deleted -> Unit
        }
      }
      return EntryCounts(logins, cards, notes, passes)
    }
  }
}

/**
 * The server copy as a new phone would pull it, opened with this phone's vault key. [opened] counts every row that opens (tombstones too),
 * [unreadable] the rows that don't open or carry no usable ciphertext, and [sameHeader] says whether the server holds this phone's vault settings.
 * Counts only: nothing opened here is kept.
 */
data class ServerCopy(val counts: EntryCounts, val opened: Int, val unreadable: Int, val sameHeader: Boolean)

/** "Can I get back in?" (P19): checks that change nothing, on this phone or on the server. Pure; the crypto comes in as [open] and an unwrapped key. */
object RecoveryCheck {
  /** [rows] are the pulled (id, ciphertext) pairs, a null ciphertext for a row with none usable; [skipped] the rows the pull already refused. */
  fun serverCopy(rows: List<Pair<String, ByteArray?>>, skipped: Int, sameHeader: Boolean, open: (id: String, sealed: ByteArray) -> Entry?): ServerCopy {
    var opened = 0
    var unreadable = skipped
    val entries = rows.asSequence().mapNotNull { (id, sealed) ->
      val e = sealed?.let { open(id, it) }
      if (e == null) unreadable++ else opened++
      e
    }
    return ServerCopy(EntryCounts.of(entries.asIterable()), opened, unreadable, sameHeader)
  }

  /** True only when the key a recovery key unwrapped ([unwrapped], null when it opened nothing) is exactly [vaultKey], the key in use. [unwrapped] is zeroed. */
  fun proves(unwrapped: ByteArray?, vaultKey: ByteArray): Boolean {
    if (unwrapped == null) return false
    try {
      return MessageDigest.isEqual(unwrapped, vaultKey)
    } finally {
      unwrapped.fill(0)
    }
  }
}
