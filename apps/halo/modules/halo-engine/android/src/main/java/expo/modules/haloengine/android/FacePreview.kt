package expo.modules.haloengine.android

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ImageDecoder
import android.graphics.Paint
import android.graphics.RectF
import android.net.Uri
import android.text.format.DateFormat
import expo.modules.haloengine.core.ColorSource
import expo.modules.haloengine.core.DrawList
import expo.modules.haloengine.core.FaceFile
import expo.modules.haloengine.core.FaceInput
import expo.modules.haloengine.core.FaceOptions
import expo.modules.haloengine.core.Faces
import expo.modules.haloengine.core.PatternSample
import expo.modules.haloengine.core.ReadyThemes
import expo.modules.haloengine.core.Patterns
import expo.modules.haloengine.core.SettingsColors
import expo.modules.haloengine.core.Theme
import expo.modules.haloengine.core.Themes
import java.io.File
import java.nio.ByteBuffer
import java.time.LocalDate
import java.util.Calendar
import java.util.Locale
import kotlin.math.ceil

/** Pictures for the pickers. A theme's face on its background as a PNG, drawn offscreen with the same Face + OpPainter that FaceView uses (FaceView itself needs a window). */
object FacePreview {
  private const val MAX = 2000
  private const val GLOW_SCALE = 12f

  fun render(ctx: Context, themeId: String, w: Int, h: Int): String {
    require(Themes.validId(themeId)) { "Invalid theme id" }
    val width = w.coerceIn(16, MAX)
    val height = h.coerceIn(16, MAX)
    val settings = SettingsStore.load(ctx)
    val faceIds = Faces.all.map { it().id }.toSet()
    // An unknown id draws the first theme (the always-on screen picks its theme with Themes.resolve).
    val base = settings.themes.firstOrNull { it.id == themeId } ?: settings.themes.first()
    val theme = Themes.usable(base, faceIds, Backgrounds.exists(ctx, base.id))
    return png(ctx, "preview", themeId, width, height) { draw(ctx, theme, it, width, height, if (theme.photo) photo(Backgrounds.file(ctx, theme.id), width, height) else null) }
  }

  /** A theme of the gallery, which is not in the settings. One picture per theme and width, so the small and the large one do not replace each other. */
  fun renderReady(ctx: Context, id: String, w: Int, h: Int): String {
    val theme = requireNotNull(ReadyThemes.all.firstOrNull { it.id == id }) { "Unknown theme" }
    val width = w.coerceIn(16, MAX)
    val height = h.coerceIn(16, MAX)
    return png(ctx, "ready-$width", id, width, height) { draw(ctx, theme, it, width, height, null) }
  }

  /** A face another app sent, before it is stored; throws when its picture is none Android can read. */
  fun renderNew(ctx: Context, face: FaceFile.Face, w: Int, h: Int): Bitmap {
    val picture = ImageDecoder.decodeBitmap(ImageDecoder.createSource(ByteBuffer.wrap(face.picture))) { decoder, info, _ ->
      val (pw, ph) = Themes.fit(info.size.width, info.size.height, maxOf(w, h))
      decoder.setTargetSize(pw, ph)
      decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
    }
    return Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888).also { draw(ctx, FaceFile.theme("new", face), Canvas(it), w, h, picture) }
  }

  /** Draws one picture into cacheDir/<folder>; one file per id. */
  private fun png(ctx: Context, folder: String, id: String, width: Int, height: Int, paint: (Canvas) -> Unit): String {
    val bmp = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
    try {
      paint(Canvas(bmp))
      val dir = File(ctx.cacheDir, folder).apply { mkdirs() }
      dir.listFiles { f -> Themes.isPreviewOf(id, f.name) }?.forEach { it.delete() } // a new name each time keeps image caches fresh
      val out = File(dir, "$id-${System.currentTimeMillis()}.png")
      out.outputStream().use { check(bmp.compress(Bitmap.CompressFormat.PNG, 100, it)) { "PNG encode failed" } }
      return Uri.fromFile(out).toString()
    } finally {
      bmp.recycle()
    }
  }

  private val HEX = Regex("^#[0-9a-fA-F]{6}$")

  /** One face on black with the given options and colours, for the face grid; an unknown face draws big-digits. */
  fun renderThumb(ctx: Context, faceId: String, options: Map<String, Any?>, colours: List<String>, w: Int, h: Int): String {
    require(Themes.validId(faceId)) { "Invalid face id" }
    val width = w.coerceIn(16, MAX)
    val height = h.coerceIn(16, MAX)
    val face = Faces.create(faceId)
    val theme = Theme(
      id = "thumb", name = "thumb", face = face.id, faceOptions = faceOptions(options),
      colours = SettingsColors(ColorSource.PALETTE, palette(colours)),
    )
    return png(ctx, "thumbs", face.id, width, height) { draw(ctx, theme, it, width, height, null) }
  }

  private fun palette(colours: List<String>) = colours.filter { HEX.matches(it) }.take(4).ifEmpty { listOf("#FFFFFF") }

  /** One light style as the edges draw it, on black; an unknown style draws the one the edges fall back to. */
  fun renderStyle(ctx: Context, patternId: String, colours: List<String>, w: Int, h: Int): String {
    require(Themes.validId(patternId)) { "Invalid style id" }
    val width = w.coerceIn(16, MAX)
    val height = h.coerceIn(16, MAX)
    val id = Patterns.create(patternId).id
    val list = DrawList()
    PatternSample.draw(id, palette(colours).map { Color.parseColor(it) }.toIntArray(), list)
    return png(ctx, "styles", id, width, height) { canvas ->
      canvas.drawColor(Color.BLACK)
      lights(ctx, canvas, list, width, height, PatternSample.HEIGHT)
    }
  }

  /** A PatternSample frame, `sampleHeight` high, over the whole picture. */
  private fun lights(ctx: Context, canvas: Canvas, list: DrawList, width: Int, height: Int, sampleHeight: Float) {
    val painter = OpPainter(ctx)
    val sx = width / PatternSample.WIDTH
    val sy = height / sampleHeight
    // The edges blur their glow on the GPU, which a picture has not got: drawn small and stretched, it blurs as well.
    val glow = Bitmap.createBitmap(ceil(width / GLOW_SCALE).toInt(), ceil(height / GLOW_SCALE).toInt(), Bitmap.Config.ARGB_8888)
    val small = Canvas(glow).apply { scale(sx / GLOW_SCALE, sy / GLOW_SCALE) }
    for (i in 0 until list.opCount) if (list.glow[i] >= 0.5f) painter.draw(small, null, list, i, 1f)
    canvas.drawBitmap(glow, null, RectF(0f, 0f, glow.width * GLOW_SCALE, glow.height * GLOW_SCALE), Paint(Paint.FILTER_BITMAP_FLAG))
    glow.recycle()
    canvas.save()
    canvas.scale(sx, sy)
    for (i in 0 until list.opCount) painter.draw(canvas, null, list, i, 1f)
    canvas.restore()
  }

  private fun faceOptions(m: Map<String, Any?>): FaceOptions {
    val d = FaceOptions()
    fun flag(k: String, default: Boolean) = m[k] as? Boolean ?: default
    return FaceOptions(
      size = (m["size"] as? String)?.takeIf { it in setOf("s", "m", "l") } ?: d.size,
      position = (m["position"] as? String)?.takeIf { it in setOf("top", "centre", "bottom") } ?: d.position,
      h24 = flag("h24", d.h24), date = flag("date", d.date), battery = flag("battery", d.battery), alarm = flag("alarm", d.alarm), seconds = flag("seconds", d.seconds),
    )
  }

  /** `picture` is recycled here. */
  private fun draw(ctx: Context, theme: Theme, canvas: Canvas, w: Int, h: Int, picture: Bitmap?) {
    canvas.drawColor(Color.BLACK)
    // The same share of the picture that the real screen gives to the drift, so a preview is cut where the screen cuts.
    val drift = 12 * ctx.resources.displayMetrics.run { density * w / minOf(widthPixels, heightPixels) }
    val face = Faces.of(theme, drift)
    picture?.let { p ->
      if (face.fullBleed) {
        canvas.drawBitmap(p, null, theme.design!!.frame(w, h, drift), Paint(Paint.FILTER_BITMAP_FLAG))
        return@let p.recycle()
      }
      val k = maxOf(w / p.width.toFloat(), h / p.height.toFloat()) // centre crop
      val dx = (w - p.width * k) / 2f
      val dy = (h - p.height * k) / 2f
      canvas.save()
      canvas.translate(dx, dy)
      canvas.scale(k, k)
      canvas.drawBitmap(p, 0f, 0f, null)
      canvas.restore()
      p.recycle()
    }
    if (picture != null) canvas.drawColor(Color.argb((theme.dim.coerceIn(0.0, 1.0) * 255).toInt(), 0, 0, 0))
    val colours = colours(ctx, theme)
    if (theme.edge.on) {
      // Drawn thicker than on the screen, where they are 1% of the width: in a small picture that would be under a pixel.
      val high = PatternSample.WIDTH * h / w
      lights(ctx, canvas, DrawList().also { PatternSample.draw(theme.edge.pattern, colours, it, high, thicknessPx = 6f, music = false) }, w, h, high)
    }
    val now = Calendar.getInstance()
    val pad = if (face.fullBleed) 0f else minOf(w, h) * 0.06f
    val date = DateFormat.format(DateFormat.getBestDateTimePattern(Locale.getDefault(), "EEEdMMM"), now).toString()
    val input = FaceInput(
      now.get(Calendar.HOUR_OF_DAY), now.get(Calendar.MINUTE), now.get(Calendar.SECOND), date, 87, false,
      if (theme.faceOptions.alarm) "07:30" else null, colours, pad, pad, w - pad, h - pad, theme.faceOptions, LocalDate.now().toEpochDay(),
    )
    val list = DrawList()
    face.draw(input, list)
    val painter = OpPainter(ctx)
    for (i in 0 until list.opCount) painter.draw(canvas, null, list, i, 1f)
  }

  private fun colours(ctx: Context, theme: Theme): IntArray {
    val palette = theme.colours.palette.mapNotNull { runCatching { Color.parseColor(it) or (0xFF shl 24) }.getOrNull() }.toIntArray()
    val live = when (theme.colours.source) {
      ColorSource.WALLPAPER -> Colours.wallpaper(ctx)
      else -> null // album art needs a playing track; the palette stands in
    }
    return live ?: palette.takeIf { it.isNotEmpty() } ?: intArrayOf(Color.WHITE)
  }

  /** Subsampled decode close to the target size, so no full-size bitmap is held. */
  private fun photo(f: File, w: Int, h: Int): Bitmap? {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(f.path, bounds)
    if (bounds.outWidth <= 0) return null
    var sample = 1
    while (bounds.outWidth / (sample * 2) >= w && bounds.outHeight / (sample * 2) >= h) sample *= 2
    return BitmapFactory.decodeFile(f.path, BitmapFactory.Options().apply { inSampleSize = sample })
  }
}
