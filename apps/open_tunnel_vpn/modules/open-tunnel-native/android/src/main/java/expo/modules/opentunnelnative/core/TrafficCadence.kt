package expo.modules.opentunnelnative.core

/**
 * When the 1 Hz traffic meter reads the tunnel's counters. Only the home screen shows them, so the meter rests while the app is not
 * on screen: a VPN that stays up all day must not read the engine's statistics and wake the JS thread every second behind other apps.
 */
object TrafficCadence {
  /** Another tick is posted only while the meter runs (a tunnel is up) and the app is on screen. */
  fun keepTicking(running: Boolean, visible: Boolean): Boolean = running && visible

  /** Back on screen with a tunnel up: restart the ticks with fresh baselines, so the first reading is one second's bytes, not the hidden time's. */
  fun resume(wasVisible: Boolean, visible: Boolean, running: Boolean): Boolean = !wasVisible && visible && running
}
