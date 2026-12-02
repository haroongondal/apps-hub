package expo.modules.haloengine.core

enum class TapAction { START, STOP, NONE }

/**
 * When the audio tap (Visualizer at its highest capture rate) should run. Nothing draws the music on a dark screen, and the
 * always-on screen's edge moves by itself (RandomMotion), so the tap rests while the screen is off or the always-on screen shows.
 */
object TapPower {
  /** The tick writes one probe.log line every 5 s while the tap runs. */
  const val TICK_MS = 5_000L
  /** A pause shorter than three ticks writes no line, so a pause and resume never write more than the ticks they replace. */
  const val LOG_AFTER_MS = 3 * TICK_MS
  /** State lines in this window after a resume are not written: a fresh tap always starts idle and then hears the music again. */
  const val SETTLE_MS = 2_000L

  fun wanted(lightsOn: Boolean, screenOn: Boolean, aodShowing: Boolean): Boolean = lightsOn && screenOn && !aodShowing

  /** tapOn: the tap runs, or a retry for it is waiting. */
  fun action(wanted: Boolean, tapOn: Boolean): TapAction = when {
    wanted && !tapOn -> TapAction.START
    !wanted && tapOn -> TapAction.STOP
    else -> TapAction.NONE
  }

  /** One probe.log line for a resume, only after a pause long enough that the tick would have written at least three. */
  fun logResume(pausedMs: Long): Boolean = pausedMs >= LOG_AFTER_MS

  fun quietState(nowMs: Long, resumedAtMs: Long?): Boolean = resumedAtMs != null && nowMs - resumedAtMs in 0 until SETTLE_MS
}
