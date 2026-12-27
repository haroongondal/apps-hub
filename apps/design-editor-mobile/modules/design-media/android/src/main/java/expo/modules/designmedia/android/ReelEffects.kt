package expo.modules.designmedia.android

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.ColorMatrix
import android.graphics.ColorMatrixColorFilter
import android.graphics.ImageDecoder
import android.graphics.Paint
import android.graphics.Rect
import android.graphics.RectF
import android.graphics.Typeface
import android.net.Uri
import android.text.TextPaint
import android.util.Log
import androidx.media3.common.C
import androidx.media3.common.Effect
import androidx.media3.common.OverlaySettings
import androidx.media3.common.audio.AudioProcessor
import androidx.media3.common.audio.BaseAudioProcessor
import androidx.media3.effect.BitmapOverlay
import androidx.media3.effect.GlMatrixTransformation
import androidx.media3.effect.OverlayEffect
import androidx.media3.effect.Presentation
import androidx.media3.effect.RgbMatrix
import androidx.media3.effect.StaticOverlaySettings
import androidx.media3.effect.TextureOverlay
import expo.modules.designmedia.core.Blur
import expo.modules.designmedia.core.ComposePlan
import expo.modules.designmedia.core.OneSlot
import expo.modules.designmedia.core.Reel
import expo.modules.designmedia.core.ReelBlock
import expo.modules.designmedia.core.ReelRect
import java.nio.ByteBuffer
import kotlin.math.max
import kotlin.math.roundToInt

// The picture effects of one reel shot, the same for the preview and the export (core/Reel.kt holds the maths):
// the pan and zoom as a crop matrix, a stretch to the output size (the crop already has its shape), the look with the
// ending as one colour matrix, then the next photo coming in and the title as bitmap overlays.
object ReelEffects {
  private const val TAG = "ReelEffects"

  // Nothing to show: the overlay's bitmap outside its window, so no output-size bitmap is held for it.
  private val EMPTY: Bitmap by lazy { Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888) }

  fun forShot(ctx: Context, plan: ComposePlan, reel: ReelBlock, i: Int, bitmaps: ReelBitmaps = ReelBitmaps()): List<Effect> {
    val starts = Reel.starts(plan)
    val startUs = Reel.micros(starts[i])
    val durUs = Reel.micros(plan.clips[i].outS - plan.clips[i].inS)
    val frameOf = { presentationUs: Long -> Reel.frame(plan, reel, i, Reel.localUs(presentationUs, startUs, durUs) / 1e6) }
    val darken = Reel.darken(reel, i)
    val localS = { presentationUs: Long -> Reel.localUs(presentationUs, startUs, durUs) / 1e6 }
    val kinds = Reel.overlays(reel, i)
    val effects = ArrayList<Effect>()
    effects += object : GlMatrixTransformation {
      override fun getGlMatrixArray(presentationTimeUs: Long): FloatArray {
        val f = frameOf(presentationTimeUs)
        return Reel.cropMatrix(f.base.rect.zoomed(f.base.scale))
      }
    }
    effects += Presentation.createForWidthAndHeight(plan.width, plan.height, Presentation.LAYOUT_STRETCH_TO_FIT)
    effects += RgbMatrix { presentationTimeUs, _ -> Reel.colourMatrix(reel.look, darken, frameOf(presentationTimeUs).tint) }
    val overlays = ArrayList<TextureOverlay>()
    if ("next" in kinds) {
      // Decoded only from just before the transition, and dropped when another shot's transition needs the slot.
      val next = { t: Long ->
        if (!Reel.nextNeeded(plan, reel, i, localS(t))) EMPTY
        else bitmaps.next(i, blurred = (frameOf(t).over?.blur ?: 0.0) > 0) {
          photoLayer(ctx, Uri.parse(plan.clips[i + 1].uri), reel.shots[i + 1].from, plan.width, plan.height, reel.look)
        }
      }
      overlays += FrameOverlay(next) { t ->
        val l = frameOf(t).over
        if (l == null) StaticOverlaySettings.Builder().setAlphaScale(0f).build()
        else Reel.overlayPlace(l).let { p -> StaticOverlaySettings.Builder().setAlphaScale(p.alpha).setScale(p.scale, p.scale).setBackgroundFrameAnchor(p.frameX, 0f).setOverlayFrameAnchor(p.layerX, 0f).build() }
      }
    }
    val title = reel.title
    if (title != null && "title" in kinds) {
      val words = { _: Long -> bitmaps.words { titleLayer(ctx, title.text, title.sub, title.font, plan.width, plan.height) } }
      overlays += FrameOverlay(words) { t ->
        val s = frameOf(t).title
        // The words rise 4% of the height into place as they fade in (device y is up, so lower is negative).
        StaticOverlaySettings.Builder().setAlphaScale((s?.alpha ?: 0.0).toFloat()).setBackgroundFrameAnchor(0f, (-0.08 * (s?.rise ?: 0.0)).toFloat()).build()
      }
    }
    if (overlays.isNotEmpty()) effects += OverlayEffect(overlays)
    return effects
  }

  private class FrameOverlay(private val bitmap: (Long) -> Bitmap, private val place: (Long) -> OverlaySettings) : BitmapOverlay() {
    override fun getBitmap(presentationTimeUs: Long): Bitmap = bitmap(presentationTimeUs)
    override fun getOverlaySettings(presentationTimeUs: Long): OverlaySettings = place(presentationTimeUs)
  }

  // The next photo's first frame: its crop, at the output size, with the look already on it.
  fun photoLayer(ctx: Context, uri: Uri, crop: ReelRect, w: Int, h: Int, look: String): Bitmap {
    val out = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
    val src = runCatching {
      ImageDecoder.decodeBitmap(ImageDecoder.createSource(ctx.contentResolver, uri)) { d, info, _ ->
        // Big enough that the crop covers the output, no bigger.
        val need = max(w / crop.w / info.size.width, h / crop.h / info.size.height).coerceAtMost(1.0)
        d.setTargetSize(max(1, (info.size.width * need).roundToInt()), max(1, (info.size.height * need).roundToInt()))
        d.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
      }
    }.onFailure { Log.w(TAG, "next photo unreadable: ${it.javaClass.simpleName}") }.getOrNull() ?: return out
    val r = Rect((crop.x * src.width).roundToInt(), (crop.y * src.height).roundToInt(), ((crop.x + crop.w) * src.width).roundToInt(), ((crop.y + crop.h) * src.height).roundToInt())
    Canvas(out).drawBitmap(src, r, RectF(0f, 0f, w.toFloat(), h.toFloat()), Paint(Paint.FILTER_BITMAP_FLAG).apply { colorFilter = ColorMatrixColorFilter(lookMatrix(look)) })
    src.recycle()
    return out
  }

  // Android's ColorMatrix is 4x5, row-major, with offsets in 0..255.
  fun lookMatrix(look: String): ColorMatrix {
    val m = Reel.LOOKS[look] ?: Reel.LOOKS.getValue("natural")
    val a = FloatArray(20)
    for (r in 0 until 3) { for (c in 0 until 3) a[r * 5 + c] = m[r * 4 + c].toFloat(); a[r * 5 + 4] = (m[r * 4 + 3] * 255).toFloat() }
    a[18] = 1f
    return ColorMatrix(a)
  }

  // The title and the line under it, centred a little above the middle, on a clear bitmap the size of the frame.
  fun titleLayer(ctx: Context, text: String, sub: String, font: String, w: Int, h: Int): Bitmap {
    val out = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(out)
    val face = typeface(ctx, font)
    val big = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
      typeface = face; color = android.graphics.Color.WHITE; textAlign = Paint.Align.CENTER
      textSize = w * 0.085f; setShadowLayer(w * 0.012f, 0f, w * 0.004f, 0x99000000.toInt())
    }
    // Shrink a long title until it fits with a margin.
    while (big.measureText(text) > w * 0.86f && big.textSize > w * 0.04f) big.textSize *= 0.92f
    val y = h * 0.47f
    canvas.drawText(text, w / 2f, y, big)
    if (sub.isNotEmpty()) {
      val small = TextPaint(big).apply { textSize = big.textSize * 0.45f; typeface = typeface(ctx, "atkinson"); alpha = 230 }
      while (small.measureText(sub) > w * 0.86f && small.textSize > w * 0.025f) small.textSize *= 0.92f
      canvas.drawText(sub, w / 2f, y + big.textSize * 0.9f, small)
    }
    return out
  }

  private val faces = HashMap<String, Typeface>()

  // Atkinson Hyperlegible Next (OFL, copied from packages/ui/fonts into this module's assets); Playfair is not bundled,
  // so Cinematic uses the system serif.
  fun typeface(ctx: Context, font: String): Typeface = synchronized(faces) {
    faces.getOrPut(font) {
      when (font) {
        "atkinson" -> runCatching { Typeface.createFromAsset(ctx.assets, "fonts/AtkinsonHyperlegibleNext_600SemiBold.ttf") }.getOrDefault(Typeface.DEFAULT_BOLD)
        "atkinson-bold" -> runCatching { Typeface.createFromAsset(ctx.assets, "fonts/AtkinsonHyperlegibleNext_800ExtraBold.ttf") }.getOrDefault(Typeface.DEFAULT_BOLD)
        else -> Typeface.create(Typeface.SERIF, Typeface.BOLD)
      }
    }
  }
}

// The output-size bitmaps one reel composition lays over its photos: at most one next photo (the transition playing now)
// and the title's words, which are let go once a later shot's transition starts. Without this every shot kept its own
// 8 MB bitmap for the whole composition.
class ReelBitmaps {
  private class Next(val sharp: Bitmap) { var blurred: Bitmap? = null }
  private val nextSlot = OneSlot<Int, Next>()
  private val wordsSlot = OneSlot<Int, Bitmap>()

  // The next photo, or its copy blurred sideways for a whip's middle frames (made once, from the sharp one).
  fun next(shot: Int, blurred: Boolean = false, make: () -> Bitmap): Bitmap {
    if (shot > 0) wordsSlot.clear()
    val n = nextSlot.get(shot) { Next(make()) }
    if (!blurred) return n.sharp
    return synchronized(n) {
      n.blurred ?: run {
        val w = n.sharp.width
        val h = n.sharp.height
        val px = IntArray(w * h).also { n.sharp.getPixels(it, 0, w, 0, 0, w, h) }
        Bitmap.createBitmap(Blur.box(px, w, h, kotlin.math.max(2, w / 25), 0, passes = 2), w, h, Bitmap.Config.ARGB_8888).also { n.blurred = it }
      }
    }
  }

  fun words(make: () -> Bitmap): Bitmap = wordsSlot.get(0, make)
}

// The music's fade in and fade out (Reel.musicGain), counted in frames from the start of its piece of the music. A seek in the
// preview starts the count again, so the fade there can be off until the next play from the start (the export never seeks).
class ReelFade(private val gainAt: (Double) -> Double) : BaseAudioProcessor() {
  private var frames = 0L

  override fun onConfigure(inputAudioFormat: AudioProcessor.AudioFormat): AudioProcessor.AudioFormat {
    if (inputAudioFormat.encoding != C.ENCODING_PCM_16BIT && inputAudioFormat.encoding != C.ENCODING_PCM_FLOAT) {
      throw AudioProcessor.UnhandledAudioFormatException(inputAudioFormat)
    }
    return inputAudioFormat
  }

  override fun onFlush() { frames = 0L }
  override fun onReset() { frames = 0L }

  override fun queueInput(inputBuffer: ByteBuffer) {
    val fmt = inputAudioFormat
    val bytes = if (fmt.encoding == C.ENCODING_PCM_16BIT) 2 else 4
    val out = replaceOutputBuffer(inputBuffer.remaining())
    while (inputBuffer.remaining() >= bytes * fmt.channelCount) {
      val g = gainAt(frames.toDouble() / fmt.sampleRate)
      repeat(fmt.channelCount) {
        if (bytes == 2) out.putShort((inputBuffer.short * g).roundToInt().coerceIn(-32_768, 32_767).toShort())
        else out.putFloat((inputBuffer.float * g).toFloat().coerceIn(-1f, 1f))
      }
      frames++
    }
    out.flip()
  }
}
