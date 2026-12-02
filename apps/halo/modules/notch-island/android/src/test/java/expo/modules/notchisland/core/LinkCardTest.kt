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

  @Test fun aShownRowIsWatchedAndClosesTheMomentTheLockReadsLocked() {
    assertEquals(LinkWatch.KEEP, LinkCard.watch(rowShown = true, locked = false, screenOn = true))
    assertEquals("Lockdown: keyguard up, screen still on", LinkWatch.CLOSE, LinkCard.watch(rowShown = true, locked = true, screenOn = true))
    assertEquals(LinkWatch.CLOSE, LinkCard.watch(rowShown = true, locked = false, screenOn = false))
    assertEquals(LinkWatch.CLOSE, LinkCard.watch(rowShown = true, locked = null, screenOn = true))
    assertEquals(LinkWatch.CLOSE, LinkCard.watch(rowShown = true, locked = false, screenOn = null))
    for (locked in listOf(true, false, null)) assertEquals(LinkWatch.STOP, LinkCard.watch(rowShown = false, locked = locked, screenOn = true))
    assertEquals(500L, LinkCard.WATCH_MS)
  }

  @Test fun theRowGetsItsOwnHeightInTheOpenCard() {
    assertEquals(88, PillGeometry.rowDp("links"))
    val with = PillGeometry.expandedHeight(100, listOf("media", "links"), 1f)
    val without = PillGeometry.expandedHeight(100, listOf("media"), 1f)
    assertEquals(88 + PillGeometry.ROW_GAP_DP, with - without)
  }
}
