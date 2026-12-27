package expo.modules.designmedia.android

import android.content.Context
import androidx.media3.common.C
import androidx.media3.common.Effect
import androidx.media3.common.MediaItem
import androidx.media3.common.audio.AudioProcessor
import androidx.media3.common.audio.BaseAudioProcessor
import androidx.media3.effect.FrameDropEffect
import androidx.media3.effect.Presentation
import androidx.media3.transformer.Composition
import androidx.media3.transformer.EditedMediaItem
import androidx.media3.transformer.EditedMediaItemSequence
import androidx.media3.transformer.Effects
import expo.modules.designmedia.core.ComposePlan
import expo.modules.designmedia.core.ItemSpec
import expo.modules.designmedia.core.Reel
import expo.modules.designmedia.core.TitleCards
import expo.modules.designmedia.core.MusicSpec
import expo.modules.designmedia.core.composeItems
import expo.modules.designmedia.core.forceAudio
import expo.modules.designmedia.core.musicItems
import expo.modules.designmedia.core.pieceStarts
import java.nio.ByteBuffer

// The one place a "Make a video" Composition is made: the preview plays it and the export writes it.
object ComposeBuilder {
  // A reel (plan.reel) gets its moves, transitions, look and title on each photo (ReelEffects) and its music fades;
  // ctx is needed to read the next photo and the title's font for the overlays.
  // onCardReady: the preview's call back once a title card it asked for is in the cache (on a worker thread), so it can
  // build the composition again and pick the card up.
  fun composition(planIn: ComposePlan, preview: Boolean = false, ctx: Context? = null, onCardReady: (() -> Unit)? = null): Composition {
    var plan = planIn
    var reel = plan.reel
    // The title card is baked once into a picture (blurred, darkened; with the words when safe) and the first shot reads it.
    // The preview runs on the UI thread, so it never bakes here (W25 review 2): a cached card, or one baked in the background
    // while the first shot keeps the colour-matrix darken.
    val r0 = reel
    if (r0 != null && ctx != null && r0.title != null) {
      val cached = TitleCard.cached(ctx, plan, r0)
      val card = when (TitleCards.use(preview, cached != null)) {
        TitleCards.Use.CACHED -> cached
        TitleCards.Use.BAKE_NOW -> TitleCard.bake(ctx, plan, r0)
        TitleCards.Use.BAKE_LATER -> { TitleCard.bakeLater(ctx, plan, r0) { onCardReady?.invoke() }; null }
      }
      card?.let { Reel.withTitleCard(plan, r0, it).let { (p, r) -> plan = p; reel = r } }
    }
    val bitmaps = ReelBitmaps()
    val items = composeItems(plan).mapIndexed { i, spec ->
      val r = reel
      if (r != null && ctx != null && spec.still) return@mapIndexed still(spec, stillMedia(spec), plan.fps, ReelEffects.forShot(ctx, plan, r, i, bitmaps))
      val picture = pictureFor(spec.still, spec.capFrames, plan, preview)
      if (spec.still) still(spec, stillMedia(spec), plan.fps, picture)
      else item(spec, media(spec.uri, spec.startUs, spec.endUs), Effects(clipGain(spec), picture))
    }
    val video = EditedMediaItemSequence.Builder(items).experimentalSetForceAudioTrack(forceAudio(plan)).build()
    val music = musicItems(plan)
    if (music.isEmpty()) return Composition.Builder(listOf(video)).build()
    val r = reel
    val p = plan
    val fade = { atUs: Long -> if (r == null) emptyList() else listOf<AudioProcessor>(ReelFade { t -> Reel.musicGain(p, r, atUs / 1e6 + t) }) }
    return Composition.Builder(listOf(video, musicSequence(music, fade) { media(it.uri, it.startUs, it.endUs) })).build()
  }

  private fun media(uri: String, startUs: Long, endUs: Long) =
    MediaItem.Builder().setUri(uri).setClippingConfiguration(clipping(startUs, endUs)).build()

  fun clipping(startUs: Long, endUs: Long): MediaItem.ClippingConfiguration =
    MediaItem.ClippingConfiguration.Builder().setStartPositionUs(startUs).setEndPositionUs(endUs).build()

  // shortcut: Loud stops at full scale (a hard clip, no limiter), so a loud song can sound harsh at 1.5; add a limiter if the phone check hears it.
  fun gain(volume: Float): List<AudioProcessor> = if (volume == 1f) emptyList() else listOf(ClampedGain(volume))

  // A clip with no sound gets its silence from the sequence; there is nothing to make louder or quieter.
  fun clipGain(spec: ItemSpec): List<AudioProcessor> = if (spec.keepAudio) gain(spec.volume) else emptyList()

  // The music row: sound only, a gap for the silence before each piece. It is never longer than the video (the planner cuts it).
  // fade is asked once per piece, with where the piece starts in the music (pieceStarts): a processor counts from its own piece.
  fun musicSequence(specs: List<MusicSpec>, fade: (Long) -> List<AudioProcessor> = { emptyList() }, media: (MusicSpec) -> MediaItem): EditedMediaItemSequence {
    val b = EditedMediaItemSequence.Builder(setOf(C.TRACK_TYPE_AUDIO))
    for ((s, atUs) in specs.zip(pieceStarts(specs))) {
      if (s.gapBeforeUs > 0) b.addGap(s.gapBeforeUs)
      b.addItem(EditedMediaItem.Builder(media(s)).setRemoveVideo(true).setDurationUs(s.endUs).setEffects(Effects(gain(s.volume) + fade(atUs), emptyList())).build())
    }
    return b.build()
  }

  // CompositionPlayer refuses an item with no length. The clip's end is enough: it is never past the file
  // (the planner floors it to a tenth), and the clipping stops there anyway.
  fun item(spec: ItemSpec, media: MediaItem, effects: Effects): EditedMediaItem =
    EditedMediaItem.Builder(media).setDurationUs(spec.endUs).setEffects(effects).build()

  // Media3 reads a photo as a picture only with an image duration on the MediaItem and a frame rate on the edited item.
  private fun stillMedia(spec: ItemSpec) = MediaItem.Builder().setUri(spec.uri).setImageDurationMs(spec.endUs / 1000).build()

  fun still(spec: ItemSpec, media: MediaItem, fps: Int, picture: List<Effect>): EditedMediaItem =
    EditedMediaItem.Builder(media).setDurationUs(spec.endUs).setFrameRate(fps).setEffects(Effects(emptyList(), picture)).build()

  // On the phone (Media3 1.11.1) CompositionPlayer froze the picture after the first clip with the frame-rate cap on each item;
  // the preview plays at the clips' own rates, the export still caps it.
  fun effects(plan: ComposePlan, preview: Boolean): Effects =
    if (preview) Effects(emptyList(), listOf(fitTo(plan.width, plan.height))) else scaleTo(plan.width, plan.height, plan.fps)

  // A photo gets only the fit: its frame rate is already set on the item, and the frame-drop shader failed on photos
  // on the phone (GL error 0x506, 2026-11-25), so the export failed on any reel. The same shader failed on three ordinary
  // video clips the same day, so a video gets it only when it is faster than the plan's rate (capFrames).
  fun pictureFor(still: Boolean, capFrames: Boolean, plan: ComposePlan, preview: Boolean): List<Effect> =
    if (still || !capFrames) listOf(fitTo(plan.width, plan.height)) else effects(plan, preview).videoEffects

  fun scaleTo(width: Int, height: Int, fps: Int) = Effects(
    emptyList(),
    listOf(
      fitTo(width, height),
      FrameDropEffect.createDefaultFrameDropEffect(fps.toFloat()),
    ),
  )

  private fun fitTo(width: Int, height: Int) = Presentation.createForWidthAndHeight(width, height, Presentation.LAYOUT_SCALE_TO_FIT)
}

// Media3 1.11.1's GainProcessor casts 16-bit samples back with no clamp, so a gain above 1 wraps a loud sample
// to the opposite sign (a crackle). This one stops at full scale. It takes the same formats GainProcessor takes.
class ClampedGain(private val volume: Float) : BaseAudioProcessor() {
  override fun onConfigure(inputAudioFormat: AudioProcessor.AudioFormat): AudioProcessor.AudioFormat {
    if (inputAudioFormat.encoding != C.ENCODING_PCM_16BIT && inputAudioFormat.encoding != C.ENCODING_PCM_FLOAT) {
      throw AudioProcessor.UnhandledAudioFormatException(inputAudioFormat)
    }
    return inputAudioFormat
  }

  override fun queueInput(inputBuffer: ByteBuffer) {
    val out = replaceOutputBuffer(inputBuffer.remaining())
    if (inputAudioFormat.encoding == C.ENCODING_PCM_16BIT) {
      while (inputBuffer.remaining() >= 2) out.putShort(Math.round(inputBuffer.short * volume).coerceIn(-32_768, 32_767).toShort())
    } else {
      while (inputBuffer.remaining() >= 4) out.putFloat((inputBuffer.float * volume).coerceIn(-1f, 1f))
    }
    out.flip()
  }
}
