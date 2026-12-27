package expo.modules.deputyagent.core

import java.time.LocalDateTime
import java.time.ZoneId
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class CalendarEventTest {
  private val karachi = ZoneId.of("Asia/Karachi")
  private val now = LocalDateTime.parse("2026-12-27T17:00").atZone(karachi).toInstant().toEpochMilli()

  private fun plan(start: String, end: String? = null, zone: String? = null, title: String = "Trip", here: ZoneId = karachi, past: Boolean = false) =
    EventAsk.of(title, start, end, zone, null, past).plan(here, now)

  @Test fun theWordsTheOwnerApprovesNameTheWeekdayAndBothEnds() {
    assertEquals("Saturday 9 January 2027, 15:00 to 16:00", plan("2027-01-09T15:00").words(karachi))
    assertEquals("Saturday 9 January 2027, 15:00 to 15:30", plan("2027-01-09 15:00", "2027-01-09T15:30").words(karachi))
    assertEquals("Thursday 31 December 2026, 22:00 to Friday 1 January 2027, 02:00", plan("2026-12-31T22:00", "2027-01-01T02:00").words(karachi))
  }

  @Test fun anAllDayEventCoversWholeDaysWhateverThePhonesTimeZone() {
    for (here in listOf("Asia/Karachi", "America/Los_Angeles", "Pacific/Auckland").map(ZoneId::of)) {
      val one = plan("2027-01-09", here = here)
      assertEquals("Saturday 9 January 2027, all day", one.words(here))
      assertEquals("midnight to midnight in UTC, as Android stores it", listOf(0L, 86_400_000L), listOf(one.begin % 86_400_000, one.end - one.begin))
      assertEquals("Saturday 9 January 2027 to Monday 11 January 2027, all day", plan("2027-01-09", "2027-01-11", here = here).words(here))
    }
    assertEquals("today is not the past", false, plan("2026-12-27").past)
  }

  @Test fun anotherPlacesTimeIsShownInBoth() {
    val p = plan("2027-01-09T21:00", zone = "Europe/London")
    assertEquals("Sunday 10 January 2027, 02:00 to 03:00 on this phone (Saturday 9 January 2027, 21:00 to 22:00 in Europe/London)", p.words(karachi))
    assertEquals("the same clock needs no second one", "Saturday 9 January 2027, 21:00 to 22:00", plan("2027-01-09T21:00", zone = "Asia/Tashkent").words(karachi))
  }

  @Test fun anHourIsAnHourWhenTheClocksChange() {
    val berlin = ZoneId.of("Europe/Berlin")
    val spring = plan("2027-03-28T02:30", here = berlin) // 02:30 doesn't exist that night
    assertEquals(3_600_000L, spring.end - spring.begin)
    assertEquals("Sunday 28 March 2027, 03:30 to 04:30", spring.words(berlin))
  }

  @Test fun anEventThatMakesNoSenseIsRefusedWithAReason() {
    for ((start, end) in listOf("2027-01-09T15:00" to "2027-01-09T14:00", "2027-01-09T15:00" to "2027-01-09T15:00", "2027-01-11" to "2027-01-09", "2027-01-09T15:00" to "2027-01-09", "tomorrow" to null, "2027-02-30" to null, "2027-01-09T15:00+05:00" to null)) {
      assertThrows("$start $end", IllegalArgumentException::class.java) { plan(start, end) }
    }
    assertThrows(IllegalArgumentException::class.java) { plan("2027-01-09T15:00", zone = "PKT time") }
    assertThrows(IllegalArgumentException::class.java) { plan("2027-01-09T15:00", title = " \u202E ") }
    assertThrows(IllegalArgumentException::class.java) { plan("2027-01-09T15:00", title = "x".repeat(101)) }
    assertThrows(IllegalArgumentException::class.java) { plan("2026-12-27T16:59") }
  }

  @Test fun theTitleHoldsOnlyWhatTheOwnerCanSee() =
    assertEquals("Dentist When: never", EventAsk.of("Dentist\u202E\nWhen:\u200B  never", "2027-01-09", null, null, null, false).title)

  @Test fun anAccountsMainCalendarComesBeforeThePhonesOwn() {
    val all = listOf(CalendarRef(1, "Phone", true, true), CalendarRef(4, "Holidays", false, false), CalendarRef(5, "Personal", true, false))
    assertEquals(5L, CalendarRef.pick(all, null)?.id)
    assertEquals(1L, CalendarRef.pick(all.take(1), null)?.id)
    assertEquals(4L, CalendarRef.pick(all, "holidays")?.id)
    assertNull(CalendarRef.pick(all, "Family"))
    assertNull(CalendarRef.pick(emptyList(), null))
  }

  @Test fun theLongestEventIsStillShownWholeInTheApproval() {
    val p = plan("2027-09-29T10:00", "2027-09-30T10:00", "America/Argentina/ComodRivadavia", "x".repeat(100))
    val gate = Gates(now = { 0L }).open("r", GateKind.CONFIRM, "Calendar", "Add an event", p.title, details = p.details(karachi, CalendarRef(1, "c".repeat(80), true, false), listOf(Busy("y".repeat(300), p.begin, p.end))))
    val full = GateCopy.full(gate)
    assertTrue(full, "x".repeat(100) in full && "c".repeat(80) in full && "Nothing is replaced." in full && p.words(karachi) in full)
  }

  @Test fun theApprovalNamesTheAccountAndSaysWhenSomeoneElseOwnsTheCalendar() {
    val p = plan("2027-01-09T15:00")
    fun line(c: CalendarRef) = p.details(karachi, c, emptyList()).lines()[1]
    assertEquals("Calendar: Personal (sample@example.com)", line(CalendarRef(1, "Personal", true, false, "sample@example.com")))
    assertEquals("Calendar: sample@example.com", line(CalendarRef(1, "sample@example.com", true, false, "sample@example.com")))
    assertEquals("Calendar: Team (sample@example.com), shared: someone else owns it", line(CalendarRef(1, "Team", false, false, "sample@example.com", shared = true)))
    assertEquals("Calendar: Phone (on this phone only)", line(CalendarRef(1, "Phone", true, true, "local")))
    assertEquals("a name can't add a line", "Calendar: Team When: never (sample@example.com), shared: someone else owns it", line(CalendarRef(1, "Team\nWhen: never", false, false, "sample@example.com", shared = true)))
  }

  @Test fun aSharedCalendarIsNeverTheDefaultWhileThereIsAnOwnOne() =
    assertEquals(1L, CalendarRef.pick(listOf(CalendarRef(3, "Team", true, false, "sample@example.com", shared = true), CalendarRef(1, "Phone", true, true)), null)?.id)

  @Test fun aCalendarIsSharedWhenItsOwnerIsSomeoneElse() {
    val me = "sample@example.com"
    assertEquals(false, CalendarRef.shared(me, "Sample@Example.com", ownerRights = true))
    assertEquals("an own second calendar", false, CalendarRef.shared(me, "abc123@group.calendar.google.com", ownerRights = true))
    assertEquals(true, CalendarRef.shared(me, "other@example.com", ownerRights = true))
    assertEquals(true, CalendarRef.shared(me, "abc123@group.calendar.google.com", ownerRights = false))
  }
}
