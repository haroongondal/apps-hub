package expo.modules.haloengine.core

/** The words of the battery notifications: what happened, then what to do. */
object BatteryText {
  fun of(alert: BatteryAlert, r: BatteryReading, fullMs: Long): Pair<String, String> = when (alert) {
    BatteryAlert.UNPLUG -> "The battery is at ${r.percent}%" to "Unplug the charger now. A battery that stays below full ages more slowly."
    BatteryAlert.HEAT -> "The battery is at ${r.tempTenths / 10} °C" to "Heat ages it. Unplug the charger, take the case off and keep the phone out of the sun."
    BatteryAlert.LOW -> "The battery is at ${r.percent}%" to "Charge it soon. Running it empty wears it more."
    BatteryAlert.MORNING -> {
      val h = (fullMs / 3_600_000).toInt()
      "Full for $h ${if (h == 1) "hour" else "hours"} on the charger" to "A battery ages faster while it stays full. Tap for the battery settings: some phones can stop at 80% by themselves."
    }
  }
}
