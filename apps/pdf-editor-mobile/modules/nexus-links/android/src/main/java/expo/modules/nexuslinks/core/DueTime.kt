package expo.modules.nexuslinks.core

import java.time.LocalDate
import java.time.ZoneId

/** A picked date as Nexus keeps due dates: local epoch ms, and a day without a time is its last moment (isAllDay in knowledge-core). */
object DueTime {
  /** `month` is 1 to 12. */
  fun of(year: Int, month: Int, day: Int, minuteOfDay: Int?, zone: ZoneId): Long {
    val date = LocalDate.of(year, month, day)
    if (minuteOfDay == null) return date.plusDays(1).atStartOfDay(zone).toInstant().toEpochMilli() - 1
    return date.atTime(minuteOfDay / 60, minuteOfDay % 60).atZone(zone).toInstant().toEpochMilli()
  }
}
