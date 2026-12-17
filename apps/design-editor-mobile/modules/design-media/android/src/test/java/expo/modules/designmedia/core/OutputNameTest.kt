package expo.modules.designmedia.core

import org.junit.Assert.assertEquals
import org.junit.Test

// Same cases as packages/media-core/src/__tests__/names.test.ts.
class OutputNameTest {
  private val none: (String) -> Boolean = { false }

  @Test
  fun sizeOutputsAreCompressedMp4() {
    assertEquals("Trip (compressed).mp4", outputName("Trip.mov", "compressed", "mp4", none))
  }

  @Test
  fun aTakenNameGetsTwoThenThree() {
    val taken = setOf("Trip (compressed).mp4", "Trip (compressed) 2.mp4")
    assertEquals("Trip (compressed) 3.mp4", outputName("Trip.mp4", "compressed", "mp4") { it in taken })
  }

  @Test
  fun pathSeparatorsAndControlCharactersAreReplaced() {
    assertEquals("a_b_c_d_ (compressed).mp4", outputName("a/b:c*d?.mp4", "compressed", "mp4", none))
  }

  @Test
  fun aNameWithoutAnExtensionKeepsAllOfIt() {
    assertEquals("Holiday (compressed).mp4", outputName("Holiday", "compressed", "mp4", none))
  }

  @Test
  fun aDotfileKeepsItsDot() {
    assertEquals(".clip (compressed).mp4", outputName(".clip", "compressed", "mp4", none))
  }

  @Test
  fun anEmptyLabelGivesJustTheNameAndTheExtension() {
    assertEquals("Trip.gif", outputName("Trip.mp4", "", "gif", none))
    assertEquals("Trip 2.gif", outputName("Trip.mp4", "", "gif") { it == "Trip.gif" })
  }

  @Test
  fun everyToolHasTheLabelTheMacUses() {
    val plans = decodeSamples()
    val labels = plans.mapValues { outputLabel(it.value) }
    assertEquals("compressed", labels["size"])
    assertEquals("compressed", labels["quality"])
    assertEquals("clip", labels["clipCopy"])
    assertEquals("converted", labels["convertMuted"])
    assertEquals("frame", labels["frame"])
    assertEquals("volume", labels["volumeGain"])
    assertEquals("reversed", labels["reverse"])
    assertEquals("stabilized", labels["stabilize"])
    assertEquals("", labels["gif"])
    assertEquals("lossless", labels["imagePng"])
    assertEquals("Shot (lossless).jpg", outputName("Shot.jpeg", labels.getValue("imageJpg"), outputExt(plans.getValue("imageJpg")), none))
    assertEquals("Clip (frame).png", outputName("Clip.mp4", labels.getValue("frame"), outputExt(plans.getValue("frame")), none))
  }

  @Test
  fun anAudioLabelNamesTheTrackAndSkipsAnUndefinedLanguage() {
    assertEquals("audio 2 eng", audioLabel(1, "eng"))
    assertEquals("audio 1", audioLabel(0, "und"))
    assertEquals("audio 1", audioLabel(0, null))
    assertEquals("audio 1", audioLabel(0, "not a tag!"))
  }

  @Test
  fun imageOutputsAreLosslessWithTheirOwnExtension() {
    assertEquals("Shot (lossless).png", imageOutputName("Shot.PNG", "png", none))
    val taken = setOf("Shot (lossless).jpg")
    assertEquals("Shot (lossless) 2.jpg", imageOutputName("Shot.jpeg", "jpg") { it in taken })
    assertEquals("Image (lossless).png", imageOutputName("", "png", none))
  }

  @Test
  fun aLongNameIsCutByWholeCharactersNeverThroughAnEmoji() {
    val emoji = "\uD83D\uDE00"
    val long = outputName("a" + emoji.repeat(120) + ".mp4", "compressed", "mp4", none)
    assertEquals("a" + emoji.repeat(99) + " (compressed).mp4", long)
    val label = outputName("Trip.mp4", "x" + emoji.repeat(60), "m4a", none)
    assertEquals("Trip (x" + emoji.repeat(49) + ").m4a", label)
    for (name in listOf(long, label)) {
      for (i in name.indices) {
        if (name[i].isHighSurrogate()) org.junit.Assert.assertTrue(i + 1 < name.length && name[i + 1].isLowSurrogate())
        if (name[i].isLowSurrogate()) org.junit.Assert.assertTrue(i > 0 && name[i - 1].isHighSurrogate())
      }
    }
  }
}
