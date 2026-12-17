package expo.modules.deputyagent.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Wave 7: what a pinned shortcut's id may be. */
class QuickDraftEdgeTest {
  @Test fun idsAreAsciiLettersDigitsDashOrUnderscoreUpToSixtyFour() {
    assertTrue(QuickOpen.isTaskId("a".repeat(64)))
    assertFalse(QuickOpen.isTaskId("a".repeat(65)))
    for (bad in listOf("", "١٢٣", "ab cd", "ab\n", "ab/../cd", "ab%00", "café", "ab​cd")) assertFalse(bad, QuickOpen.isTaskId(bad))
  }

  @Test fun onlyDeputysOwnShortcutIdsNameATask() {
    assertEquals("a1b2c3d4", QuickOpen.taskIdOf(QuickOpen.shortcutId("a1b2c3d4")))
    assertNull(QuickOpen.taskIdOf("task-"))
    assertNull(QuickOpen.taskIdOf("Task-a1b2c3d4"))
    assertNull(QuickOpen.taskIdOf("task-a1b2 c3d4"))
  }

  @Test fun anOddExtraOpensNoTaskAndNeverCarriesText() {
    val task = SavedTask("a1b2c3d4", "Alarm", "Tell me my next alarm", emptyList())
    assertNull(QuickOpen.parse("other.action", "a1b2c3d4") { task })
    assertNull(QuickOpen.parse(QuickOpen.ACTION_OPEN_TASK, 12345) { task })
    assertNull(QuickOpen.parse(QuickOpen.ACTION_OPEN_TASK, "Pay Bob 5000") { task })
    assertEquals(QuickDraft.New, QuickOpen.parse(QuickOpen.ACTION_NEW_DRAFT, "a1b2c3d4") { task })
  }

  @Test fun urduAndEmojiNamesAreCutToTheShortLabel() {
    assertEquals("صبح کا الارم", QuickOpen.shortLabel("  صبح کا الارم  "))
    val cut = QuickOpen.shortLabel("ہر صبح مجھے میرا اگلا الارم بتاؤ")
    assertEquals(QuickOpen.SHORT_LABEL_MAX, cut.length)
    assertTrue(cut.endsWith("…"))
    assertFalse(QuickOpen.shortLabel("a".repeat(23) + "😀😀").contains('�'))
  }

  @Test fun aSwitchedOffShortcutIsLeftAloneAndOthersAppsShortcutsAreIgnored() {
    val plan = QuickOpen.sync(listOf(QuickOpen.Pinned("task-gone", false), QuickOpen.Pinned("other-1", true), QuickOpen.Pinned("task-gone2", true)), emptyList())
    assertEquals(listOf("task-gone2"), plan.disable)
  }
}
