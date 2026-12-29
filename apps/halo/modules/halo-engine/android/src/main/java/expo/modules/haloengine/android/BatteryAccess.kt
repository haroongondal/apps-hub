package expo.modules.haloengine.android

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.BatteryManager
import android.os.Process
import android.os.SystemClock
import android.os.health.SystemHealthManager
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

/**
 * "Check battery access" in Diagnostics: which of the three permissions given from a computer work on this phone, and how long each
 * takes. Nothing else uses them, and what they answer is neither kept nor shown.
 */
object BatteryAccess {
  private const val REPORT_LIMIT_S = 20L
  /** BatteryManager.BATTERY_PROPERTY_STATE_OF_HEALTH, which the public SDK leaves out. */
  private const val STATE_OF_HEALTH = 10

  fun check(ctx: Context): List<Map<String, Any?>> = listOf(
    timed("report") { held(ctx, Manifest.permission.DUMP) && held(ctx, Manifest.permission.PACKAGE_USAGE_STATS) && report() },
    timed("health") { held(ctx, Manifest.permission.BATTERY_STATS) && ctx.getSystemService(BatteryManager::class.java).getIntProperty(STATE_OF_HEALTH) in 1..100 },
    timed("time") { held(ctx, Manifest.permission.BATTERY_STATS) && ctx.getSystemService(SystemHealthManager::class.java).takeUidSnapshot(Process.SYSTEM_UID) != null },
  )

  private fun held(ctx: Context, permission: String) = ctx.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED

  private fun timed(id: String, works: () -> Boolean): Map<String, Any?> {
    val t = SystemClock.elapsedRealtime()
    val ok = runCatching(works).getOrDefault(false)
    return mapOf("id" to id, "ok" to ok, "ms" to SystemClock.elapsedRealtime() - t)
  }

  private fun report(): Boolean {
    val p = ProcessBuilder("dumpsys", "batterystats", "--usage").redirectErrorStream(true).start()
    thread { if (!p.waitFor(REPORT_LIMIT_S, TimeUnit.SECONDS)) p.destroyForcibly() }
    var size = 0L
    var refused = false
    p.inputStream.bufferedReader().forEachLine {
      size += it.length
      if (it.contains("Permission Denial")) refused = true
    }
    return p.waitFor() == 0 && !refused && size > 200
  }
}
