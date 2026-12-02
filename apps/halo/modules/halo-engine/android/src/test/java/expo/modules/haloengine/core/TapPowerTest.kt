package expo.modules.haloengine.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class TapPowerTest {
  @Test fun theTapRunsOnlyWhileTheLightsAreOnAndTheScreenIsOnWithoutTheAlwaysOnScreen() {
    assertTrue(TapPower.wanted(lightsOn = true, screenOn = true, aodShowing = false))
    assertFalse("screen off", TapPower.wanted(lightsOn = true, screenOn = false, aodShowing = false))
    assertFalse("the always-on screen draws its own edge", TapPower.wanted(lightsOn = true, screenOn = true, aodShowing = true))
    assertFalse("lights off", TapPower.wanted(lightsOn = false, screenOn = true, aodShowing = false))
    assertFalse(TapPower.wanted(lightsOn = false, screenOn = false, aodShowing = true))
  }

  @Test fun screenOffStopsAndScreenOnStartsOnlyOnce() {
    assertEquals(TapAction.STOP, TapPower.action(wanted = false, tapOn = true))
    assertEquals(TapAction.NONE, TapPower.action(wanted = false, tapOn = false))
    assertEquals(TapAction.START, TapPower.action(wanted = true, tapOn = false))
    assertEquals("a second SCREEN_ON or USER_PRESENT does not make a second tap", TapAction.NONE, TapPower.action(wanted = true, tapOn = true))
  }

  @Test fun aScreenCycleWritesNoMoreProbeLinesThanTheTickItReplaces() {
    for (pausedMs in listOf(0L, 1_000L, 4_999L, 5_000L, 14_999L, 15_000L, 60_000L, 3_600_000L)) {
      val tickLines = pausedMs / TapPower.TICK_MS
      val ours = if (TapPower.logResume(pausedMs)) 1 else 0
      assertTrue("paused $pausedMs ms", ours <= tickLines)
    }
    assertFalse(TapPower.logResume(TapPower.LOG_AFTER_MS - 1))
    assertTrue(TapPower.logResume(TapPower.LOG_AFTER_MS))
  }

  @Test fun stateLinesRestBrieflyAfterAResume() {
    assertFalse(TapPower.quietState(10_000L, null))
    assertTrue(TapPower.quietState(10_000L, 10_000L))
    assertTrue(TapPower.quietState(11_999L, 10_000L))
    assertFalse(TapPower.quietState(12_000L, 10_000L))
    assertFalse("a clock that went back is not quiet", TapPower.quietState(9_000L, 10_000L))
  }
}
