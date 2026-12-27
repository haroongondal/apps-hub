package expo.modules.inflowcore.core

import java.time.Instant
import java.time.ZoneId

/**
 * When a dated to-do rings: a timed one at its time, one with only a day (its time is the last minute of that day) in the morning, at the hour
 * of the morning summary. Pure, so JVM tests run it.
 */
object TodoReminders {
  /** The time the one alarm is set for: a to-do rings only when its own time comes after it was armed, so one added too late today never does. */
  const val NEXT_META = "todoNextRing"
  /** The time zone the saved due times were written in. */
  const val ZONE_META = "todoZone"
  /** A phone that was off: a timed to-do still rings for a day, as a bill reminder does; a day's to-dos only as long as the morning summary would still come. */
  const val LATE_MS = BillReminders.LATE_MS

  class Plan(val ring: List<OpenTodo>, val next: Long?)

  /** The to-do has a day and no time: Inflow writes 23:59, Nexus 23:59:59.999. */
  fun allDay(dueAt: Long, zone: ZoneId): Boolean = Instant.ofEpochMilli(dueAt).atZone(zone).let { it.hour == 23 && it.minute == 59 }

  fun ringAt(dueAt: Long, zone: ZoneId): Long =
    if (allDay(dueAt, zone)) Instant.ofEpochMilli(dueAt).atZone(zone).toLocalDate().atTime(Digest.MORNING_AT).atZone(zone).toInstant().toEpochMilli() else dueAt

  /** [todos]: every open to-do due at or after [armedFor] (all of them when it is null). [armedFor]: what the last plan answered as next. */
  fun plan(todos: List<OpenTodo>, armedFor: Long?, now: Long, zone: ZoneId): Plan {
    val ring = if (armedFor == null) emptyList() else todos.filter {
      val at = ringAt(it.dueAt, zone)
      at in armedFor..now && now - at <= if (allDay(it.dueAt, zone)) Digest.LATE_MS else LATE_MS
    }
    return Plan(ring, todos.map { ringAt(it.dueAt, zone) }.filter { it > now }.minOrNull())
  }

  /** The phone moved from one time zone to another: a to-do with only a day keeps its day. Null when nothing changes; a timed one stays the same moment. */
  fun moved(dueAt: Long, from: ZoneId, to: ZoneId): Long? =
    if (!allDay(dueAt, from)) null
    else Instant.ofEpochMilli(dueAt).atZone(from).toLocalDateTime().atZone(to).toInstant().toEpochMilli().takeIf { it != dueAt }
}
