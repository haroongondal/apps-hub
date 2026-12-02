package expo.modules.inflowcore.android

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context

/**
 * A channel for notifications with personal text (names, money, medicines). VISIBILITY_PRIVATE on a notification shows its
 * public version on a secure lock screen only when the owner has turned off "Show sensitive content", which Android shows by
 * default; a channel created with lockscreenVisibility PRIVATE forces the public version whatever that setting says. Android
 * fixes that field when a channel is first created, so these channels have new ids and [old] is deleted. An old channel the
 * owner had turned off stays off.
 */
object LockedChannel {
  fun ensure(ctx: Context, id: String, name: String, importance: Int, old: String) {
    val nm = ctx.getSystemService(NotificationManager::class.java) ?: return
    if (nm.getNotificationChannel(id) == null) {
      val off = nm.getNotificationChannel(old)?.importance == NotificationManager.IMPORTANCE_NONE
      nm.createNotificationChannel(
        NotificationChannel(id, name, if (off) NotificationManager.IMPORTANCE_NONE else importance).apply { lockscreenVisibility = Notification.VISIBILITY_PRIVATE },
      )
    }
    nm.deleteNotificationChannel(old)
  }
}
