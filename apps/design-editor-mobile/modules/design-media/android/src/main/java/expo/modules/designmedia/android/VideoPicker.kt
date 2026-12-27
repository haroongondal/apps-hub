package expo.modules.designmedia.android

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.provider.MediaStore
import expo.modules.designmedia.core.pickMax
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import java.util.concurrent.atomic.AtomicReference

class NoPicker : CodedException("Couldn't open your videos. Try again.")

// Android's own photo picker, for videos: it shows them as pictures and gives this app only the ones the person taps.
object VideoPicker {
  private const val REQUEST = 7341
  private val waiting = AtomicReference<Promise?>(null)

  fun open(activity: Activity?, room: Int, promise: Promise) {
    if (activity == null) return promise.reject(NoPicker())
    if (!waiting.compareAndSet(null, promise)) return promise.resolve(emptyList<String>())
    val intent = Intent(MediaStore.ACTION_PICK_IMAGES).setType("video/*")
    pickMax(room, MediaStore.getPickImagesMaxLimit())?.let { intent.putExtra(MediaStore.EXTRA_PICK_IMAGES_MAX, it) }
    try {
      activity.startActivityForResult(intent, REQUEST)
    } catch (_: ActivityNotFoundException) {
      waiting.getAndSet(null)?.reject(NoPicker())
    }
  }

  // The access is kept, so a video still being put together opens again after the app restarts.
  fun onResult(ctx: Context, requestCode: Int, data: Intent?) {
    if (requestCode != REQUEST) return
    val many = data?.clipData?.let { c -> (0 until c.itemCount).mapNotNull { c.getItemAt(it).uri } }
    val uris = many ?: listOfNotNull(data?.data)
    uris.forEach { Access.persist(ctx, it) }
    waiting.getAndSet(null)?.resolve(uris.map { it.toString() })
  }

  fun drop() {
    waiting.getAndSet(null)?.resolve(emptyList<String>())
  }
}
