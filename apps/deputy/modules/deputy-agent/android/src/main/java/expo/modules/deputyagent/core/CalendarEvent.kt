package expo.modules.deputyagent.core

import java.time.DateTimeException
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.ZoneOffset
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import java.util.Locale

/** The phone's calendar, as the loop sees it. It can only add: nothing here changes or removes an event. */
interface CalendarBook {
  /** The calendar apps on the phone, whose trust and the task's apps add_event is judged by. */
  fun apps(): List<String>
  /** The calendars that take new events; the first use asks the owner for calendar access. Null without it. */
  suspend fun writable(): List<CalendarRef>?
  /** Timed events that overlap. Their titles are shown to the owner only, never sent to the model or logged. */
  fun during(begin: Long, end: Long): List<Busy>
  /** False when the calendar didn't keep the event. */
  fun add(event: EventPlan, calendar: CalendarRef): Boolean
}

/** `local`: on this phone only, not in an account. `shared`: someone else owns it, so they see what is added. */
data class CalendarRef(val id: Long, val name: String, val main: Boolean, val local: Boolean, val account: String = "", val shared: Boolean = false) {
  companion object {
    /** The calendar with that name, or without a name the main one of an account, else the phone's own; someone else's only when there is no other. */
    fun pick(all: List<CalendarRef>, name: String?): CalendarRef? =
      if (name != null) all.firstOrNull { it.name.equals(name, ignoreCase = true) } else all.sortedWith(compareBy({ it.shared }, { it.local }, { !it.main }, { it.id })).firstOrNull()

    /**
     * Whether someone else owns a calendar of `account`: `owner` is another address, or the account may only add to it.
     * shortcut: a Google calendar beyond the main one is owned by a group address, so one that was shared with full rights reads as the owner's own.
     */
    fun shared(account: String, owner: String, ownerRights: Boolean) =
      !ownerRights || (owner.isNotEmpty() && !owner.equals(account, ignoreCase = true) && !owner.endsWith("@group.calendar.google.com", ignoreCase = true))
  }
}

data class Busy(val title: String, val begin: Long, val end: Long)

/** add_event as the model asked for it. A `start` without a time is an all-day event, whose `end` is its last day. */
data class EventAsk(
  val title: String,
  val start: LocalDateTime,
  val end: LocalDateTime?,
  val allDay: Boolean,
  val zone: ZoneId?,
  val calendar: String?,
  val past: Boolean,
) {
  /** The exact event, on a phone in `here`. Throws [IllegalArgumentException] with text for the model. */
  fun plan(here: ZoneId, now: Long): EventPlan {
    val z = if (allDay) ZoneOffset.UTC else zone ?: here
    val from = start.atZone(z).toInstant()
    val to = when {
      allDay -> (end ?: start).plusDays(1).toInstant(ZoneOffset.UTC)
      end != null -> end.atZone(z).toInstant()
      else -> from.plusSeconds(3_600)
    }
    require(to > from) { "The end must be after the start." }
    val over = if (allDay) (end ?: start).toLocalDate() < Instant.ofEpochMilli(now).atZone(here).toLocalDate() else from.toEpochMilli() < now
    require(past || !over) {
      "That start is in the past: it is now ${STAMP.format(Instant.ofEpochMilli(now).atZone(here))}. Check the year and the day. Only if the owner asked for a past date, call add_event again with past set to true."
    }
    return EventPlan(title, from.toEpochMilli(), to.toEpochMilli(), allDay, z, over)
  }

  companion object {
    private const val TITLE_MAX = 100
    private val STAMP = DateTimeFormatter.ofPattern("EEEE d MMMM yyyy, HH:mm", Locale.ENGLISH)

    /** Throws [IllegalArgumentException] with text for the model. */
    fun of(title: String, start: String, end: String?, zone: String?, calendar: String?, past: Boolean): EventAsk {
      // The owner approves what they can see, so characters no screen draws and line breaks never reach the title.
      val name = TreeDump.unseen(title).replace(Regex("\\s+"), " ").trim()
      require(name.isNotEmpty()) { "title must not be empty" }
      require(name.length <= TITLE_MAX) { "title may have at most $TITLE_MAX characters" }
      val (from, allDay) = time("start", start)
      val to = end?.let { time("end", it) }
      require(to == null || to.second == allDay) { "start and end must both have a time, or neither for an all-day event" }
      require(zone == null || zone in ZoneId.getAvailableZoneIds()) { "time_zone must be a name such as Europe/London" }
      return EventAsk(name, from, to?.first, allDay, zone?.let(ZoneId::of), calendar, past)
    }

    private fun time(k: String, s: String): Pair<LocalDateTime, Boolean> = try {
      val t = s.trim().replace(' ', 'T')
      if ('T' in t) LocalDateTime.parse(t) to false else LocalDate.parse(t).atStartOfDay() to true
    } catch (e: DateTimeException) {
      throw IllegalArgumentException("$k must look like 2027-01-09T15:00, or 2027-01-09 for an all-day event, without a time zone")
    }
  }
}

/** What is written once the owner approves, worked out here so the approval shows the real weekday, times and calendar. `past`: already over or begun. */
data class EventPlan(val title: String, val begin: Long, val end: Long, val allDay: Boolean, val zone: ZoneId, val past: Boolean) {
  /** "Saturday 9 January 2027, 15:00 to 16:00", in the phone's time, with the event's own time zone when its clock differs. */
  fun words(here: ZoneId): String {
    if (allDay) {
      val first = at(begin, ZoneOffset.UTC)
      val last = at(end, ZoneOffset.UTC).minusDays(1)
      return (if (first == last) DAY.format(first) else "${DAY.format(first)} to ${DAY.format(last)}") + ", all day"
    }
    val same = at(begin, here).offset == at(begin, zone).offset && at(end, here).offset == at(end, zone).offset
    return if (same) span(here) else "${span(here)} on this phone (${span(zone)} in ${zone.id})"
  }

  /** Everything the owner approves besides the title. */
  fun details(here: ZoneId, calendar: CalendarRef, busy: List<Busy>): String {
    // A meeting that ends as this one starts is no clash.
    val clash = busy.filter { it.begin < end && it.end > begin }.sortedBy { it.begin }
    return listOfNotNull(
      "When: ${words(here)}",
      "Calendar: ${line(calendar.name)}" + when {
        calendar.local -> " (on this phone only)"
        calendar.account.isEmpty() || calendar.account == calendar.name -> ""
        else -> " (${line(calendar.account)})"
      } + if (calendar.shared) ", shared: someone else owns it" else "",
      clash.firstOrNull()?.let {
        "At the same time: \"${short(it.title)}\", ${CLOCK.format(at(it.begin, here))} to ${CLOCK.format(at(it.end, here))}" +
          (if (clash.size > 1) ", and ${clash.size - 1} more" else "") + ". Nothing is replaced."
      },
      "This is in the past.".takeIf { past },
    ).joinToString("\n")
  }

  private fun span(z: ZoneId): String {
    val from = at(begin, z)
    val to = at(end, z)
    return "${DAY.format(from)}, ${CLOCK.format(from)} to " + (if (from.toLocalDate() == to.toLocalDate()) "" else "${DAY.format(to)}, ") + CLOCK.format(to)
  }

  // Other people name shared calendars and events, so a name can't bring a line of its own.
  private fun line(s: String) = TreeDump.unseen(s).replace(Regex("\\s+"), " ").trim()

  private fun short(s: String) = line(s).let { if (it.length > 40) it.take(39) + "…" else it }

  private fun at(ms: Long, z: ZoneId): ZonedDateTime = Instant.ofEpochMilli(ms).atZone(z)

  private companion object {
    val DAY: DateTimeFormatter = DateTimeFormatter.ofPattern("EEEE d MMMM yyyy", Locale.ENGLISH)
    val CLOCK: DateTimeFormatter = DateTimeFormatter.ofPattern("HH:mm", Locale.ENGLISH)
  }
}
