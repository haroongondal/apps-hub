package expo.modules.deputyagent.core

import java.time.DayOfWeek
import java.time.LocalDateTime
import java.time.ZoneId
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class DeputyWidgetContentTest {
  private val zone = ZoneId.of("Asia/Karachi")
  private val now = LocalDateTime.of(2026, 12, 25, 22, 0).atZone(zone).toInstant().toEpochMilli() // a Friday
  private val morning = Schedule("s1", "Morning messages", "Read my new messages from Ali", 8, 0, DayOfWeek.entries.toSet(), true, 1)
  private val tonight = Schedule("s2", "Tidy downloads", "Clear old downloads", 23, 15, setOf(DayOfWeek.FRIDAY), true, 2)
  private val off = Schedule("s3", "Switched off", "x", 9, 0, DayOfWeek.entries.toSet(), false, 3)
  private val lunch = SavedTask("a1b2c3d4", "Order lunch", "Order the usual from the restaurant", emptyList())
  private val draft = Draft.of("d1", "Reply to this", "Private text from Sara", null, now, "Inflow", emptyList())

  private fun build(serviceOn: Boolean = true, running: Boolean = false, needsOk: Boolean = false, schedules: List<Schedule> = listOf(morning, tonight, off), tasks: List<SavedTask> = listOf(lunch), drafts: List<Draft> = listOf(draft)) =
    DeputyWidgetContent.build(serviceOn, running, needsOk, schedules, tasks, drafts, now, zone)

  @Test fun theSoonestRepeatingTaskComesFirstThenDraftsThenSavedTasks() {
    assertEquals(
      listOf("Tidy downloads" to "23:15", "Morning messages" to "Tomorrow 08:00", "Draft suggested by Inflow" to "Draft", "Order lunch" to "Saved"),
      build().lines.map { it.text to it.detail },
    )
  }

  @Test fun theTitleSaysWhatDeputyIsDoing() {
    assertEquals("Ready", build().title)
    assertEquals("Deputy is off", build(serviceOn = false).title)
    assertEquals("Working on a task", build(running = true).title)
    assertEquals("Needs your OK", build(running = true, needsOk = true).title)
    assertEquals("a gate left from a run that ended is not waiting", "Ready", build(needsOk = true).title)
  }

  @Test fun stopReplacesNewTaskOnlyWhileATaskRuns() {
    assertEquals(listOf("New task", "Saved", "History", "Repeating"), build().buttons.map { it.label })
    assertEquals(listOf("Stop", "Saved", "History", "Repeating"), build(running = true).buttons.map { it.label })
    assertTrue(build().buttons.none { it.target == DeputyWidgetContent.STOP })
  }

  @Test fun noTaskTextOrSharedTextIsEverShown() {
    val shown = build().let { c -> c.title + c.lines.joinToString { it.text + it.detail } }
    for (secret in listOf("Ali", "restaurant", "Sara", "Reply to this")) assertFalse(shown, shown.contains(secret))
  }

  @Test fun aSavedTasksLineOpensThatTaskAndNothingElseReadsAsOne() {
    assertEquals("a1b2c3d4", DeputyWidgetContent.taskId(build().lines.last().target))
    for (t in listOf(null, "", "task:", "task:a b", DeputyWidgetContent.STOP, QuickOpen.ACTION_NEW_DRAFT)) assertNull(DeputyWidgetContent.taskId(t))
  }

  @Test fun everyTargetIsSomethingQuickDraftActivityUnderstands() {
    val c = build()
    for (t in (c.buttons.map { it.target } + c.lines.mapNotNull { it.target }).filter { DeputyWidgetContent.taskId(it) == null }) {
      assertTrue(t, QuickOpen.parse(t, null) { null } != null)
    }
  }
}
