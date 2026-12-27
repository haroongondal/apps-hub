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
    assertTrue(ListedSpells.covers(bankThenChat, 150, watching = true))
    assertTrue("the service being off now changes nothing about a closed spell", ListedSpells.covers(bankThenChat, 150, watching = false))
  }

  @Test fun copiesFromOtherAppsAreStillSaved() {
    assertFalse(ListedSpells.covers(bankThenChat, 99, watching = true))
    assertFalse(ListedSpells.covers(bankThenChat, 201, watching = true))
    assertFalse(ListedSpells.covers(emptyList(), 150, watching = true))
  }

  @Test fun anOpenSpellCountsOnlyWhileTheServiceWatches() {
    val open = ListedSpells.note(emptyList(), true, 100)
    assertTrue(ListedSpells.covers(open, 5_000, watching = true))
    assertFalse("a killed service must not block saving for ever", ListedSpells.covers(open, 5_000, watching = false))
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
