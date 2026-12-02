package expo.modules.notchisland.core

/** Halo's row from the owner's other apps: head is Halo's own phrase ("2 waiting · Briefing"), lines are their text, cleaned by Halo. */
data class LinkCardRow(val head: String, val lines: List<String>)

object LinkCard {
  const val MAX_LINES = 3

  /**
   * The gate every bind and every draw goes through. Fails closed: a locked phone, a dark screen, or a lock or screen state
   * that could not be read (null) gives no row, whatever the feed holds; the pill may sit over the lock screen, the row never does.
   */
  fun shown(locked: Boolean?, screenOn: Boolean?, row: LinkCardRow?): LinkCardRow? {
    if (locked != false || screenOn != true || row == null || row.head.isBlank()) return null
    return row.copy(lines = row.lines.filter { it.isNotBlank() }.take(MAX_LINES))
  }
}
