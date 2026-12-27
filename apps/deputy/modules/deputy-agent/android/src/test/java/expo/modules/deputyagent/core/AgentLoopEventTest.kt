package expo.modules.deputyagent.core

import java.time.LocalDateTime
import java.time.ZoneId
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** A calendar event took 18 steps and an approval to type its title (2026-12-27); now it is one step and one approval for all of it. */
class AgentLoopEventTest {
  private val karachi = ZoneId.of("Asia/Karachi")
  private val sunday = ms("2026-12-27T17:00")

  private fun ms(local: String) = LocalDateTime.parse(local).atZone(karachi).toInstant().toEpochMilli()

  private class Book(
    val apps: List<String> = listOf("com.calendar"),
    val calendars: List<CalendarRef>? = listOf(CalendarRef(1, "Phone", main = true, local = true), CalendarRef(2, "Work", main = false, local = false), CalendarRef(3, "Personal", main = true, local = false, account = "sample@example.com")),
    val busy: List<Busy> = emptyList(),
    val keeps: Boolean = true,
  ) : CalendarBook {
    var asked = 0
    val added = mutableListOf<Pair<EventPlan, CalendarRef>>()
    override fun apps() = apps
    override suspend fun writable() = calendars.also { asked++ }
    override fun during(begin: Long, end: Long) = busy
    override fun add(event: EventPlan, calendar: CalendarRef) = keeps.also { if (it) added += event to calendar }
  }

  private val events = mutableListOf<RunEvent>()
  private lateinit var gates: Gates
  private val trust = mapOf("com.locked" to TrustLevel.BLOCKED, "com.look" to TrustLevel.READ_ONLY)

  private fun TestScope.loop(book: Book?, model: LlmProvider, allowed: Set<String>? = null): AgentLoop {
    val policy = Policy({ trust[it] ?: TrustLevel.STANDARD }, allowed, "com.haroon.deputy")
    gates = Gates(now = { testScheduler.currentTime })
    return AgentLoop(
      "r1", PagePhone({ page("com.home", "Home", "Clock", "Chat", "Maps", "Files", "Music") }), model, gates, policy,
      Guard(Caps(), Prices(1.0, 0.1, 2.0), { testScheduler.currentTime }, 0.0), ObservationBuilder(policy, "Deputy"), "SYSTEM", events::add,
      code = { RUN_CODE }, calendar = book, zone = { karachi }, now = { sunday + testScheduler.currentTime },
    )
  }

  private fun event(args: String) = turn("add_event", args)
  private val dentist = """{"title":"Dentist","start":"2026-12-31T15:00"}"""

  @Test fun oneStepAndOneApprovalAddTheWholeEvent() = runTest {
    val book = Book()
    val model = Turns(event(dentist), finish("Added"))
    launch { loop(book, model).run("add the dentist on Thursday at 3 pm") }
    runCurrent()
    val gate = gates.pending()!!
    assertEquals("Add an event \"Dentist\" in Calendar\nWhen: Thursday 31 December 2026, 15:00 to 16:00\nCalendar: Personal (sample@example.com)", GateCopy.full(gate))
    assertFalse("the short row can't show all of it, so it can't approve it", GateCopy.row(gate).second)
    assertTrue("nothing before the yes", book.added.isEmpty())
    gates.resolve(gate.id, approve = true, text = null)
    advanceUntilIdle()
    val (plan, into) = book.added.single()
    assertEquals(listOf("Dentist", ms("2026-12-31T15:00"), ms("2026-12-31T16:00"), false, "Asia/Karachi"), listOf(plan.title, plan.begin, plan.end, plan.allDay, plan.zone.id))
    assertEquals(3L, into.id)
    assertEquals(1, events.count { it is RunEvent.GateOpened })
    assertEquals("one step, then the end", 2, model.seen.size)
    assertTrue(model.seen[1].contains("Added to the calendar: Dentist, Thursday 31 December 2026, 15:00 to 16:00. It has no reminder."))
    assertEquals(RunStatus.DONE, events.filterIsInstance<RunEvent.Finished>().single().status)
  }

  @Test fun aNoOrNoAnswerAddsNothing() = runTest {
    for (answer in listOf(false, null)) {
      events.clear()
      val book = Book()
      launch { loop(book, Turns(event(dentist))).run("t") }
      runCurrent()
      if (answer == null) advanceTimeBy(Gates.TIMEOUT_MS + 1) else gates.resolve(gates.pending()!!.id, approve = answer, text = null)
      advanceUntilIdle()
      assertTrue(book.added.isEmpty())
      assertEquals(RunStatus.DECLINED, events.filterIsInstance<RunEvent.Finished>().single().status)
    }
  }

  @Test fun aStopWhileTheOwnerDecidesAddsNothing() = runTest {
    val book = Book()
    val job = launch { loop(book, Turns(event(dentist))).run("t") }
    runCurrent()
    val id = gates.pending()!!.id
    job.cancel()
    gates.resolve(id, approve = true, text = null)
    advanceUntilIdle()
    assertTrue(book.added.isEmpty())
  }

  @Test fun whatElseIsOnIsShownToTheOwnerButNeverToTheModelOrTheLog() = runTest {
    val book = Book(busy = listOf(Busy("Salary talk", ms("2026-12-31T15:30"), ms("2026-12-31T16:30")), Busy("Ends as it starts", ms("2026-12-31T14:00"), ms("2026-12-31T15:00"))))
    val model = Turns(event(dentist), finish("Added"))
    launch { loop(book, model).run("t") }
    runCurrent()
    val gate = gates.pending()!!
    assertTrue(gate.details!!, gate.details!!.endsWith("At the same time: \"Salary talk\", 15:30 to 16:30. Nothing is replaced."))
    gates.resolve(gate.id, approve = true, text = null)
    advanceUntilIdle()
    assertEquals(1, book.added.size)
    assertFalse((model.seen + events.filterIsInstance<RunEvent.Step>().map { it.toString() }).any { "Salary" in it || "Personal" in it || "sample@" in it })
  }

  /** Runs the call with nobody to say yes; returns what the model was told. */
  private suspend fun TestScope.told(book: Book?, args: String, allowed: Set<String>? = null): String {
    val model = Turns(event(args), finish("x"))
    loop(book, model, allowed).run("t")
    assertNull(gates.pending())
    assertTrue(events.none { it is RunEvent.GateOpened } && book?.added.isNullOrEmpty())
    return model.seen[1]
  }

  @Test fun aDateInThePastGoesBackToTheModelBeforeAnyoneIsAsked() = runTest {
    val book = Book()
    assertTrue(told(book, """{"title":"Dentist","start":"2026-01-09T15:00"}""").contains("in the past: it is now Sunday 27 December 2026, 17:00"))
    assertEquals("not even for calendar access", 0, book.asked)
  }

  @Test fun aPastDateTheOwnerAskedForSaysSoInTheApproval() = runTest {
    launch { loop(Book(), Turns(event("""{"title":"Dentist","start":"2026-12-20","past":true}"""))).run("t") }
    runCurrent()
    assertTrue(gates.pending()!!.details!!.endsWith("This is in the past."))
    gates.resolve(gates.pending()!!.id, approve = false, text = null)
  }

  @Test fun withoutACalendarOrAccessToItNothingIsAskedOrAdded() = runTest {
    assertTrue(told(Book(calendars = null), dentist).contains("may not use the calendar"))
    assertTrue(told(Book(calendars = emptyList()), dentist).contains("no calendar that takes new events"))
    val unknown = told(Book(), """{"title":"Dentist","start":"2026-12-31T15:00","calendar":"Family"}""")
    assertTrue(unknown.contains("no calendar has that name"))
    assertFalse("a calendar's name is often an email address", unknown.contains("Personal"))
    assertTrue(told(null, dentist).contains("denied"))
  }

  @Test fun theOwnersLimitsOnTheCalendarAppHold() = runTest {
    for ((apps, allowed) in listOf(
      listOf("com.locked") to null, listOf("com.calendar", "com.locked") to null, listOf("com.look") to null, listOf("com.calendar") to setOf("com.chat"), emptyList<String>() to null,
    )) {
      val book = Book(apps = apps)
      assertTrue("$apps", told(book, dentist, allowed).contains("denied"))
      assertEquals("$apps", 0, book.asked)
    }
  }

  @Test fun anEventTheCalendarDidNotKeepIsNotReportedAsAdded() = runTest {
    val model = Turns(event(dentist), finish("x"))
    launch { loop(Book(keeps = false), model).run("t") }
    runCurrent()
    gates.resolve(gates.pending()!!.id, approve = true, text = null)
    advanceUntilIdle()
    assertTrue(model.seen[1].contains("nothing was added"))
  }
}
