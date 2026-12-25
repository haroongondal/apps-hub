package expo.modules.homewidget.core

import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit
import java.util.Locale

/** Short due times for the end of a widget line, in the phone's time zone. */
object WhenText {
  private val CLOCK = DateTimeFormatter.ofPattern("HH:mm", Locale.ENGLISH)
  private val WEEKDAY = DateTimeFormatter.ofPattern("EEE", Locale.ENGLISH)
  private val DATE = DateTimeFormatter.ofPattern("d MMM", Locale.ENGLISH)

  /** "Overdue", "Today", "Tomorrow", "Sat" within the week, else "3 Jan". */
  fun day(at: Long, now: Long, zone: ZoneId): String {
    val due = Instant.ofEpochMilli(at).atZone(zone).toLocalDate()
    return when (val days = ChronoUnit.DAYS.between(Instant.ofEpochMilli(now).atZone(zone).toLocalDate(), due)) {
      0L -> "Today"
      1L -> "Tomorrow"
      else -> if (days < 0) "Overdue" else if (days < 7) WEEKDAY.format(due) else DATE.format(due)
    }
  }

  /** The time alone today, else the day and the time: "15:00", "Tomorrow 08:00". */
  fun dayTime(at: Long, now: Long, zone: ZoneId): String {
    val clock = CLOCK.format(Instant.ofEpochMilli(at).atZone(zone))
    val day = day(at, now, zone)
    return if (day == "Today") clock else "$day $clock"
  }
}
