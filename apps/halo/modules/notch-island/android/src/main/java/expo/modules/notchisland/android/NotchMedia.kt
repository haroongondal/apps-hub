package expo.modules.notchisland.android

import android.app.PendingIntent
import android.graphics.Bitmap
import android.os.Handler
import android.os.Looper
import expo.modules.notchisland.core.AlarmSnapshot
import expo.modules.notchisland.core.LinkCardRow
import expo.modules.notchisland.core.MessageSnapshot
import expo.modules.notchisland.core.ProgressSnapshot
import expo.modules.notchisland.core.RingShown

data class MediaInfo(val title: String?, val artist: String?, val art: Bitmap?, val playing: Boolean)

// The call and alarm notifications' own action PendingIntents, in memory only while they last; null hides the button.
data class CallInfo(val startedAt: Long, val key: String, val speaker: PendingIntent?, val hangUp: PendingIntent?)

data class AlarmInfo(val snap: AlarmSnapshot, val snooze: PendingIntent?, val dismiss: PendingIntent?)

// tap: the message notification's contentIntent, null to open the app's launcher activity instead.
data class MessageInfo(val snap: MessageSnapshot, val tap: PendingIntent?)

/** State the notification listener feeds and the island reads. */
object NotchMedia {
  @Volatile var media: MediaInfo? = null
  @Volatile var call: CallInfo? = null
  @Volatile var progress: ProgressSnapshot? = null
  @Volatile var ring: RingShown? = null
  @Volatile var alarm: AlarmInfo? = null
  @Volatile var message: MessageInfo? = null
  // Wall-clock time the open pill last folded; a message posted before it has been seen.
  @Volatile var messageSeenUntil = 0L
  // I9: set by Halo's links; built at each bind from what Halo already read, and null while the phone is locked.
  @Volatile var links: (() -> LinkCardRow?)? = null
  @Volatile var onChange: (() -> Unit)? = null

  private val main = Handler(Looper.getMainLooper())

  fun changed() {
    main.post { onChange?.invoke() }
  }
}
