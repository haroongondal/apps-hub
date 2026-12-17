package expo.modules.clipboardcore.core

/**
 * Whether Clipboard may save anything right now: the owner's pause and the "never save from these apps" list.
 * Pure, so JVM tests cover it. The same decision guards a copy seen by the service, the read when the app opens and the
 * "Save to Clipboard" menu entry, and it is asked before the clipboard text is read where the source is already known.
 */
object CapturePolicy {
  /** Stored as the pause end time; 0 means not paused. */
  const val NOT_PAUSED = 0L

  /** "Until I turn it back on": never ends by itself. */
  const val UNTIL_OFF = Long.MAX_VALUE

  const val TEN_MINUTES = "10m"
  const val ONE_HOUR = "1h"
  const val UNTIL_RESUMED = "until-resumed"

  private const val TEN_MINUTES_MS = 10L * 60_000L
  private const val ONE_HOUR_MS = 60L * 60_000L

  /** The end time for a choice, or null for a choice that does not exist (so nothing is paused by a typo). */
  fun pauseUntil(choice: String, now: Long): Long? = when (choice) {
    TEN_MINUTES -> now + TEN_MINUTES_MS
    ONE_HOUR -> now + ONE_HOUR_MS
    UNTIL_RESUMED -> UNTIL_OFF
    else -> null
  }

  fun paused(pausedUntil: Long, now: Long): Boolean = pausedUntil > now

  /**
   * Strongroom wipes its own copies after 30 s on purpose, so Clipboard never saves them by any path. It counts as always listed: the service
   * does not read the clipboard for it and marks the copy refused, so the read when the app opens does not save it either (it did, as a hidden
   * row, while Strongroom's copy was still on the clipboard).
   */
  const val STRONGROOM = "com.haroon.strongroom"

  /** A missing source (unknown app) is never on the list; the list only ever names packages. */
  fun listed(source: String?, never: Set<String>): Boolean = source != null && (source == STRONGROOM || source in never)

  /** True when a copy from [source] may be saved. Null source is allowed unless saving is paused. */
  fun allows(pausedUntil: Long, now: Long, source: String?, never: Set<String>): Boolean =
    !paused(pausedUntil, now) && !listed(source, never)

  /** Why a save was refused, for the one line the menu entry shows; null when it is allowed. */
  fun refusal(pausedUntil: Long, now: Long, source: String?, never: Set<String>): String? = when {
    paused(pausedUntil, now) -> "Saving is paused. Resume it in Clipboard first."
    listed(source, never) -> "Clipboard never saves from this app."
    else -> null
  }

  /** Package names are stored one per line; anything that is not a plain package name is dropped. */
  private val PACKAGE = Regex("""[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)+""")

  fun decode(stored: String?): Set<String> =
    stored.orEmpty().lineSequence().map { it.trim() }.filter { PACKAGE.matches(it) }.toSet()

  fun encode(never: Set<String>): String = never.filter { PACKAGE.matches(it) }.sorted().joinToString("\n")

  fun with(never: Set<String>, pkg: String, on: Boolean): Set<String> =
    if (!PACKAGE.matches(pkg)) never else if (on) never + pkg else never - pkg

  /**
   * A copy is often put on the clipboard a moment after the event the service sees (an app copying off its click handler), so a clip copied
   * this soon after the refusal still counts as the refused one.
   */
  const val REFUSED_GRACE_MS = 2_000L

  /** The refused-copy mark after the service saw a copy: the time now when policy refused it, null (cleared) for an allowed copy. */
  fun refusedAt(allowed: Boolean, now: Long): Long? = if (allowed) null else now

  /**
   * Whether the read when the app opens may save what is on the clipboard. After a refused copy (from a never-save app, or during a pause)
   * the clipboard may still hold it, and the source is unknown here, so it is saved only when the clipboard's own copy time ([clipStamp],
   * ClipDescription.timestamp) is clearly newer than the refusal: a copy the service missed, or made while it was off. No copy time means no.
   */
  fun appOpenAllows(refusedAt: Long?, clipStamp: Long?, pausedUntil: Long, now: Long, never: Set<String>): Boolean {
    if (!allows(pausedUntil, now, null, never)) return false
    if (refusedAt == null) return true
    return clipStamp != null && clipStamp > 0 && clipStamp > refusedAt + REFUSED_GRACE_MS
  }
}
