package expo.modules.notchisland.android

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.database.ContentObserver
import android.graphics.drawable.Icon
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import expo.modules.notchisland.core.NotchSwitch
import expo.modules.notchisland.core.listChange
import expo.modules.notchisland.core.serviceEnabled

/** Notices when the Notch's switch in Accessibility settings went off, and says so once. No app may turn it on again by itself. */
object NotchWatch {
  // Other parts of the phone rewrite the whole list (its Screenshot app was the last writer on 2026-12-29); a Notch that is back by then is no news.
  private const val SETTLE_MS = 5_000L
  private const val FILE = "notch_switch"
  private const val CHANNEL = "notch_off"
  private const val NOTICE_ID = 7004
  private val CLASS = NotchAccessibilityService::class.java.name

  /** Set by halo-engine, which owns the log in Diagnostics. */
  @Volatile var log: ((Context, String) -> Unit)? = null

  // Everything below runs on the main thread.
  private val main = Handler(Looper.getMainLooper())
  private var list: String? = null
  private var watching = false

  /** Called on every path that wakes Halo; the first call in a process also starts watching the setting. */
  fun look(ctx: Context, path: String) {
    val app = ctx.applicationContext
    main.post {
      watch(app)
      settle(app, path)
    }
  }

  /** On, off, or null when it is off and the person left it so. Reads only. */
  fun reported(ctx: Context): Boolean? = load(ctx).reported(serviceEnabled(read(ctx), ctx.packageName, CLASS))

  fun keepOff(ctx: Context) {
    save(ctx, load(ctx).keptOff())
    ctx.getSystemService(NotificationManager::class.java).cancel(NOTICE_ID)
  }

  /** The service's own page is for the system only, so this opens the list and asks Settings to scroll to the Notch and highlight it. */
  fun settingsIntent(ctx: Context): Intent {
    val ours = ComponentName(ctx.packageName, CLASS).flattenToString()
    return Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)
      .putExtra(":settings:fragment_args_key", ours)
      .putExtra(":settings:show_fragment_args", Bundle().apply { putString(":settings:fragment_args_key", ours) })
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
  }

  private fun read(ctx: Context): String? = Settings.Secure.getString(ctx.contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES)

  private fun watch(app: Context) {
    if (watching) return
    watching = true
    list = read(app)
    val uri = Settings.Secure.getUriFor(Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES)
    app.contentResolver.registerContentObserver(uri, false, object : ContentObserver(main) {
      override fun onChange(selfChange: Boolean) = changed(app)
    })
  }

  private fun changed(app: Context) {
    val now = read(app)
    val c = listChange(list, now, app.packageName, CLASS)
    list = now
    if (c.notchMoved || c.left > 0 || c.joined > 0) log?.invoke(app, "accessibility list changed: notch=${if (c.notch) "on" else "off"} moved=${c.notchMoved} others left=${c.left} joined=${c.joined}")
    settle(app, "watch")
  }

  private fun settle(app: Context, path: String) {
    main.removeCallbacksAndMessages(this)
    if (serviceEnabled(read(app), app.packageName, CLASS)) return record(app, path)
    if (load(app).wasOn) main.postAtTime({ record(app, path) }, this, SystemClock.uptimeMillis() + SETTLE_MS)
  }

  private fun record(app: Context, path: String) {
    val on = serviceEnabled(read(app), app.packageName, CLASS)
    val before = load(app)
    val (state, tell) = before.seen(on, System.currentTimeMillis())
    if (state != before) save(app, state)
    if (on) app.getSystemService(NotificationManager::class.java).cancel(NOTICE_ID)
    if (!tell) return
    log?.invoke(app, "switched off, found by path=$path")
    notice(app)
  }

  private fun prefs(ctx: Context) = ctx.applicationContext.getSharedPreferences(FILE, Context.MODE_PRIVATE)

  private fun load(ctx: Context): NotchSwitch = prefs(ctx).run { NotchSwitch(getBoolean("wasOn", false), getLong("offSince", 0L).takeIf { it > 0 }) }

  private fun save(ctx: Context, s: NotchSwitch) = prefs(ctx).edit().putBoolean("wasOn", s.wasOn).putLong("offSince", s.offSince ?: 0L).apply()

  private fun notice(app: Context) {
    val nm = app.getSystemService(NotificationManager::class.java)
    nm.createNotificationChannel(NotificationChannel(CHANNEL, "When the Notch is turned off", NotificationManager.IMPORTANCE_LOW))
    val text = "To turn it back on, tap here, open Downloaded apps, tap Notch and turn on its switch. If you want it off, open Halo and tap Keep it off."
    nm.notify(
      NOTICE_ID,
      Notification.Builder(app, CHANNEL)
        .setSmallIcon(Icon.createWithResource(app, app.applicationInfo.icon))
        .setContentTitle("The Notch was turned off")
        .setContentText(text)
        .setStyle(Notification.BigTextStyle().bigText(text))
        .setContentIntent(PendingIntent.getActivity(app, 0, settingsIntent(app), PendingIntent.FLAG_IMMUTABLE))
        .setAutoCancel(true)
        .build(),
    )
  }
}
