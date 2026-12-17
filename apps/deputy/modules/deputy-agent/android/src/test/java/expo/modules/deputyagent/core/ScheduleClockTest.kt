package expo.modules.deputyagent.core

import java.time.DayOfWeek
import java.time.Instant
import java.time.ZoneId
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Wave 7: a queued repeating task meets a time zone change or a clock set back while it waits. */
class ScheduleClockTest {
  private val karachi = ZoneId.of("Asia/Karachi") // UTC+5
  private val dubai = ZoneId.of("Asia/Dubai") // UTC+4
  private val london = ZoneId.of("Europe/London")
  private val every = DayOfWeek.entries.toSet()
  private fun s(hour: Int, minute: Int, days: Set<DayOfWeek> = every) = Schedule("s1", "Morning", "Read my alarms", hour, minute, days, true, 0L)
  private fun at(iso: String) = Instant.parse(iso)

  @Test fun aRunQueuedInTheOldZoneIsNotARunTimeInTheNewOne() {
    // Queued in Karachi for 08:00 (03:00Z); the owner lands in Dubai, where 03:00Z is 07:00.
    val due = s(8, 0).nextRun(at("2026-11-23T01:00:00Z"), karachi)!!
    assertEquals(at("2026-11-23T03:00:00Z"), due)
    assertTrue(s(8, 0).isRunTime(due, karachi))
    assertFalse(s(8, 0).isRunTime(due, dubai))
  }

  @Test fun afterAZoneChangeTheNextRunIsTheNewZonesTimeTheSameDay() {
    // Fired at 07:00 Dubai for the stale Karachi slot: it must not run now, and the next run is 08:00 Dubai, once.
    val due = at("2026-11-23T03:00:00Z")
    val next = s(8, 0).nextAfter(due, due, dubai)!!
    assertEquals(at("2026-11-23T04:00:00Z"), next)
    assertTrue(s(8, 0).isRunTime(next, dubai))
  }

  @Test fun aClockSetBackWhileARunWaitedDoesNotQueueTheSameRunAgain() {
    // Due 08:00Z; the clock was set back, so the worker wakes when the phone reads 07:00Z.
    val due = at("2026-11-23T08:00:00Z")
    val now = at("2026-11-23T07:00:00Z")
    assertEquals("the old way queues today's 08:00 a second time", due, s(8, 0).nextRun(now, ZoneId.of("UTC")))
    assertEquals(at("2026-11-24T08:00:00Z"), s(8, 0).nextAfter(due, now, ZoneId.of("UTC")))
  }

  @Test fun aLateFireStillQueuesFromNow() {
    // Doze held the worker 3 days: the next run is the first one after now, nothing is caught up.
    val due = at("2026-11-23T08:00:00Z")
    assertEquals(at("2026-11-27T08:00:00Z"), s(8, 0).nextAfter(due, at("2026-11-26T09:00:00Z"), ZoneId.of("UTC")))
  }

  @Test fun runTimesThatTheClocksMoveAreStillRunTimes() {
    val skipped = s(1, 30).nextRun(at("2027-03-28T00:00:00Z"), london)!! // 01:30 doesn't exist; runs 02:30 BST
    assertTrue(s(1, 30).isRunTime(skipped, london))
    val doubled = s(1, 30).nextRun(at("2026-10-25T00:00:00Z"), london)!! // the first 01:30
    assertTrue(s(1, 30).isRunTime(doubled, london))
    assertFalse("the second 01:30 is not a second run", s(1, 30).isRunTime(at("2026-10-25T01:30:00Z"), london))
  }

  @Test fun aDayThatIsNotPickedIsNotARunTime() {
    val sunday8 = at("2026-11-29T08:00:00Z")
    assertFalse(s(8, 0, setOf(DayOfWeek.MONDAY)).isRunTime(sunday8, ZoneId.of("UTC")))
    assertTrue(s(8, 0, setOf(DayOfWeek.SUNDAY)).isRunTime(sunday8, ZoneId.of("UTC")))
    assertFalse("a minute off", s(8, 0).isRunTime(sunday8.plusSeconds(60), ZoneId.of("UTC")))
    assertFalse("switched off", s(8, 0).copy(enabled = false).isRunTime(sunday8, ZoneId.of("UTC")))
  }
}
