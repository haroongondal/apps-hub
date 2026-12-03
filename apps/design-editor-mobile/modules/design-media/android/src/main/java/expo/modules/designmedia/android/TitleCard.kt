package expo.modules.designmedia.android

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.net.Uri
import android.util.Log
import expo.modules.designmedia.core.Blur
import expo.modules.designmedia.core.ComposePlan
import expo.modules.designmedia.core.Reel
import expo.modules.designmedia.core.ReelBlock
import expo.modules.designmedia.core.TitleCards
import java.io.File
import java.security.MessageDigest
import java.util.concurrent.Executors
import kotlin.math.max

// The reel's title card as a picture in the app's cache: the hero photo's crop, blurred on the CPU (Blur.box on a quarter-
// size copy, then drawn up to the output size) and darkened, so the words read without a second GL pass. In the safe retry
// the words are drawn into it too, so that retry lays nothing over the photos. A few cards are kept, keyed by what drew them
// (TitleCards.key: the words only when they are baked in); nothing here leaves the phone. The preview never bakes on the UI
// thread: it takes a cached card or asks bakeLater (TitleCards.use).
object TitleCard {
  private const val TAG = "TitleCard"
  private const val KEEP = 4
  private val worker = Executors.newSingleThreadExecutor { r -> Thread(r, "reel-title-card").apply { isDaemon = true } }
  private val asked = HashSet<String>()

  private fun file(ctx: Context, plan: ComposePlan, reel: ReelBlock): File? {
    val title = reel.title ?: return null
    val shot = reel.shots.firstOrNull()?.takeIf { it.title } ?: return null
    val key = sha(TitleCards.key(plan.clips[0].uri, shot.from, plan.width, plan.height, title, reel.safe, Reel.TITLE_DARKEN))
    return File(File(ctx.cacheDir, "reel-title"), "$key.jpg")
  }

  /** The card if it is already in the cache (a file check only, fine on the UI thread), else null. */
  fun cached(ctx: Context, plan: ComposePlan, reel: ReelBlock): String? =
    runCatching { file(ctx, plan, reel)?.takeIf { it.isFile }?.let { Uri.fromFile(it).toString() } }.getOrNull()

  /** Bakes off the UI thread, once per card; `ready` runs on the worker thread when a new card is in the cache. */
  fun bakeLater(ctx: Context, plan: ComposePlan, reel: ReelBlock, ready: () -> Unit) {
    val name = runCatching { file(ctx, plan, reel)?.name }.getOrNull() ?: return
    synchronized(asked) { if (!asked.add(name)) return }
    val app = ctx.applicationContext
    worker.execute {
      val made = bake(app, plan, reel)
      synchronized(asked) { asked.remove(name) }
      if (made != null) ready()
    }
  }

  fun bake(ctx: Context, plan: ComposePlan, reel: ReelBlock): String? = runCatching {
    val title = reel.title ?: return null
    val shot = reel.shots.firstOrNull()?.takeIf { it.title } ?: return null
    val file = file(ctx, plan, reel) ?: return null
    val dir = file.parentFile!!.apply { mkdirs() }
    val w = plan.width
    val h = plan.height
    if (!file.isFile) {
      val sw = max(8, w / 4)
      val sh = max(8, h / 4)
      val small = runCatching { ReelEffects.photoLayer(ctx, Uri.parse(plan.clips[0].uri), shot.from, sw, sh, "natural") }
        .onFailure { Log.w(TAG, "hero not read: ${it.javaClass.simpleName}") }.getOrNull()
      val background = TitleCards.background(small != null, reel.safe) ?: return null
      val card = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
      val canvas = Canvas(card)
      if (background == TitleCards.Background.HERO && small != null) {
        val px = IntArray(sw * sh)
        small.getPixels(px, 0, sw, 0, 0, sw, sh)
        val r = max(2, sw / 40)
        small.setPixels(Blur.darken(Blur.box(px, sw, sh, r, r), Reel.TITLE_DARKEN), 0, sw, 0, 0, sw, sh)
        canvas.drawBitmap(small, null, RectF(0f, 0f, w.toFloat(), h.toFloat()), Paint(Paint.FILTER_BITMAP_FLAG))
        small.recycle()
      } else {
        // The safe retry with an unreadable hero: a plain dark card, so the words still have somewhere to go.
        canvas.drawColor(Color.BLACK)
      }
      if (reel.safe) {
        val words = ReelEffects.titleLayer(ctx, title.text, title.sub, title.font, w, h)
        canvas.drawBitmap(words, 0f, 0f, null)
        words.recycle()
      }
      val tmp = File(dir, "${file.nameWithoutExtension}.tmp")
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
