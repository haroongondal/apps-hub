package expo.modules.designmedia.core

import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.audio.AudioProcessor
import androidx.media3.effect.FrameDropEffect
import androidx.media3.transformer.Effects
import expo.modules.designmedia.android.ComposeBuilder
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class ComposeTest {
  private val plan = decodeSamples().getValue("compose") as ComposePlan

  @Test
  fun decodesTheMediaCoreExampleAndRoundTrips() {
    assertEquals(
      ComposePlan(
        listOf(
          ComposeClip("content://media/a", "a.mp4", 0.0, 10.0, true, 1.5, fps = 30.0),
          ComposeClip("content://media/b", "b.mp4", 0.0, 4.0, false, 1.0, fps = 30.0),
        ),
        1920, 1080, 30, 6_220_800, 11_222_400L, "mp4",
        listOf(ComposeMusic("content://media/s", "s.m4a", 0.0, 11.0, 3.0, 0.5)),
      ),
      plan,
    )
    assertEquals(plan, decodePlan(encodePlan(plan)))
  }

  @Test
  fun oneItemPerClipWithItsTimesInMicroseconds() {
    assertEquals(
      listOf(ItemSpec("content://media/a", 0, 10_000_000, true, 1.5f), ItemSpec("content://media/b", 0, 4_000_000, false, 1f)),
      composeItems(plan),
    )
  }

  @Test
  fun aReelIsPhotosShownForTheirSecondsWithTheSongUnder() {
    val reel = decodeSamples().getValue("composeReel") as ComposePlan
    assertEquals(
      listOf(
        ComposeClip("content://media/external/images/media/7", "Photo 1", 0.0, 3.0, false, 1.0, still = true),
        ComposeClip("content://media/external/images/media/9", "Photo 2", 0.0, 3.0, false, 1.0, still = true),
      ),
      reel.clips,
    )
    assertEquals(reel, decodePlan(encodePlan(reel)))
    assertFalse(encodePlan(plan).toString().contains("still"))
    assertEquals(
      listOf(ItemSpec("content://media/external/images/media/7", 0, 3_000_000, false, 1f, true), ItemSpec("content://media/external/images/media/9", 0, 3_000_000, false, 1f, true)),
      composeItems(reel),
    )
    assertEquals(6_000L, durationMs(reel))
    assertTrue(forceAudio(reel))
    val still = ComposeBuilder.still(composeItems(reel)[0], MediaItem.Builder().build(), reel.fps, emptyList())
    assertEquals(3_000_000L, still.presentationDurationUs)
    assertEquals(30, still.frameRate)
  }

  @Test
  fun eachItemKnowsItsLengthSoThePreviewPlayerAcceptsIt() {
    val spec = ItemSpec("content://media/a", 2_000_000, 10_000_000, true)
    val media = MediaItem.Builder().setClippingConfiguration(ComposeBuilder.clipping(spec.startUs, spec.endUs)).build()
    assertEquals(8_000_000L, ComposeBuilder.item(spec, media, Effects.EMPTY).presentationDurationUs)
  }

  @Test
  fun thePreviewSkipsTheFrameRateCapThatFreezesThePlayerAfterTheFirstClip() {
    assertEquals(1, ComposeBuilder.effects(plan, preview = false).videoEffects.count { it is FrameDropEffect })
    assertEquals(0, ComposeBuilder.effects(plan, preview = true).videoEffects.count { it is FrameDropEffect })
    assertEquals(1, ComposeBuilder.effects(plan, preview = true).videoEffects.size)
  }

  // Found on the phone 2026-11-25: exporting a reel failed with GL error 0x506 in the frame-drop shader (ERROR_CODE_VIDEO_FRAME_PROCESSING_FAILED, both attempts).
  // A photo already has its frame rate from setFrameRate, so only video items get the cap.
  @Test
  fun photosAreFittedButNeverFrameDroppedInTheExport() {
    val photo = ComposeBuilder.pictureFor(still = true, capFrames = true, plan, preview = false)
    assertEquals(0, photo.count { it is FrameDropEffect })
    assertEquals(1, photo.size)
    assertEquals(1, ComposeBuilder.pictureFor(still = false, capFrames = true, plan, preview = false).count { it is FrameDropEffect })
    assertEquals(0, ComposeBuilder.pictureFor(still = false, capFrames = true, plan, preview = true).count { it is FrameDropEffect })
  }

  // Found on the phone 2026-11-25: three ordinary video clips failed the same way (GL error 0x506), with or without a song.
  // A clip no faster than the plan's rate has nothing to drop, so it skips the shader; a faster or unknown-rate clip keeps it.
  @Test
  fun onlyClipsFasterThanThePlansRateGetTheFrameDrop() {
    fun clip(fps: Double) = ComposeClip("content://media/v", "v.mp4", 0.0, 4.0, true, 1.0, fps = fps)
    val p = plan.copy(fps = 30, clips = listOf(clip(30.0), clip(29.97), clip(24.0), clip(60.0), clip(30.6), clip(0.0)))
    assertEquals(listOf(false, false, false, true, true, true), composeItems(p).map { it.capFrames })
    val none = ComposeBuilder.pictureFor(still = false, capFrames = false, p, preview = false)
    assertEquals(0, none.count { it is FrameDropEffect })
    assertEquals(1, none.size)
  }

  @Test
  fun aClipsOwnRateTravelsInThePlanAndOlderPlansWithoutItStillDecode() {
    val withRate = plan.copy(clips = listOf(ComposeClip("content://media/v", "v.mp4", 0.0, 4.0, true, 1.0, fps = 29.97)))
    assertEquals(withRate, decodePlan(encodePlan(withRate)))
    val unknown = plan.copy(clips = listOf(ComposeClip("content://media/v", "v.mp4", 0.0, 4.0, true, 1.0)))
    assertFalse(encodePlan(unknown).getValue("clips").toString().contains("fps"))
    assertEquals(unknown, decodePlan(encodePlan(unknown)))
  }

  @Test
  fun silenceIsAddedWhenSomeClipHasSoundOrThereIsMusic() {
    assertTrue(forceAudio(plan))
    val silent = plan.copy(clips = plan.clips.map { it.copy(hasAudio = false) })
    assertTrue(forceAudio(silent))
    assertFalse(forceAudio(silent.copy(music = emptyList())))
  }

  @Test
  fun aPlanQueuedBeforeMusicExistedDecodesAtNormalVolumeWithNoMusic() {
    val old = Json.parseToJsonElement(
      """{"tool":"compose","clips":[{"uri":"u","name":"a.mp4","inS":0,"outS":4,"hasAudio":true}],""" +
        """"width":1280,"height":720,"fps":30,"videoBps":1,"plannedBytes":2,"ext":"mp4"}""",
    ).jsonObject
    val p = decodePlan(old) as ComposePlan
    assertEquals(1.0, p.clips.single().volume, 0.0)
    assertEquals(emptyList<ComposeMusic>(), p.music)
  }

  @Test
  fun musicPiecesInStartOrderWithTheSilenceBeforeEach() {
    val p = plan.copy(music = listOf(
      ComposeMusic("u2", "t.m4a", 1.0, 3.0, 10.0, 0.5),
      ComposeMusic("u1", "s.m4a", 0.0, 5.0, 3.0, 1.0),
    ))
    assertEquals(
      listOf(MusicSpec("u1", 0, 5_000_000, 3_000_000, 1f), MusicSpec("u2", 1_000_000, 3_000_000, 2_000_000, 0.5f)),
      musicItems(p),
    )
    assertEquals(emptyList<MusicSpec>(), musicItems(p.copy(music = emptyList())))
  }

  @Test
  fun aVolumeOtherThanNormalAddsAGainAndASilentClipGetsNone() {
    assertEquals(0, ComposeBuilder.gain(1f).size)
    assertEquals(1, ComposeBuilder.gain(0.5f).size)
    assertEquals(1, ComposeBuilder.gain(0f).size)
    assertEquals(1, ComposeBuilder.clipGain(ItemSpec("a", 0, 1, true, 1.5f)).size)
    assertEquals(0, ComposeBuilder.clipGain(ItemSpec("a", 0, 1, false, 1.5f)).size)
  }

  @Test
  fun musicIsASecondSoundOnlySequenceWithSilenceBetweenPieces() {
    val specs = listOf(MusicSpec("u1", 0, 5_000_000, 3_000_000, 1f), MusicSpec("u2", 1_000_000, 3_000_000, 0, 0.5f))
    val seq = ComposeBuilder.musicSequence(specs) { s ->
      MediaItem.Builder().setMediaId(s.uri).setClippingConfiguration(ComposeBuilder.clipping(s.startUs, s.endUs)).build()
    }
    assertEquals(setOf(1), seq.trackTypes)
    val items = seq.editedMediaItems
    assertEquals(listOf("androidx-media3-GapMediaItem", "u1", "u2"), items.map { it.mediaItem.mediaId })
    assertEquals(3_000_000L, items[0].durationUs)
    assertTrue(items[1].removeVideo)
    assertEquals(5_000_000L, items[1].presentationDurationUs)
    assertEquals(0, items[1].effects.audioProcessors.size)
    assertEquals(1, items[2].effects.audioProcessors.size)
    assertEquals(2_000_000L, items[2].presentationDurationUs)
  }

  // A reel's song that starts again: the pieces touch, and the fades run over the whole of it, not over each piece.
  @Test
  fun aSongThatStartsAgainHasNoGapAndOneFade() {
    val golden = Json.parseToJsonElement(fixtureText("reel-golden.json")).jsonObject.getValue("cases").jsonArray.map { it.jsonObject }
    val p = decodePlan(golden.first { it.getValue("name").jsonPrimitive.content == "calm" }.getValue("plan").jsonObject) as ComposePlan
    val specs = musicItems(p)
    assertEquals(3, specs.size)
    assertEquals(listOf(0L, 0L, 0L), specs.map { it.gapBeforeUs })
    assertEquals(listOf(0L, 12_500_000L, 25_000_000L), pieceStarts(specs))
    val asked = ArrayList<Long>()
    ComposeBuilder.musicSequence(specs, { at -> asked += at; emptyList() }) { s -> MediaItem.Builder().setMediaId(s.uri).build() }
    assertEquals(listOf(0L, 12_500_000L, 25_000_000L), asked)
    assertEquals("a silence between two pieces counts", listOf(0L, 7_000_000L), pieceStarts(listOf(MusicSpec("a", 0, 5_000_000, 3_000_000, 1f), MusicSpec("b", 0, 1_000_000, 2_000_000, 1f))))
  }

  @Test
  fun thePreviewKnowsTheLengthAndFitsThePictureInsideItsBox() {
    assertEquals(14_000L, durationMs(plan))
    assertEquals(711 to 400, fitInside(1000, 400, 1920, 1080))
    assertEquals(225 to 400, fitInside(1000, 400, 720, 1280))
    assertEquals(300 to 169, fitInside(300, 600, 1920, 1080))
    assertEquals(0 to 0, fitInside(0, 400, 1920, 1080))
    assertEquals(0 to 0, fitInside(1000, 400, 0, 1080))
  }

  @Test
  fun eachClipKeepsItsPicturesInItsOwnFolderInsideTheCache() {
    assertEquals("thumbs", thumbFolder(null))
    assertEquals("video/m1x-a9k2", thumbFolder("video/m1x-a9k2"))
    assertEquals("video", thumbFolder("video"))
    for (bad in listOf("", "../x", "video/../../x", "/abs", "video/a/b", "a b")) {
      assertThrows(bad, IllegalArgumentException::class.java) { thumbFolder(bad) }
    }
  }

  @Test
  fun savesOneMp4InMoviesNamedAfterTheProject() {
    assertEquals(2 * plan.plannedBytes, neededBytes(plan, 0, 0.0))
    assertEquals("mp4", outputExt(plan))
    assertEquals("", outputLabel(plan))
    assertEquals("My video.mp4", outputName("My video", outputLabel(plan), outputExt(plan)) { false })
    assertTrue(hasBitrateMode(plan))
    assertEquals(Target(Kind.VIDEO, "Movies/Design Editor/", "video/mp4"), targetFor(plan))
  }

  private fun run(volume: Float, encoding: Int, write: (ByteBuffer) -> Unit, n: Int, read: (ByteBuffer) -> Number): List<Number> {
    val p = ComposeBuilder.gain(volume).single()
    p.configure(AudioProcessor.AudioFormat(44_100, 1, encoding))
    p.flush()
    val input = ByteBuffer.allocateDirect(n * 4).order(ByteOrder.nativeOrder())
    write(input)
    input.flip()
    p.queueInput(input)
    val out = p.output
    return List(n) { read(out) }
  }

  @Test
  fun loudStopsAtFullScaleInsteadOfWrappingAround() {
    val got = run(1.5f, C.ENCODING_PCM_16BIT, { b -> listOf(25_000, -25_000, 1_000, 0).forEach { b.putShort(it.toShort()) } }, 4) { it.short }
    assertEquals(listOf<Number>(32_767.toShort(), (-32_768).toShort(), 1_500.toShort(), 0.toShort()), got)
    val quiet = run(0.5f, C.ENCODING_PCM_16BIT, { b -> listOf(-32_768, 3).forEach { b.putShort(it.toShort()) } }, 2) { it.short }
    assertEquals(listOf<Number>((-16_384).toShort(), 2.toShort()), quiet)
    val float = run(1.5f, C.ENCODING_PCM_FLOAT, { b -> listOf(0.9f, -0.9f, 0.2f).forEach { b.putFloat(it) } }, 3) { it.float }
    assertEquals(listOf<Number>(1f, -1f, 0.3f), float.map { Math.round(it.toFloat() * 1000) / 1000f })
  }
}
