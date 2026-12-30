package expo.modules.haloengine.android

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.BatteryManager
import android.os.Build
import android.os.PowerManager
import expo.modules.haloengine.core.Battery
import expo.modules.haloengine.core.BatteryAlert
import expo.modules.haloengine.core.BatteryReading
import expo.modules.haloengine.core.BatteryRun
import expo.modules.haloengine.core.PowerState
import expo.modules.haloengine.core.SettingsBattery
import java.time.LocalDate
import java.time.LocalTime
import java.util.concurrent.Executors

/**
 * Follows the battery while HaloService runs, lights on or off. It only listens to what Android sends anyway: no timer, no wake lock,
 * so it never holds the phone awake. The rules are in core/Battery.kt.
 */
class BatteryWatch(private val ctx: Context) {
  private val worker = Executors.newSingleThreadExecutor()
  private var on = false
  private var rules: SettingsBattery? = null

  // Worker thread only.
  private val run = BatteryRun(BatteryStore.get(ctx))
  private var seen: BatteryReading? = null

  private val receiver = object : BroadcastReceiver() {
    override fun onReceive(context: Context, i: Intent) {
      val at = System.currentTimeMillis()
      worker.execute { runCatching { synchronized(BatteryStore.get(ctx)) { take(i, at) } }.onFailure { ProbeLog.log(ctx, "battery", "reading FAILED ${it.javaClass.simpleName}") } }
    }
  }

  fun sync(s: SettingsBattery) {
    if (s == rules) return
    rules = s
    listen(s.enabled)
    clear(s)
  }

  // On the worker, so a reading that still had the old switches is done by then and cannot put its note back.
  private fun clear(s: SettingsBattery) = worker.execute { BatteryNotes.clear(ctx, Battery.stale(s, seen)) }

  private fun listen(wanted: Boolean) {
    if (wanted == on) return
    on = wanted
    if (wanted) {
      worker.execute { run.pause() }
      // The last reading is sent again at once, so the watch starts with the battery as it is.
      ctx.registerReceiver(receiver, IntentFilter(Intent.ACTION_BATTERY_CHANGED), Context.RECEIVER_NOT_EXPORTED)
    } else {
      runCatching { ctx.unregisterReceiver(receiver) }
    }
    ProbeLog.log(ctx, "battery", "watch ${if (wanted) "on" else "off"}")
  }

  fun stop() {
    listen(false)
    // After Stop nobody looks at the battery any more, so no note may stay. When Android ends the service, the next start decides.
    if (Comebacks.stopped(ctx)) clear(SettingsBattery(enabled = false))
    worker.shutdown()
  }

  private fun take(i: Intent, at: Long) {
    val r = reading(ctx, i, at) ?: return
    seen = r
    val s = HaloService.settings.battery
    val prefs = ctx.getSharedPreferences("halo_battery", Context.MODE_PRIVATE)
    val wasLow = prefs.getBoolean("lowTold", false)
    val low = Battery.lowTold(wasLow, r)
    val now = LocalTime.now()
    val (says, closed, failed) = run.take(r, s, now.hour * 60 + now.minute, low)
    if (failed != null) ProbeLog.log(ctx, "battery", "history not saved: ${failed.javaClass.simpleName}")
    val lowNow = low || says.any { it.alert == BatteryAlert.LOW }
    if (lowNow != wasLow) prefs.edit().putBoolean("lowTold", lowNow).apply()
    BatteryNotes.clear(ctx, Battery.stale(s, r))
    for (say in says) {
      ProbeLog.log(ctx, "battery", "said ${say.alert.name.lowercase()} loud=${say.loud}")
      BatteryNotes.say(ctx, say, r, closed)
    }
  }

  companion object {
    fun reading(ctx: Context, i: Intent, at: Long): BatteryReading? {
      val percent = PowerState.percent(i.getIntExtra(BatteryManager.EXTRA_LEVEL, -1), i.getIntExtra(BatteryManager.EXTRA_SCALE, -1)) ?: return null
      val plugged = PowerState.charging(i.getIntExtra(BatteryManager.EXTRA_STATUS, -1), i.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0))
      val counter = ctx.getSystemService(BatteryManager::class.java).getLongProperty(BatteryManager.BATTERY_PROPERTY_CHARGE_COUNTER)
      return BatteryReading(at, percent, plugged, i.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, 0), Battery.mah(counter, percent))
    }

    /** The battery this moment, for the page while it is open; null fields are what this phone does not tell. */
    fun now(ctx: Context): Map<String, Any?>? {
      val i = ctx.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED)) ?: return null
      val r = reading(ctx, i, System.currentTimeMillis()) ?: return null
      val bm = ctx.getSystemService(BatteryManager::class.java)
      val charging = i.getIntExtra(BatteryManager.EXTRA_STATUS, -1) == BatteryManager.BATTERY_STATUS_CHARGING
      val toFull = if (charging) bm.computeChargeTimeRemaining().takeIf { it > 0 } else null
      val left = if (r.plugged) null else runCatching { ctx.getSystemService(PowerManager::class.java).batteryDischargePrediction?.toMinutes() }.getOrNull()
      return mapOf(
        "percent" to r.percent,
        "plugged" to r.plugged,
        "charging" to charging,
        "celsius" to r.tempTenths / 10.0,
        "watts" to if (charging) Battery.watts(bm.getLongProperty(BatteryManager.BATTERY_PROPERTY_CURRENT_NOW), i.getIntExtra(BatteryManager.EXTRA_VOLTAGE, 0)) else null,
        "minutesToFull" to toFull?.let { it / 60_000 },
        "minutesLeft" to left?.takeIf { it > 0 },
        "cycles" to if (Build.VERSION.SDK_INT >= 34) i.getIntExtra(BatteryManager.EXTRA_CYCLE_COUNT, 0).takeIf { it > 0 } else null,
      )
    }

    fun history(ctx: Context): Map<String, Any?> {
      val store = BatteryStore.get(ctx)
      runCatching { store.prune() }
      val month = store.month(LocalDate.now())
      return mapOf(
        "charges" to store.charges(500).map {
          mapOf(
            "start" to it.start, "end" to it.end, "from" to it.from, "to" to it.to, "celsius" to it.hottest / 10.0, "fullMs" to it.fullMs, "hotMs" to it.hotMs,
            "points" to it.points, "mah" to it.gainedMah, "moved" to it.moved,
          )
        },
        "month" to mapOf("fullMs" to month.fullMs, "hotMs" to month.hotMs, "points" to month.points),
      )
    }
  }
}
