package expo.modules.notchisland.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class LinkCardTest {
  private val row = LinkCardRow("2 waiting · Briefing", listOf("Reply to Ali", "", "Bill due 25 Nov", "2 to-dos today", "Fourth"))

  @Test fun theRowShowsOnlyOnAnUnlockedLitScreen() {
    assertEquals(LinkCardRow(row.head, listOf("Reply to Ali", "Bill due 25 Nov", "2 to-dos today")), LinkCard.shown(locked = false, screenOn = true, row = row))
    assertNull("locked", LinkCard.shown(locked = true, screenOn = true, row = row))
    assertNull("screen off", LinkCard.shown(locked = false, screenOn = false, row = row))
    assertNull("lock state unknown", LinkCard.shown(locked = null, screenOn = true, row = row))
    assertNull("screen state unknown", LinkCard.shown(locked = false, screenOn = null, row = row))
    assertNull("nothing from Halo", LinkCard.shown(locked = false, screenOn = true, row = null))
    assertNull("no head", LinkCard.shown(locked = false, screenOn = true, row = row.copy(head = " ")))
  }

  @Test fun theRowGetsItsOwnHeightInTheOpenCard() {
    assertEquals(88, PillGeometry.rowDp("links"))
    val with = PillGeometry.expandedHeight(100, listOf("media", "links"), 1f)
    val without = PillGeometry.expandedHeight(100, listOf("media"), 1f)
    assertEquals(88 + PillGeometry.ROW_GAP_DP, with - without)
  }
}
