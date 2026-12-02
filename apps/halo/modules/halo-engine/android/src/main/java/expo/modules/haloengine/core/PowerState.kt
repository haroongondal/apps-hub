package expo.modules.haloengine.core

object PowerState {
  const val LOW_PERCENT = 15
  const val ALARM_SOON_MS = 60 * 60_000L

  /**
   * Plugged in (EXTRA_PLUGGED, a positive AC, USB, wireless or dock flag) and nothing else: a hot, full or limited battery
   * pauses charging while plugged, and some batteries still say charging or full after the cable comes out. status is
   * kept for the callers but does not decide.
   */
  @Suppress("UNUSED_PARAMETER")
  fun charging(status: Int, plugged: Int): Boolean = plugged > 0

  fun percent(level: Int, scale: Int): Int? = if (level < 0 || scale <= 0) null else level * 100 / scale

  fun lowBattery(percent: Int?, charging: Boolean): Boolean = !charging && percent != null && percent <= LOW_PERCENT

  fun alarmSoon(nextAlarmMs: Long?, nowMs: Long): Boolean = nextAlarmMs != null && nextAlarmMs >= nowMs && nextAlarmMs - nowMs <= ALARM_SOON_MS
}
