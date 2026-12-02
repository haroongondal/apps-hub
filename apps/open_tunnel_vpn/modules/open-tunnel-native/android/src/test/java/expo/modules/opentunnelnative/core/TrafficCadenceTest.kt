package expo.modules.opentunnelnative.core

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class TrafficCadenceTest {
  @Test fun ticksOnlyWhileATunnelIsUpTheAppIsOnScreenAndJsListens() {
    assertTrue(TrafficCadence.keepTicking(running = true, visible = true, listening = true))
    assertFalse(TrafficCadence.keepTicking(running = true, visible = false, listening = true))
    assertFalse(TrafficCadence.keepTicking(running = false, visible = true, listening = true))
    assertFalse(TrafficCadence.keepTicking(running = false, visible = false, listening = false))
  }

  @Test fun alwaysOnWithTheAppNeverOpenedDoesNotTick() {
    // No activity event has come yet (visible keeps its default) but no JS ever subscribed: nobody to show the meter to.
    assertFalse(TrafficCadence.keepTicking(running = true, visible = true, listening = false))
  }

  @Test fun theFirstSubscriberStartsARunningMeterAndTheLastOneLeavingStopsIt() {
    assertTrue(TrafficCadence.resume(TrafficCadence.shown(true, false), TrafficCadence.shown(true, true), running = true))
    assertFalse(TrafficCadence.keepTicking(running = true, visible = true, listening = false))
    // A subscriber while off screen starts nothing until the app is in front.
    assertFalse(TrafficCadence.resume(TrafficCadence.shown(false, false), TrafficCadence.shown(false, true), running = true))
  }

  @Test fun comingBackOnScreenRestartsOnlyARunningMeter() {
    assertTrue(TrafficCadence.resume(wasShown = false, shown = true, running = true))
    assertFalse(TrafficCadence.resume(wasShown = false, shown = true, running = false))
    // Already shown (a second foreground event) or going away: no second tick chain.
    assertFalse(TrafficCadence.resume(wasShown = true, shown = true, running = true))
    assertFalse(TrafficCadence.resume(wasShown = true, shown = false, running = true))
  }
}
