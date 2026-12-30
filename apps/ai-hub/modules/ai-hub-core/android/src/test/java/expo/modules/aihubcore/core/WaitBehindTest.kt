package expo.modules.aihubcore.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class WaitBehindTest {
  @Test fun aCardAloneTwiceInARowIsOver() {
    val behind = WaitBehind()
    assertEquals("the window in front may just be closing, and the card on its way back", 1_000L, behind.next(alone = true))
    assertNull(behind.next(alone = true))
  }

  @Test fun aWindowInFrontOfTheCardKeepsItHoweverLongItStays() {
    val behind = WaitBehind()
    val waits = List(8) { behind.next(alone = false) }
    assertEquals("looked for less and less often", listOf(2_000L, 4_000L, 8_000L, 16_000L, 30_000L, 30_000L, 30_000L, 30_000L), waits)
    assertEquals(1_000L, behind.next(alone = true))
    assertEquals("another window opened", 2_000L, behind.next(alone = false))
    assertEquals(1_000L, behind.next(alone = true))
    assertNull(behind.next(alone = true))
  }
}
