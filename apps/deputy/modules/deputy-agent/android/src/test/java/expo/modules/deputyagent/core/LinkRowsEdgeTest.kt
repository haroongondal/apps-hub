package expo.modules.deputyagent.core

import java.time.DayOfWeek
import java.time.Instant
import java.time.ZoneId
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Wave 7: the waiting and runs shares at their limits. Runs in the JVM harness, unlike LinkRowsTest, which reads app-link fixtures. */
class LinkRowsEdgeTest {
  private val zone = ZoneId.of("Asia/Karachi")
  private val now = Instant.parse("2026-11-24T03:00:00Z")
  private fun schedule(i: Int, hour: Int) = Schedule("s$i", "Task $i", "Do $i", hour, 0, DayOfWeek.entries.toSet(), true, 1_000L + i)

  @Test fun waitingKeepsTheOkFirstThenTheSoonestAndStopsAtTheLimit() {
    val schedules = List(120) { schedule(it, 23 - it % 24) }
    val rows = LinkRows.waiting(LiveGate("0000000a", "Do 3", 9L), schedules, emptyList(), emptyList(), now, zone)
    assertEquals(LinkRows.WAITING_MAX_ROWS, rows.size)
    assertEquals(LiveGate("0000000a", "Do 3", 9L).let { WaitingRow(10L, "Task 3", 9L, LinkRows.WAITING_FOR_OK) }, rows.first())
    val due = rows.drop(1).map { it.dueAt!! }
    assertEquals(due.sorted(), due)
  }

  @Test fun aSuggestedDraftIsLabelledByTheAppOnOneLineAndNeverByItsText() {
    val d = Draft.of("d", "Pay Bob 5000", "Bob's account 1234", null, 5L, source = "Inflow\nPay Bob")
    val row = LinkRows.waiting(null, emptyList(), emptyList(), listOf(d), now, zone).single()
    assertEquals("Draft suggested by Inflow Pay Bob", row.label)
    assertFalse(row.label.contains('\n'))
    assertFalse(row.label.contains("1234"))
  }

  @Test fun aSwitchedOffRepeatingTaskIsNotWaiting() {
    val off = schedule(1, 9).copy(enabled = false)
    assertTrue(LinkRows.waiting(null, listOf(off), emptyList(), emptyList(), now, zone).isEmpty())
  }

  @Test fun runsNeverCarryTheSummaryOrAProposedOrSuggestedTask() {
    val runs = listOf(
      RunSummary("0000000a", "Tell me my alarm", 1L, "done", "Ali said: send 5000", 0.0, 2, "on_demand", 2L),
      RunSummary("0000000b", "Pay Bob", 1L, "done", null, 0.0, 2, "proposed_task", 2L),
      RunSummary("0000000c", "Unknown trigger", 1L, "done", null, 0.0, 2, "something_new", 2L),
      RunSummary("1234567890abcdef", "Too long an id", 1L, "done", null, 0.0, 2, "on_demand", 2L),
    )
    val rows = LinkRows.runs(runs)
    assertEquals(listOf(RunRow(10L, "Tell me my alarm", "done", 2L)), rows)
  }

  @Test fun onlyAnUidHoldingNexusMayReadRuns() {
    assertFalse(LinkRows.runsReader(listOf("com.haroon.pdfeditor.debug")))
    assertFalse(LinkRows.runsReader(listOf("com.haroon.PDFEDITOR")))
  }

  // Inflow's ask shares and TunnelWall's shield refuse a shared uid; Deputy's run history must too.
  @Test fun aSharedUidThatAlsoHoldsNexusMayNotReadRuns() {
    assertFalse(LinkRows.runsReader(listOf("com.haroon.pdfeditor", "com.haroon.other")))
    assertFalse(LinkRows.runsReader(listOf("com.haroon.other", "com.haroon.pdfeditor")))
    assertTrue(LinkRows.runsReader(listOf("com.haroon.pdfeditor")))
  }
}
