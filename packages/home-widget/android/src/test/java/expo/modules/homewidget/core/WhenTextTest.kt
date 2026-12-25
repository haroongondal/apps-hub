package expo.modules.homewidget.core

import java.time.LocalDateTime
import java.time.ZoneId
import org.junit.Assert.assertEquals
import org.junit.Test

class WhenTextTest {
  private val zone = ZoneId.of("Asia/Karachi")
  private fun ms(month: Int, day: Int, hour: Int, minute: Int = 0) = LocalDateTime.of(2026, month, day, hour, minute).atZone(zone).toInstant().toEpochMilli()
  private val now = ms(12, 25, 22, 30) // a Friday

  @Test fun daysReadTheWayPeopleSayThem() {
    assertEquals("Overdue", WhenText.day(ms(12, 24, 23, 59), now, zone))
    assertEquals("Today", WhenText.day(ms(12, 25, 0), now, zone))
    assertEquals("Tomorrow", WhenText.day(ms(12, 26, 0), now, zone))
    assertEquals("Thu", WhenText.day(ms(12, 31, 9), now, zone))
    assertEquals("1 Jan", WhenText.day(LocalDateTime.of(2027, 1, 1, 9, 0).atZone(zone).toInstant().toEpochMilli(), now, zone))
  }

  @Test fun todayIsTheTimeAlone() {
    assertEquals("23:05", WhenText.dayTime(ms(12, 25, 23, 5), now, zone))
    assertEquals("Tomorrow 08:00", WhenText.dayTime(ms(12, 26, 8), now, zone))
  }
}
