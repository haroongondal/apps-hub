package expo.modules.haloengine.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Wave 14: battery and charging on the always-on face and the dots, at 0, 100 and an unknown level. */
class BatteryLightsTest {
  private fun face(pct: Int, charging: Boolean = false, date: Boolean = true) =
    FaceInput(9, 41, 0, "Wed 18 Nov", pct, charging, null, IntArray(0), 0f, 0f, 1080f, 2400f, FaceOptions(date = date, battery = true))

  @Test fun theFaceShowsZeroAndAHundredPercent() {
    assertEquals("Wed 18 Nov · 0%", face(0).infoLine())
    assertEquals("Wed 18 Nov · 100% charging", face(100, charging = true).infoLine())
  }

  // BatteryManager answers Integer.MIN_VALUE when it cannot read the level; FaceView passes that on as -1.
  @Test fun anUnknownLevelShowsNoPercentInsteadOfZero() {
    assertEquals("Wed 18 Nov", face(-1).infoLine())
    assertEquals("", face(-1, charging = true, date = false).infoLine())
    assertEquals("Wed 18 Nov", face(Int.MIN_VALUE).infoLine())
  }

  @Test fun lowBatteryIsAtFifteenPercentOrLessAndNeverWhileCharging() {
    assertTrue(PowerState.lowBattery(PowerState.percent(0, 100), charging = false))
    assertTrue(PowerState.lowBattery(PowerState.percent(15, 100), charging = false))
    assertFalse(PowerState.lowBattery(PowerState.percent(16, 100), charging = false))
    assertFalse(PowerState.lowBattery(PowerState.percent(0, 100), charging = true))
    assertFalse(PowerState.lowBattery(PowerState.percent(-1, 100), charging = false))
    assertFalse(PowerState.lowBattery(PowerState.percent(50, 0), charging = false))
  }
}
