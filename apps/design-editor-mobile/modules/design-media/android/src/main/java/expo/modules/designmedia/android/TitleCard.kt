package expo.modules.designmedia.android

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF
import android.net.Uri
import android.util.Log
import expo.modules.designmedia.core.Blur
import expo.modules.designmedia.core.ComposePlan
import expo.modules.designmedia.core.Reel
import expo.modules.designmedia.core.ReelBlock
import java.io.File
import java.security.MessageDigest
import kotlin.math.max

// The reel's title card as a picture in the app's cache: the hero photo's crop, blurred on the CPU (Blur.box on a quarter-
// size copy, then drawn up to the output size) and darkened, so the words read without a second GL pass. In the safe retry
// the words are drawn into it too, so that retry lays nothing over the photos. A few cards are kept, keyed by what drew them;
// nothing here leaves the phone.
object TitleCard {
  private const val TAG = "TitleCard"
  private const val KEEP = 4

  fun bake(ctx: Context, plan: ComposePlan, reel: ReelBlock): String? = runCatching {
    val title = reel.title ?: return null
    val shot = reel.shots.firstOrNull()?.takeIf { it.title } ?: return null
    val w = plan.width
    val h = plan.height
    val dir = File(ctx.cacheDir, "reel-title").apply { mkdirs() }
    val key = sha("${plan.clips[0].uri}|${shot.from}|${w}x$h|${title.text}|${title.sub}|${title.font}|${reel.safe}|${Reel.TITLE_DARKEN}")
    val file = File(dir, "$key.jpg")
    if (!file.isFile) {
      val sw = max(8, w / 4)
      val sh = max(8, h / 4)
      val small = ReelEffects.photoLayer(ctx, Uri.parse(plan.clips[0].uri), shot.from, sw, sh, "natural")
      val px = IntArray(sw * sh)
      small.getPixels(px, 0, sw, 0, 0, sw, sh)
      val r = max(2, sw / 40)
      small.setPixels(Blur.darken(Blur.box(px, sw, sh, r, r), Reel.TITLE_DARKEN), 0, sw, 0, 0, sw, sh)
      val card = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
      val canvas = Canvas(card)
      canvas.drawBitmap(small, null, RectF(0f, 0f, w.toFloat(), h.toFloat()), Paint(Paint.FILTER_BITMAP_FLAG))
      small.recycle()
      if (reel.safe) {
        val words = ReelEffects.titleLayer(ctx, title.text, title.sub, title.font, w, h)
        canvas.drawBitmap(words, 0f, 0f, null)
        words.recycle()
      }
      val tmp = File(dir, "$key.tmp")
      tmp.outputStream().use { card.compress(Bitmap.CompressFormat.JPEG, 92, it) }
      card.recycle()
      if (!tmp.renameTo(file)) { tmp.delete(); return null }
      dir.listFiles()?.filter { it.name.endsWith(".jpg") }?.sortedByDescending { it.lastModified() }?.drop(KEEP)?.forEach { it.delete() }
    }
    Uri.fromFile(file).toString()
  }.onFailure { Log.w(TAG, "title card not made: ${it.javaClass.simpleName}") }.getOrNull()

  private fun sha(s: String): String =
    MessageDigest.getInstance("SHA-256").digest(s.toByteArray()).joinToString("") { "%02x".format(it) }.take(24)
}
