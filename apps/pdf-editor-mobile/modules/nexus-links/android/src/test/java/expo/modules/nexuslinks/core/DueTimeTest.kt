package expo.modules.nexuslinks.core

import java.time.Instant
import java.time.ZoneId
import org.junit.Assert.assertEquals
import org.junit.Test

class DueTimeTest {
  private val karachi = ZoneId.of("Asia/Karachi")

  @Test fun aDayWithoutATimeIsItsLastMoment() {
    assertEquals("2027-01-09T18:59:59.999Z", Instant.ofEpochMilli(DueTime.of(2027, 1, 9, null, karachi)).toString())
    // A 23 hour day (clocks go forward) still ends at local midnight.
    assertEquals("2027-03-28T21:59:59.999Z", Instant.ofEpochMilli(DueTime.of(2027, 3, 28, null, ZoneId.of("Europe/Berlin"))).toString())
  }

  @Test fun aTimeIsThatMinute() {
    // The same moment the cross-app fixture gives for "9 January at 3 pm".
    assertEquals(1799488800000, DueTime.of(2027, 1, 9, 15 * 60, karachi))
    assertEquals("2026-12-31T19:05:00Z", Instant.ofEpochMilli(DueTime.of(2027, 1, 1, 5, karachi)).toString())
  }
}
