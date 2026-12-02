package expo.modules.opentunnelnative.core

/**
 * When the 1 Hz traffic meter reads the tunnel's counters. Only the home screen shows them, so the meter runs only while JS listens
 * and the app is on screen: a VPN that stays up all day (Always-on included, with the app never opened) must not read the engine's
 * statistics every second for nobody, or wake the JS thread behind other apps.
 */
object TrafficCadence {
  /** Someone can see the meter: JS subscribed to the events and the app is on screen. */
  fun shown(visible: Boolean, listening: Boolean): Boolean = visible && listening

  /** Another tick is posted only while the meter runs (a tunnel is up) and is [shown]. */
  fun keepTicking(running: Boolean, visible: Boolean, listening: Boolean): Boolean = running && shown(visible, listening)

  /** Shown again with a tunnel up: restart the ticks with fresh baselines, so the first reading is one second's bytes, not the unseen time's. */
  fun resume(wasShown: Boolean, shown: Boolean, running: Boolean): Boolean = !wasShown && shown && running
}
