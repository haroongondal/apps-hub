package expo.modules.haloengine.android

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.drawable.Icon
import expo.modules.haloengine.core.BatteryAlert
import expo.modules.haloengine.core.BatteryReading
import expo.modules.haloengine.core.BatterySay
import expo.modules.haloengine.core.BatteryText
import expo.modules.haloengine.core.Charge

/** The battery page's notifications. A tap opens that page, except on the morning note, which opens the phone's own battery settings. */
object BatteryNotes {
  const val EXTRA_PAGE = "page"
  const val PAGE = "battery"
  private const val LOUD = "battery_alarm"
  private const val QUIET = "battery_quiet"
  private const val FIRST_ID = 7010

  private fun id(a: BatteryAlert) = FIRST_ID + a.ordinal

  fun say(ctx: Context, say: BatterySay, r: BatteryReading, closed: Charge?) {
    val nm = ctx.getSystemService(NotificationManager::class.java)
    nm.createNotificationChannel(NotificationChannel(LOUD, "Battery alarms", NotificationManager.IMPORTANCE_HIGH))
    nm.createNotificationChannel(NotificationChannel(QUIET, "Battery notes without sound", NotificationManager.IMPORTANCE_LOW))
    val (title, body) = BatteryText.of(say.alert, r, closed?.fullMs ?: 0)
    nm.notify(
      id(say.alert),
      Notification.Builder(ctx, if (say.loud) LOUD else QUIET)
        .setSmallIcon(Icon.createWithResource(ctx, ctx.applicationInfo.icon))
        .setContentTitle(title)
        .setContentText(body)
        .setStyle(Notification.BigTextStyle().bigText(body))
        .setContentIntent(tap(ctx, say.alert))
        .setAutoCancel(true)
        .build(),
    )
  }

  /** "Unplug now" is stale once the cable is out, and "low" once it is in. */
  fun clear(ctx: Context, plugged: Boolean) {
    val nm = ctx.getSystemService(NotificationManager::class.java)
    for (a in if (plugged) listOf(BatteryAlert.LOW) else listOf(BatteryAlert.UNPLUG, BatteryAlert.HEAT)) nm.cancel(id(a))
  }

  private fun tap(ctx: Context, a: BatteryAlert): PendingIntent? {
    val i = if (a == BatteryAlert.MORNING) Intent(Intent.ACTION_POWER_USAGE_SUMMARY).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    else ctx.packageManager.getLaunchIntentForPackage(ctx.packageName)?.putExtra(EXTRA_PAGE, PAGE) ?: return null
    return PendingIntent.getActivity(ctx, id(a), i, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
  }
}
