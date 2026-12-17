package expo.modules.notchisland.core

/** Halo's row from the owner's other apps: head is Halo's own phrase ("2 waiting · Briefing"), lines are their text, cleaned by Halo. */
data class LinkCardRow(val head: String, val lines: List<String>)

enum class LinkWatch { KEEP, CLOSE, STOP }

object LinkCard {
  const val MAX_LINES = 3
  /** A lock can come with the screen still on and no broadcast (power-menu Lockdown), so a shown row checks this often. */
  const val WATCH_MS = 500L

  /** The check that runs every WATCH_MS while the row is shown: no row stops it; a locked, dark or unknown state closes it. */
  fun watch(rowShown: Boolean, locked: Boolean?, screenOn: Boolean?): LinkWatch = when {
    !rowShown -> LinkWatch.STOP
    locked != false || screenOn != true -> LinkWatch.CLOSE
    else -> LinkWatch.KEEP
  }

  /**
   * The gate every bind and every draw goes through. Fails closed: a locked phone, a dark screen, or a lock or screen state
   * that could not be read (null) gives no row, whatever the feed holds; the pill may sit over the lock screen, the row never does.
   */
  fun shown(locked: Boolean?, screenOn: Boolean?, row: LinkCardRow?): LinkCardRow? {
    if (locked != false || screenOn != true || row == null || row.head.isBlank()) return null
    return row.copy(lines = row.lines.filter { it.isNotBlank() }.take(MAX_LINES))
  }
}
