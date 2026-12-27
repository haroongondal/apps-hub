package expo.modules.designmedia.android

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.ImageDecoder
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Rect
import android.net.Uri
import android.provider.MediaStore
import expo.modules.designmedia.core.Blur
import expo.modules.designmedia.core.CopyRequest
import expo.modules.designmedia.core.FaceBox
import expo.modules.designmedia.core.TitleCards
import expo.modules.designmedia.core.contained
import expo.modules.designmedia.core.copiesToDelete
import expo.modules.designmedia.core.copyName
import expo.modules.designmedia.core.galleryImageId
import java.io.File
import kotlin.math.max
import kotlin.math.roundToInt

// Copies of gallery photos for a reel, in the app's own cache: turned, without black bars, or whole over a blurred copy
// (core/ReelCopy.kt). The photo itself is only read. The same request gives the same file, made again when it is gone.
object ReelCopies {
  private const val LONG_SIDE = 2400 // more than any reel frame needs

  fun make(ctx: Context, uri: String, ask: CopyRequest): Map<String, Any> {
    galleryImageId(uri, MediaStore.Images.Media.EXTERNAL_CONTENT_URI.toString()) ?: throw NotAGalleryPhoto()
    val dir = File(ctx.cacheDir, "reel-copies").apply { mkdirs() }
    val modified = ctx.contentResolver.query(Uri.parse(uri), arrayOf(MediaStore.MediaColumns.DATE_MODIFIED), null, null, null)
      ?.use { c -> if (c.moveToFirst()) c.getLong(0) else null } ?: throw NotAGalleryPhoto()
    val file = File(dir, copyName(uri, modified, ask))
    if (file.isFile) file.setLastModified(System.currentTimeMillis()) else {
      val picture = read(ctx, uri, ask)
      val out = ask.fit?.let { (w, h) -> whole(picture, w, h).also { picture.recycle() } } ?: picture
      val saved = try { TitleCards.publish(file, { tmp -> tmp.outputStream().use { out.compress(Bitmap.CompressFormat.JPEG, 92, it) } }) } finally { out.recycle() }
      check(saved) { "copy not written" }
      val held = dir.listFiles()?.filter { it.name.endsWith(".jpg") }.orEmpty()
      copiesToDelete(held.map { it.name to it.lastModified() }, System.currentTimeMillis()).forEach { File(dir, it).delete() }
    }
    val size = android.graphics.BitmapFactory.Options().apply { inJustDecodeBounds = true }
    android.graphics.BitmapFactory.decodeFile(file.path, size)
    return mapOf("uri" to Uri.fromFile(file).toString(), "width" to size.outWidth, "height" to size.outHeight)
  }

  private fun read(ctx: Context, uri: String, ask: CopyRequest): Bitmap {
    val src = ImageDecoder.decodeBitmap(ImageDecoder.createSource(ctx.contentResolver, Uri.parse(uri))) { d, info, _ ->
      val k = (LONG_SIDE.toDouble() / max(info.size.width, info.size.height)).coerceAtMost(1.0)
      d.setTargetSize(max(1, (info.size.width * k).roundToInt()), max(1, (info.size.height * k).roundToInt()))
      d.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
    }
    val a = ask.area ?: FaceBox(0.0, 0.0, 1.0, 1.0)
    val x = (a.x * src.width).roundToInt().coerceIn(0, src.width - 1)
    val y = (a.y * src.height).roundToInt().coerceIn(0, src.height - 1)
    val w = (a.w * src.width).roundToInt().coerceIn(1, src.width - x)
    val h = (a.h * src.height).roundToInt().coerceIn(1, src.height - y)
    val out = Bitmap.createBitmap(src, x, y, w, h, Matrix().apply { postRotate(ask.turn.toFloat()) }, true)
    if (out !== src) src.recycle()
    return out
  }

  // The picture whole in the middle; behind it the same picture filling the frame, blurred and a little darker.
  private fun whole(picture: Bitmap, w: Int, h: Int): Bitmap {
    val paint = Paint(Paint.FILTER_BITMAP_FLAG)
    val sw = max(8, w / 8)
    val sh = max(8, h / 8)
    val small = Bitmap.createBitmap(sw, sh, Bitmap.Config.ARGB_8888)
    val k = max(sw.toDouble() / picture.width, sh.toDouble() / picture.height)
    val cw = (sw / k).roundToInt().coerceIn(1, picture.width)
    val ch = (sh / k).roundToInt().coerceIn(1, picture.height)
    val cx = (picture.width - cw) / 2
    val cy = (picture.height - ch) / 2
    Canvas(small).drawBitmap(picture, Rect(cx, cy, cx + cw, cy + ch), Rect(0, 0, sw, sh), paint)
    val px = IntArray(sw * sh).also { small.getPixels(it, 0, sw, 0, 0, sw, sh) }
    small.setPixels(Blur.darken(Blur.box(px, sw, sh, max(2, sw / 20), max(2, sw / 20)), 0.7), 0, sw, 0, 0, sw, sh)
    val out = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(out)
    canvas.drawBitmap(small, null, Rect(0, 0, w, h), paint)
    small.recycle()
    val (l, t, r, b) = contained(picture.width, picture.height, w, h)
    canvas.drawBitmap(picture, null, Rect(l, t, r, b), paint)
    return out
  }
}
