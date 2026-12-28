package expo.modules.strongroomvault.core

import java.lang.reflect.Modifier
import java.time.Duration
import java.time.Instant
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.ZonedDateTime
import kotlin.random.Random
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class FixReminderTest {
  private fun at(text: String, zone: String = "Europe/London"): ZonedDateTime = LocalDateTime.parse(text).atZone(ZoneId.of(zone))

  // The list was last opened on 1 May at 20:15.
  private val opened = FixReminder.opened(at("2031-05-01T20:15"))

  private fun FixReminder.quiet(now: ZonedDateTime, next: ZonedDateTime) = check(now).let {
    assertFalse("$now", it.remind)
    assertEquals(next, it.next)
  }

  @Test fun remindsOnceAroundTheTimeTheListWasLastOpened() {
    opened.quiet(at("2031-05-02T09:00"), next = at("2031-05-02T20:15"))
    val c = opened.check(at("2031-05-02T20:16"))
    assertTrue(c.remind)
    assertEquals(at("2031-05-03T20:15"), c.next)
    c.after.quiet(at("2031-05-02T20:17"), next = at("2031-05-03T20:15"))
    assertTrue("the next day too", c.after.check(at("2031-05-03T20:15")).remind)
  }

  // The day's five are chosen and finished on that list, so a day they are done is always a day it was opened.
  @Test fun quietOnADayTheListWasOpened() {
    val done = FixReminder.opened(at("2031-05-02T10:00"))
    done.quiet(at("2031-05-02T10:01"), next = at("2031-05-03T10:00"))
    done.quiet(at("2031-05-02T20:15"), next = at("2031-05-03T10:00"))
  }

  @Test fun stopsWhenNothingIsLeftAndComesBackTheDayAfterSomethingIs() {
    val none = opened.found(nothing = true, at("2031-05-02T09:00"))
    for (day in 2..8) none.check(at("2031-05-0${day}T20:15")).let {
      assertFalse(it.remind)
      assertNull(it.next)
    }
    // Days with nothing to remind of are not lost ones: it doesn't show at once.
    none.found(nothing = false, at("2031-05-08T12:00")).quiet(at("2031-05-08T20:20"), next = at("2031-05-09T20:15"))
    assertEquals("still something left: nothing moves", opened, opened.found(nothing = false, at("2031-05-02T09:00")))
  }

  @Test fun aLateJobStillRemindsTheSameDayAndKeepsTheTime() {
    val c = FixReminder.opened(at("2031-05-01T09:00")).check(at("2031-05-02T21:59"))
    assertTrue(c.remind)
    assertEquals(at("2031-05-03T09:00"), c.next)
  }

  /** The moments of the reminders over 30 days on a phone that runs every job [late] minutes late. */
  private fun remindersWhenLate(time: String, late: Long): List<ZonedDateTime> {
    var now = at("2031-05-01T$time")
    var c = FixReminder.opened(now).check(now)
    val shown = mutableListOf<ZonedDateTime>()
    while (true) {
      now = c.next!!.plusMinutes(late)
      if (now >= at("2031-06-01T00:00")) return shown
      c = c.after.check(now)
      if (c.remind) shown += now
    }
  }

  @Test fun aPhoneThatIsAlwaysLateStillReminds() {
    val hourLate = remindersWhenLate("21:30", late = 60)
    assertEquals("one on each day", (2..31).toList(), hourLate.map { it.dayOfMonth })
    val threeHoursLate = remindersWhenLate("20:15", late = 180)
    assertEquals("each lost evening comes the next morning, for that day", (3..31 step 2).toList(), threeHoursLate.map { it.dayOfMonth })
    for (now in hourLate + threeHoursLate) assertTrue("$now", now.hour in 8..21)
  }

  /** One reminder now or at eight, then the usual time as if nothing had happened. */
  private fun FixReminder.catchesUpOnce(now: ZonedDateTime, shows: ZonedDateTime) {
    if (shows != now) quiet(now, next = shows)
    val c = (if (shows != now) check(now).after else this).check(shows)
    assertTrue("$shows", c.remind)
    val usual = shows.toLocalDate().plusDays(1).atTime(20, 15).atZone(shows.zone)
    assertEquals(usual, c.next)
    c.after.quiet(shows.toLocalDate().atTime(20, 15).atZone(shows.zone), next = usual)
    assertEquals(usual.plusDays(1), c.after.check(usual).next)
  }

  @Test fun anEveningLostToTheNightComesOnceTheNextMorning() {
    opened.catchesUpOnce(at("2031-05-02T22:05"), shows = at("2031-05-03T08:00"))
    opened.catchesUpOnce(at("2031-05-03T02:00"), shows = at("2031-05-03T08:00"))
    opened.catchesUpOnce(at("2031-05-03T09:30"), shows = at("2031-05-03T09:30"))
  }

  @Test fun theUsualTimeStaysAfterDaysOff() {
    for (days in listOf(6L, 14L)) {
      val on = at("2031-05-01T10:00").plusDays(days)
      opened.catchesUpOnce(on, shows = on)
      opened.catchesUpOnce(on.withHour(23), shows = on.plusDays(1).withHour(8))
    }
  }

  @Test fun theUsualTimeStaysAfterThirteenLostEvenings() {
    var state = opened
    for (day in 2L..14) state = at("2031-04-30T23:00").plusDays(day).let { now -> state.check(now).also { assertFalse(it.remind) }.after }
    state.catchesUpOnce(at("2031-05-14T23:30"), shows = at("2031-05-15T08:00"))
  }

  @Test fun aWrongClockAtBootChangesNothing() {
    val reminded = opened.check(at("2031-05-02T20:15")).after
    for (wrong in listOf("1970-01-01T00:01", "2020-06-01T12:00")) {
      val c = reminded.check(at(wrong))
      assertFalse(c.remind)
      assertEquals("looks again soon, when the clock may be right", at(wrong).plusHours(1), c.next)
      c.after.quiet(at("2031-05-02T20:40"), next = at("2031-05-03T20:15"))
    }
    // A date that could be right can't be told from a clock set back: one catch-up, then the usual time.
    val later = reminded.check(at("2030-01-01T12:00")).also { assertFalse(it.remind) }.after
    later.catchesUpOnce(at("2031-05-03T09:00"), shows = at("2031-05-03T09:00"))
  }

  @Test fun aTapLapsesAfterFiveMinutesAndCountsOnce() {
    var now = 1_000L
    val tap = ReminderTap { now }
    assertFalse(tap.take())
    tap.note()
    now += 5 * 60_000 - 1
    assertTrue("time to type a master password", tap.take())
    assertFalse(tap.take())
    tap.note()
    now += 5 * 60_000
    assertFalse("a later unlock is not for the reminder", tap.take())
    now -= 60_000
    assertFalse(tap.take())
  }

  @Test fun neverAtNight() {
    opened.quiet(at("2031-05-02T22:00"), next = at("2031-05-03T08:00"))
    opened.quiet(at("2031-05-03T03:00"), next = at("2031-05-03T08:00"))
    FixReminder.opened(at("2031-05-01T02:30")).quiet(at("2031-05-02T02:30"), next = at("2031-05-02T08:00"))
    FixReminder.opened(at("2031-05-01T23:50")).quiet(at("2031-05-02T08:00"), next = at("2031-05-02T20:30"))
  }

  @Test fun everyDayForAPhoneThatStaysHome() {
    var state = opened
    for (day in 1L..60) state = state.check(at("2031-05-01T20:15").plusDays(day)).also { assertTrue("day $day", it.remind) }.after
  }

  @Test fun aNewTimeZoneKeepsTheHourOnTheClock() {
    // The job set for 20:15 in London fires at that moment, wherever the phone is by then.
    val fires = at("2031-05-02T20:15")
    opened.quiet(fires.withZoneSameInstant(ZoneId.of("Asia/Tokyo")), next = at("2031-05-03T20:15", "Asia/Tokyo"))
    opened.quiet(fires.withZoneSameInstant(ZoneId.of("America/Los_Angeles")), next = at("2031-05-02T20:15", "America/Los_Angeles"))
    // Reminded in Los Angeles, then the phone says it is the next day in Tokyo: that was the reminder for it.
    val reminded = opened.check(at("2031-05-02T20:15", "America/Los_Angeles")).after
    reminded.quiet(at("2031-05-03T21:00", "Asia/Tokyo"), next = at("2031-05-04T20:15", "Asia/Tokyo"))
  }

  @Test fun theHourStaysWhenTheClocksChangeForSummer() {
    val c = FixReminder.opened(at("2031-03-28T20:15")).check(at("2031-03-29T20:15"))
    assertEquals(at("2031-03-30T20:15"), c.next)
    assertEquals(Duration.ofHours(23), Duration.between(at("2031-03-29T20:15"), c.next))
  }

  @Test fun aClockSetBackCostsOneDayAtMost() {
    val ahead = FixReminder.opened(at("2036-01-01T20:15"))
    val c = ahead.check(at("2031-05-02T20:15"))
    assertFalse(c.remind)
    assertEquals(at("2031-05-03T20:15"), c.next)
    assertTrue(c.after.check(at("2031-05-03T20:15")).remind)
  }

  // Two years of a phone that changes time zone all the time, runs its jobs up to four hours late and looks in between too.
  @Test fun atMostOnceADayAndByDayForAPhoneThatTravels() {
    val zones = listOf("Pacific/Kiritimati", "Asia/Tokyo", "Asia/Kolkata", "Europe/London", "America/New_York", "Pacific/Honolulu", "Pacific/Pago_Pago").map(ZoneId::of)
    val random = Random(7)
    val start = at("2031-05-01T20:16")
    var zone = start.zone
    var state = opened
    var now = start.toInstant()
    var last: Instant? = null
    var count = 0
    while (now < start.plusYears(2).toInstant()) {
      val here = now.atZone(zone)
      val c = state.check(here)
      if (c.remind) {
        assertTrue("$here", here.hour in 8..21)
        last?.let {
          assertTrue("twice on one day: $it and $here", it.atZone(zone).toLocalDate() < here.toLocalDate())
          assertTrue("$it and $here", Duration.between(it, now) >= Duration.ofHours(8))
        }
        last = now
        count++
      }
      state = c.after
      now = if (random.nextInt(3) == 0) now.plusSeconds(random.nextLong(1, 6 * 3600)) else c.next!!.toInstant().plusSeconds(random.nextLong(0, 4 * 3600))
      if (random.nextInt(4) == 0) zone = zones.random(random)
    }
    assertTrue("only $count", count > 200) // the other days' jobs ran at night, or on a date already reminded of
  }

  // What is kept while the vault is locked: a time of day, a moment and a yes or no.
  @Test fun itKnowsNoLoginAndNoCount() {
    val fields = FixReminder::class.java.declaredFields.filterNot { Modifier.isStatic(it.modifiers) }.associate { it.name to it.type }
    assertEquals(mapOf("minute" to Int::class.java, "last" to Instant::class.java, "nothingLeft" to Boolean::class.java), fields)
  }
}
