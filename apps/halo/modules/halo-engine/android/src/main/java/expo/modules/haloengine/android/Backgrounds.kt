package expo.modules.haloengine.android

import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.ImageDecoder
import android.net.Uri
import android.provider.MediaStore
import expo.modules.haloengine.core.Themes
import expo.modules.kotlin.activityresult.AppContextActivityResultContract
import java.io.File
import java.nio.ByteBuffer

/** The system photo picker (no storage permission); the input is the theme id, the output the picked photo or null. */
class PickBackgroundContract : AppContextActivityResultContract<String, Uri?> {
  override fun createIntent(context: Context, input: String) = Intent(MediaStore.ACTION_PICK_IMAGES)
  override fun parseResult(input: String, resultCode: Int, intent: Intent?): Uri? = if (resultCode == android.app.Activity.RESULT_OK) intent?.data else null
}

/** Theme photos: filesDir/bg/<id>.jpg, a copy scaled to at most 1440 px on the long side; the picture of a designed face keeps the size of the screen. Deleting a theme must call delete(id). */
object Backgrounds {
  private const val MAX_PX = 1440
  private const val DESIGN_PX = 3200

  /** Throws for an id that is not `[a-z0-9-]{1,40}`, before any path is built. */
  fun file(ctx: Context, id: String): File {
    require(Themes.validId(id)) { "Invalid theme id" }
    return File(File(ctx.filesDir, "bg"), "$id.jpg")
  }

  fun exists(ctx: Context, id: String): Boolean = Themes.validId(id) && file(ctx, id).isFile

  /** Decodes straight to the target size (never a full-size bitmap), applies EXIF rotation, writes through a temp file. */
  fun save(ctx: Context, id: String, src: Uri) {
    file(ctx, id) // refuses a bad id before any work
    val made = prepare(ctx, ImageDecoder.createSource(ctx.contentResolver, src), designed = false)
    try {
      check(place(ctx, made, id)) { "Could not store the photo" }
    } finally {
      made.delete()
    }
  }

  /**
   * The slow half for a photo from a settings file or the picture of a designed face: decoded and re-encoded, so only a real image ever lands in bg/. The
   * file belongs to no theme until place() moves it there; the caller deletes it when it is not used.
   */
  fun prepare(ctx: Context, bytes: ByteArray, designed: Boolean): File = prepare(ctx, ImageDecoder.createSource(ByteBuffer.wrap(bytes)), designed)

  /** The quick half: makes a prepared file the photo of theme `id`. */
  fun place(ctx: Context, made: File, id: String): Boolean = file(ctx, id).let { it.parentFile!!.mkdirs(); made.renameTo(it) }

  private fun prepare(ctx: Context, source: ImageDecoder.Source, designed: Boolean): File {
    val tmp = File.createTempFile("bg-", ".jpg", ctx.cacheDir)
    try {
      val bmp = ImageDecoder.decodeBitmap(source) { decoder, info, _ ->
        val (w, h) = Themes.fit(info.size.width, info.size.height, if (designed) DESIGN_PX else MAX_PX)
        decoder.setTargetSize(w, h)
        decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
      }
      try {
        tmp.outputStream().use { check(bmp.compress(Bitmap.CompressFormat.JPEG, if (designed) 95 else 88, it)) { "JPEG encode failed" } }
      } finally {
        bmp.recycle()
      }
      return tmp
    } catch (e: Throwable) {
      tmp.delete()
      throw e
    }
  }

  fun delete(ctx: Context, id: String) {
    if (Themes.validId(id)) file(ctx, id).delete()
  }

  /** Sets `photo` on the stored theme; false when no theme has that id. */
  fun setPhoto(ctx: Context, id: String, on: Boolean): Boolean = SettingsStore.change(ctx) { s ->
    if (s.themes.none { it.id == id }) null else s.copy(themes = s.themes.map { if (it.id == id) it.copy(photo = on) else it })
  } != null
}
