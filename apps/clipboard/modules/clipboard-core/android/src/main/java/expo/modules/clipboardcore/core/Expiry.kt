package expo.modules.clipboardcore.core

object Expiry {
  const val DEFAULT_DAYS = 30
  val CHOICES = listOf(7, 30, 90, 365)
  const val CODE_MS = 10 * 60_000L
  private const val DAY_MS = 86_400_000L

  /** The saved retention, or the default when nothing valid is saved. */
  fun days(saved: Int?): Int = saved?.takeIf { it in CHOICES } ?: DEFAULT_DAYS

  // One-time codes go after 10 minutes whatever the setting, pinned or not (a hidden row has no text to keep); a pinned password or text stays until deleted.
  fun expired(kind: String, at: Long, pinned: Boolean, now: Long, days: Int): Boolean {
    val age = now - at
    // A negative age means the clock went back since the copy, so its real age is unknown; a code holds no text, so it goes rather than linger.
    if (kind == ClipKind.CODE.id && (age >= CODE_MS || age < 0)) return true
    if (pinned) return false
    return age >= days * DAY_MS
  }

  /** How often the whole store is swept; between sweeps only expired codes are deleted, by an indexed query. */
  const val FULL_PRUNE_MS = 60 * 60_000L

  /** A full sweep is due on the first read or save in this process (an app open), an hour after the last one, or when the clock went back. */
  fun fullPruneDue(lastFull: Long?, now: Long): Boolean = lastFull == null || now < lastFull || now - lastFull >= FULL_PRUNE_MS

  /**
   * The cheap delete run on every save and read: a code row whose time is at or before the first bound, or after the second (the clock went
   * back), is gone. Exactly the codes [expired] deletes, so the 10 minutes stay exact between full sweeps.
   */
  fun codeGoneBounds(now: Long): Pair<Long, Long> = (now - CODE_MS) to now

  /**
   * The time an unpinned clip's age counts from. Unpinning stamps pinned_at, so an old clip is not deleted the moment it is
   * unpinned. A code always ages from when it was copied.
   */
  fun savedAt(kind: String, at: Long, pinnedAt: Long?): Long =
    if (kind == ClipKind.CODE.id) at else maxOf(at, pinnedAt ?: 0L)

  /**
   * The times to write back for a clip dated in the future (the clock went back since it was saved): min(time, now), so it ages from when the
   * store saw it and cannot outlive its window by more than the clock jump. Empty when nothing is ahead. A pinned clip never expires, but its
   * `at` is still the newest-clip key, so it is clamped too (left ahead, it stayed "newest" until the clock caught up: every app open in a new
   * process saved the clipboard again, and deleting the real newest clip did not remember it); its pin time is left alone, since unpinning
   * stamps it. A future-dated code is deleted by [expired] instead.
   */
  fun clampColumns(kind: String, at: Long, pinnedAt: Long?, pinned: Boolean, now: Long): Map<String, Long> {
    if (kind == ClipKind.CODE.id) return emptyMap()
    return buildMap {
      if (at > now) put("at", now)
      if (!pinned && pinnedAt != null && pinnedAt > now) put("pinned_at", now)
    }
  }

  /** What the whole-store sweep does with one row. */
  sealed interface Sweep {
    data object Delete : Sweep
    /** [hide]: a text row that is only a code (an older build saved it so) becomes a code without text. [clamps]: times to write back. */
    data class Keep(val hide: Boolean, val clamps: Map<String, Long>) : Sweep
  }

  /**
   * The sweep's decision for one stored row. [recheckText] is the row's text when it is a short text row (an older build saved some codes as
   * text; they follow the code rule), else null.
   */
  fun sweep(kind: String, recheckText: String?, at: Long, pinned: Boolean, pinnedAt: Long?, now: Long, days: Int): Sweep {
    val effective = ClipKind.effective(kind, recheckText)
    if (expired(effective, savedAt(effective, at, pinnedAt), pinned, now, days)) return Sweep.Delete
    return Sweep.Keep(hide = effective != kind, clamps = clampColumns(effective, at, pinnedAt, pinned, now))
  }

  /**
   * The columns a pin change writes: the pin flag and its time, never `at`. `at` is the "newest clip" key that dedupe,
   * delete and the list order use, so moving it would make an old clip the newest.
   */
  fun pinColumns(pinned: Boolean, now: Long): Map<String, Long> = mapOf("pinned" to if (pinned) 1L else 0L, "pinned_at" to now)
}
