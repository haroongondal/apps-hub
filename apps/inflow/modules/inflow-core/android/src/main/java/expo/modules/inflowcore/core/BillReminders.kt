package expo.modules.inflowcore.core

/** One bill reminder that Run set: the suggestion id and when it should fire. Kept in meta so a restart can arm it again. */
data class BillReminder(val id: Long, val at: Long)

/**
 * The bill reminders that are set, as "id:at,id:at" in meta. A reminder leaves the list when it fires. After a restart
 * each one is armed again at its own time; one whose time passed while the phone was off fires a minute after the
 * restart when it is less than a day late, and is dropped when older.
 */
object BillReminders {
  const val META = "billReminders"
  const val LATE_MS = 24 * 60 * 60_000L
  const val SOON_MS = 60_000L
  /** A bound on the meta value; past it the latest-due go first (the soonest are the ones a restart must not lose). Far more than the bills Inflow ever offers. */
  const val MAX = 50

  fun parse(raw: String?): List<BillReminder> =
    raw.orEmpty().split(',').mapNotNull { part ->
      val id = part.substringBefore(':', "").trim().toLongOrNull()
      val at = part.substringAfter(':', "").trim().toLongOrNull()
      if (id == null || at == null || id <= 0 || at <= 0) null else BillReminder(id, at)
    }.associateBy { it.id }.values.toList()

  /** Null when nothing is left (the meta row is deleted). */
  fun format(list: List<BillReminder>): String? = list.takeIf { it.isNotEmpty() }?.joinToString(",") { "${it.id}:${it.at}" }

  /** Adds or replaces the reminder for that suggestion. */
  fun add(list: List<BillReminder>, r: BillReminder): List<BillReminder> = (list.filter { it.id != r.id } + r).sortedBy { it.at }.take(MAX)

  fun remove(list: List<BillReminder>, id: Long): List<BillReminder> = list.filter { it.id != id }

  /**
   * The reminders that rang, written the same way in their own meta key, which holds the last [MAX]. Run closes a bill, so this and [META] are what
   * tell a bill the owner was reminded of from one that is paid.
   */
  const val RUNG_META = "billRemindersRung"

  fun rung(raw: String?, r: BillReminder): String = (parse(raw).filter { it.id != r.id } + r).takeLast(MAX).let { format(it)!! }

  /** The suggestion ids of the bills whose reminder is set or rang. */
  fun reminded(set: String?, rung: String?): Set<Long> = (parse(set) + parse(rung)).map { it.id }.toSet()

  /** What stays in the list at a re-arm: anything more than a day late is dropped. */
  fun kept(list: List<BillReminder>, now: Long): List<BillReminder> = list.filter { it.at > now - LATE_MS }

  /** What a re-arm sets, with the time to set it for: its own time, or a minute from now when that passed. */
  fun toArm(list: List<BillReminder>, now: Long): List<BillReminder> =
    kept(list, now).map { if (it.at > now) it else it.copy(at = now + SOON_MS) }
}
