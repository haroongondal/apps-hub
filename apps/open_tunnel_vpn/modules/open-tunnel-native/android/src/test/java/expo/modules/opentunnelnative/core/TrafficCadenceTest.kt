package expo.modules.opentunnelnative.core

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class TrafficCadenceTest {
  @Test fun ticksOnlyWhileATunnelIsUpAndTheAppIsOnScreen() {
    assertTrue(TrafficCadence.keepTicking(running = true, visible = true))
    assertFalse(TrafficCadence.keepTicking(running = true, visible = false))
    assertFalse(TrafficCadence.keepTicking(running = false, visible = true))
    assertFalse(TrafficCadence.keepTicking(running = false, visible = false))
  }

  @Test fun comingBackOnScreenRestartsOnlyARunningMeter() {
    assertTrue(TrafficCadence.resume(wasVisible = false, visible = true, running = true))
    assertFalse(TrafficCadence.resume(wasVisible = false, visible = true, running = false))
    // Already on screen (a second foreground event) or going away: no second tick chain.
    assertFalse(TrafficCadence.resume(wasVisible = true, visible = true, running = true))
    assertFalse(TrafficCadence.resume(wasVisible = true, visible = false, running = true))
  }
}
