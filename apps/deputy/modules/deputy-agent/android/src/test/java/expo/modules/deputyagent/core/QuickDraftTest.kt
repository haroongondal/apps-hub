package expo.modules.deputyagent.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test

class QuickDraftTest {
  private val alarm = SavedTask("a1b2c3d4", "Next alarm", "Open the clock app and tell me my next alarm", listOf("com.android.deskclock"))
  private val tasks = listOf(alarm)
  private fun lookup(id: String) = tasks.firstOrNull { it.id == id }

  @Test fun theTileOpensANewEmptyDraft() {
    assertSame(QuickDraft.New, QuickOpen.parse(QuickOpen.ACTION_NEW_DRAFT, null, ::lookup))
    // The tile's request carries no id; one sent anyway is never read.
    assertSame(QuickDraft.New, QuickOpen.parse(QuickOpen.ACTION_NEW_DRAFT, "a1b2c3d4", ::lookup))
  }

  @Test fun aShortcutOpensTheSavedTaskLookedUpLocally() {
    assertEquals(QuickDraft.Task(alarm), QuickOpen.parse(QuickOpen.ACTION_OPEN_TASK, "a1b2c3d4", ::lookup))
  }

  @Test fun theWidgetsOtherButtonsShowAPartOfTheScreenAndNoDraft() {
    assertEquals(QuickDraft.Show(QuickDraft.Place.SAVED), QuickOpen.parse(QuickOpen.ACTION_OPEN_SAVED, null, ::lookup))
    assertEquals(QuickDraft.Show(QuickDraft.Place.HISTORY), QuickOpen.parse(QuickOpen.ACTION_OPEN_HISTORY, null, ::lookup))
    assertEquals(QuickDraft.Show(QuickDraft.Place.REPEATING), QuickOpen.parse(QuickOpen.ACTION_OPEN_REPEATING, "a1b2c3d4", ::lookup))
    assertEquals(listOf("saved", "history", "repeat"), QuickDraft.Place.entries.map { it.key })
  }

  @Test fun aShortcutForADeletedTaskSaysSoAndNamesTheShortcut() {
    assertEquals(QuickDraft.Deleted("deadbeef"), QuickOpen.parse(QuickOpen.ACTION_OPEN_TASK, "deadbeef", ::lookup))
    assertEquals("This task was deleted", QuickOpen.DELETED)
  }

  @Test fun anythingButAWellFormedIdOpensNoDraft() {
    var looked = 0
    val counting = { id: String -> looked++; lookup(id) }
    for (bad in listOf<Any?>(null, "", " ", "a1b2 c3d4", "../tasks", "x".repeat(65), "Open the clock app", 42, listOf("a1b2c3d4"))) {
      assertNull("$bad", QuickOpen.parse(QuickOpen.ACTION_OPEN_TASK, bad, counting))
    }
    assertEquals("a bad id is never looked up", 0, looked)
    assertNull(QuickOpen.parse(null, "a1b2c3d4", ::lookup))
    assertNull(QuickOpen.parse("android.intent.action.MAIN", "a1b2c3d4", ::lookup))
    assertNull(QuickOpen.parse("com.haroon.deputy.action.PROPOSE_TASK", "a1b2c3d4", ::lookup))
  }

  @Test fun shortcutIdsRoundTripAndOthersAreIgnored() {
    assertEquals("task-a1b2c3d4", QuickOpen.shortcutId("a1b2c3d4"))
    assertEquals("a1b2c3d4", QuickOpen.taskIdOf("task-a1b2c3d4"))
    assertNull(QuickOpen.taskIdOf("a1b2c3d4"))
    assertNull(QuickOpen.taskIdOf("task-"))
    assertNull(QuickOpen.taskIdOf("task-a b"))
    assertTrue(QuickOpen.isTaskId("a1b2c3d4"))
    assertFalse(QuickOpen.isTaskId(null))
  }

  @Test fun syncSwitchesOffDeletedTasksAndRelabelsTheRest() {
    val plan = QuickOpen.sync(
      listOf(
        QuickOpen.Pinned("task-a1b2c3d4", true),
        QuickOpen.Pinned("task-deadbeef", true),
        QuickOpen.Pinned("task-0badf00d", false), // already off: left as it is
        QuickOpen.Pinned("someone-else", true),
      ),
      tasks,
    )
    assertEquals(listOf("task-deadbeef"), plan.disable)
    assertEquals(listOf(alarm), plan.update)
    assertEquals(QuickOpen.SyncPlan(emptyList(), emptyList()), QuickOpen.sync(emptyList(), tasks))
  }

  @Test fun shortLabelsAreCut() {
    assertEquals("Next alarm", QuickOpen.shortLabel("  Next alarm "))
    val long = QuickOpen.shortLabel("Pay the electricity bill for the flat")
    assertTrue(long.length <= QuickOpen.SHORT_LABEL_MAX)
    assertTrue(long.endsWith("…"))
  }

  @Test fun theInboxHandsOverOneRequestOnce() {
    var told = 0
    QuickDraftInbox.listener = { told++ }
    try {
      QuickDraftInbox.put(QuickDraft.New)
      QuickDraftInbox.put(QuickDraft.Task(alarm))
      assertEquals(2, told)
      assertEquals(QuickDraft.Task(alarm), QuickDraftInbox.take())
      assertNull(QuickDraftInbox.take())
    } finally {
      QuickDraftInbox.listener = null
    }
  }
}
