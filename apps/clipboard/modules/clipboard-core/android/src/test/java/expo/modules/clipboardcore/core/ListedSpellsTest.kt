package expo.modules.clipboardcore.core

import expo.modules.clipboardcore.core.ListedSpells.Spell
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ListedSpellsTest {
  private val bankThenChat = ListedSpells.note(ListedSpells.note(emptyList(), true, 100), false, 200)

  @Test fun aCopyMadeInAListedAppIsCoveredEvenWhenTheServiceMissedIt() {
    assertEquals(listOf(Spell(100, 200)), bankThenChat)
    assertTrue(ListedSpells.covers(bankThenChat, 150))
  }

  @Test fun copiesFromOtherAppsAreStillSaved() {
    assertFalse(ListedSpells.covers(bankThenChat, 99))
    assertFalse(ListedSpells.covers(bankThenChat, 201))
    assertFalse(ListedSpells.covers(emptyList(), 150))
  }

  @Test fun anOpenSpellCoversEverythingSinceItStarted() {
    val open = ListedSpells.note(emptyList(), true, 100)
    assertTrue(ListedSpells.covers(open, 5_000))
    assertFalse(ListedSpells.covers(open, 99))
  }

  // The process died at an unknown time with the bank in front; the next start closes the spell then, at 900.
  @Test fun aCopyMadeAfterTheProcessDiedIsStillCovered() {
    val afterRestart = ListedSpells.note(ListedSpells.note(emptyList(), true, 100), false, 900)
    assertTrue(ListedSpells.covers(afterRestart, 500))
    assertFalse("copies after the restart are saved again", ListedSpells.covers(afterRestart, 901))
  }

  private fun front(event: String?, active: String?) = ListedSpells.listedInFront(event, active, "clipboard") { it == "bank" }

  @Test fun aKeyboardOrOverlayDoesNotEndASpell() {
    assertEquals(true, front(event = "other.keyboard", active = "bank"))
    assertEquals(true, front(event = "halo", active = "bank"))
    assertEquals("the bank's window cannot be read", null, front(event = "other.keyboard", active = null))
    assertEquals(null, front(event = null, active = "clipboard"))
  }

  @Test fun onlyAnotherAppsOwnWindowEndsASpell() {
    assertEquals(false, front(event = "chat", active = "chat"))
    assertEquals(false, front(event = null, active = "home"))
    assertEquals("a listed app whose window cannot be read still starts one", true, front(event = "bank", active = null))
    assertEquals(true, front(event = null, active = "bank"))
  }

  @Test fun repeatedEventsAddNothingAndOldSpellsAreDropped() {
    val open = ListedSpells.note(emptyList(), true, 100)
    assertEquals(open, ListedSpells.note(open, true, 150))
    assertEquals(bankThenChat, ListedSpells.note(bankThenChat, false, 300))
    var many = emptyList<Spell>()
    repeat(50) { many = ListedSpells.note(ListedSpells.note(many, true, it * 10L), false, it * 10L + 5) }
    assertEquals(ListedSpells.KEEP, many.size)
    assertEquals(Spell(490, 495), many.last())
  }

  @Test fun survivesARestartAndBadData() {
    val spells = ListedSpells.note(bankThenChat, true, 300)
    assertEquals(spells, ListedSpells.decode(ListedSpells.encode(spells)))
    assertEquals(emptyList<Spell>(), ListedSpells.decode(null))
    assertEquals(listOf(Spell(1, 2)), ListedSpells.decode("x,1-2,3,a-4,5-b"))
  }
}
