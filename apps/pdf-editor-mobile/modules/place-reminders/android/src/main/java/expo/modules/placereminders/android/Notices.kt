package expo.modules.placereminders.android

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.core.app.NotificationCompat

object Notices {
  // A new id: the old channel was made before it was locked, and Android fixes a channel's lock-screen visibility when it is first made.
  private const val CHANNEL = "place-reminders-locked"
  private const val OLD_CHANNEL = "place-reminders"

  /**
   * The item title stays off the lock screen: VISIBILITY_PRIVATE alone does that only when the owner hides sensitive content
   * (Android shows it by default), so the channel is made with lockscreenVisibility PRIVATE and the lock screen shows "Reminder".
   */
  fun post(context: Context, itemId: String, title: String) {
    val manager = context.getSystemService(NotificationManager::class.java)
    if (manager.getNotificationChannel(CHANNEL) == null) {
      val off = manager.getNotificationChannel(OLD_CHANNEL)?.importance == NotificationManager.IMPORTANCE_NONE
      manager.createNotificationChannel(
        NotificationChannel(CHANNEL, "Place reminders", if (off) NotificationManager.IMPORTANCE_NONE else NotificationManager.IMPORTANCE_HIGH)
          .apply { lockscreenVisibility = Notification.VISIBILITY_PRIVATE },
      )
    }
    manager.deleteNotificationChannel(OLD_CHANNEL)
    val open = Intent(Intent.ACTION_VIEW, Uri.parse("pdfeditor://item?id=${Uri.encode(itemId)}"))
      .setPackage(context.packageName)
    val tap = PendingIntent.getActivity(context, 0, open, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    val public = NotificationCompat.Builder(context, CHANNEL).setSmallIcon(android.R.drawable.ic_dialog_map).setContentTitle("Reminder").build()
    val notice = NotificationCompat.Builder(context, CHANNEL)
      .setSmallIcon(android.R.drawable.ic_dialog_map)
      .setContentTitle("Reminder")
      .setContentText(title)
      .setContentIntent(tap)
      .setAutoCancel(true)
      .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
      .setPublicVersion(public)
      .build()
    manager.notify(itemId.hashCode(), notice)
  }
}
