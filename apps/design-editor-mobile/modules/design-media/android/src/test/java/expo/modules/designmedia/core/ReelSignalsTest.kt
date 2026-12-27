package expo.modules.designmedia.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.abs
import kotlin.math.sin
import kotlin.random.Random

// P1-3: the pixel signals on made-up pictures behave as the reel picker expects (thresholds in reel-score.ts:
// paper 0.45, dull colour 15, high rhythm 0.5, flat 0.7).
class ReelSignalsTest {
  private fun rgb(r: Int, g: Int, b: Int) = (0xff shl 24) or (r.coerceIn(0, 255) shl 16) or (g.coerceIn(0, 255) shl 8) or b.coerceIn(0, 255)
  private val W = 192
  private val H = 256

  // A white page with rows of black "words" (a receipt or a printed page).
  private fun page(seed: Int): IntArray {
    val r = Random(seed)
    return IntArray(W * H) { i ->
      val x = i % W; val y = i / W
      val line = y % 12 in 4..7 && y in 16 until H - 16
      val word = (x / 9 + y / 12 * 3) % 7 != 0 && x in 14 until W - 14 && r.nextDouble() < 0.85
      if (line && word) rgb(25, 25, 30) else rgb(245, 244, 240)
    }
  }

  // A colour gradient (a sky or a sunset).
  private fun gradient() = IntArray(W * H) { i -> val x = i % W; val y = i / W; rgb(255 * x / W, 60 + 120 * y / H, 255 - 255 * x / W) }

  // A flat app screen: a header bar, a white body and a few buttons.
  private fun screen() = IntArray(W * H) { i ->
    val x = i % W; val y = i / W
    when {
      y < 30 -> rgb(33, 150, 243)
      y in 200..230 && x in 20..170 -> rgb(76, 175, 80)
      y % 40 == 0 -> rgb(220, 220, 220)
      else -> rgb(255, 255, 255)
    }
  }

  // Something like a photo: smooth colour fields with grain.
  private fun photo(seed: Int): IntArray {
    val r = Random(seed)
    return IntArray(W * H) { i ->
      val x = i % W; val y = i / W
      val n = r.nextInt(-12, 13)
      rgb((120 + 80 * sin(x / 23.0) + n).toInt(), (100 + 60 * sin(y / 31.0 + 1) + n).toInt(), (80 + 50 * sin((x + y) / 40.0) + n).toInt())
    }
  }

  // A picture with black bars of the given sizes baked in around it, a little noise in the black as JPEG leaves it.
  private fun barred(top: Int, bottom: Int, side: Int): IntArray {
    val px = photo(3)
    val r = Random(5)
    return IntArray(W * H) { i ->
      val x = i % W; val y = i / W
      if (y < top || y >= H - bottom || x < side || x >= W - side) r.nextInt(0, 14).let { rgb(it, it, it) } else px[i]
    }
  }

  @Test fun blackBarsBakedIntoAPhotoAreFound() {
    val b = ReelSignals.picture(barred(50, 51, 0), W, H)!!
    assertTrue("$b", b.x == 0.0 && b.w == 1.0 && b.y * H in 50.0..52.0 && (b.y + b.h) * H in 203.0..205.0)
    val s = ReelSignals.picture(barred(0, 0, 30), W, H)!!
    assertTrue("$s", s.y == 0.0 && s.h == 1.0 && s.x * W in 30.0..32.0)
  }

  @Test fun aPhotoThatIsOnlyDarkSomewhereHasNoBars() {
    assertNull(ReelSignals.picture(photo(1), W, H))
    assertNull("a night sky over a lit street", ReelSignals.picture(barred(90, 0, 0), W, H))
    assertNull("dark at both ends, but not alike", ReelSignals.picture(barred(80, 20, 0), W, H))
    assertNull("a black picture", ReelSignals.picture(IntArray(W * H) { rgb(3, 3, 3) }, W, H))
  }

  @Test fun aPrintedPageIsPaperWithTextRhythmAndLittleColour() {
    for (seed in 1..5) {
      val s = ReelSignals.of(page(seed), W, H)
      assertTrue("paper $s", s.paper >= 0.6)
      assertTrue("rhythm $s", s.rhythm >= 0.5)
      assertTrue("colour $s", s.colour < 15)
    }
  }

  @Test fun aColourGradientIsNotPaperAndIsColourful() {
    val s = ReelSignals.of(gradient(), W, H)
    assertTrue("paper $s", s.paper < 0.1)
    assertTrue("colour $s", s.colour > 30)
    assertTrue("rhythm $s", s.rhythm < 0.5)
  }

  @Test fun aFlatScreenIsFlat() {
    val s = ReelSignals.of(screen(), W, H)
    assertTrue("flat $s", s.flat >= 0.7)
  }

  @Test fun aPhotoIsNeitherPaperNorFlatNorRhythmic() {
    for (seed in 1..5) {
      val s = ReelSignals.of(photo(seed), W, H)
      assertTrue("paper $s", s.paper < 0.1)
      assertTrue("flat $s", s.flat < 0.5)
      assertTrue("rhythm $s", s.rhythm < 0.5)
      assertTrue("edges $s", s.edges < 0.2)
    }
  }

  @Test fun aBlankPictureHasNoRhythmOrEdges() {
    val s = ReelSignals.of(IntArray(W * H) { rgb(128, 128, 128) }, W, H)
    assertEquals(0.0, s.rhythm, 0.0)
    assertEquals(0.0, s.edges, 0.0)
    assertEquals(1.0, s.flat, 0.0)
    assertTrue(s.colour < 1e-9)
  }

  @Test fun screenSizedEitherWayRound() {
    assertTrue(ReelSignals.screenSized(1080, 2400, 1080, 2400))
    assertTrue(ReelSignals.screenSized(2400, 1080, 1080, 2400))
    assertFalse(ReelSignals.screenSized(3000, 4000, 1080, 2400))
    assertFalse(ReelSignals.screenSized(1080, 2400, 0, 0))
  }

  @Test fun sharpTextHasMoreLaplacianThanASmoothGradient() {
    val luma = { px: IntArray -> DoubleArray(px.size) { ((px[it] shr 8) and 0xff) / 255.0 } }
    assertTrue(ReelSignals.laplacian(luma(page(1)), W, H) > 10 * ReelSignals.laplacian(luma(gradient()), W, H) + 1)
  }
}

class ReelPromptsTest {
  @Test fun theTableHasEveryKindFromTheSpecAndAStableHash() {
    assertEquals(29, ReelPrompts.PROMPTS.size)
    assertEquals(ReelPrompts.PROMPTS.size, ReelPrompts.KIND_OF.size)
    assertTrue(ReelPrompts.KIND_OF.toSet() == ReelPrompts.KINDS.toSet())
    assertEquals(ReelPrompts.tableHash(), ReelPrompts.tableHash())
    assertEquals(16, ReelPrompts.tableHash().length)
    assertTrue(ReelPrompts.cacheKey("clip-b32-r2").startsWith("clip-b32-r2:"))
  }

  // Made-up prompt vectors: one axis per prompt, so a photo near one axis is that kind.
  private fun axes(dim: Int = 64) = ReelPrompts.PROMPTS.indices.map { i -> FloatArray(dim) { if (it == i) 1f else 0f } }

  @Test fun kindScoresSumToOneAndFollowTheNearestPrompt() {
    val prompts = axes()
    val receipt = ReelPrompts.photoUnit(ByteArray(64) { if (it == 0) 100 else if (it == 25) 20 else 0 })
    val k = ReelPrompts.kindScores(receipt, prompts)
    assertEquals(1.0, k.values.sum(), 1e-9)
    assertTrue("$k", k.getValue("document") > 0.9)
    assertTrue("a whiteboard counts as a document", ReelPrompts.kindScores(near("a whiteboard" to 90), prompts).getValue("document") > 0.9)
    val beach = ReelPrompts.photoUnit(ByteArray(64) { if (it == ReelPrompts.PROMPTS.indexOf("a beach")) 90 else 3 })
    assertTrue(ReelPrompts.kindScores(beach, prompts).getValue("place") > 0.9)
  }

  // A made-up photo's closeness to some prompts; one the table does not ask about cannot count.
  private fun near(vararg closeness: Pair<String, Int>) = ReelPrompts.photoUnit(ByteArray(64).also { v ->
    for ((prompt, c) in closeness) ReelPrompts.PROMPTS.indexOf(prompt).takeIf { it >= 0 }?.let { v[it] = c.toByte() }
  })

  // An ID card shows a face, so one person looking at the camera is close to it: such portraits were left out as documents.
  @Test fun aPortraitAlmostAsCloseToAnIdCardAsToASelfieIsPeople() {
    val k = ReelPrompts.kindScores(near("a photo of an ID card" to 63, "a selfie" to 60), axes())
    assertTrue("$k", k.getValue("people") > 0.9 && k.getValue("document") < 0.1)
  }

  // Every text vector the phone makes: the reel's prompts, then the ones that tell a photo of an old print.
  private fun everyAxis() = ReelPrompts.ALL.indices.map { i -> FloatArray(64) { if (it == i) 1f else 0f } }
  private fun nearAny(prompt: String) = ReelPrompts.photoUnit(ByteArray(64) { if (it == ReelPrompts.ALL.indexOf(prompt)) 90 else 3 })

  @Test fun aPhotoOfAnOldPrintIsToldApartAndChangesNothingForTheReel() {
    for (p in ReelPrompts.PRINTS) assertTrue(p, ReelPrompts.isPrint(nearAny(p), everyAxis()))
    for (p in listOf("a selfie", "a landscape", "a photo of a receipt")) assertFalse(p, ReelPrompts.isPrint(nearAny(p), everyAxis()))
    val selfie = nearAny("a selfie")
    assertEquals(ReelPrompts.kindScores(selfie, everyAxis().take(ReelPrompts.PROMPTS.size)), ReelPrompts.kindScores(selfie, everyAxis()))
  }

  @Test fun relevanceIsScaledToTheBestMatch() {
    val a = ReelPrompts.photoUnit(byteArrayOf(100, 0, 0))
    val b = ReelPrompts.photoUnit(byteArrayOf(50, 50, 0))
    val c = ReelPrompts.photoUnit(byteArrayOf(-100, 0, 0))
    val r = ReelPrompts.relevance(listOf(a, b, c), floatArrayOf(1f, 0f, 0f))
    assertEquals(1.0, r[0], 1e-9)
    assertTrue(abs(r[1] - 0.7071) < 1e-3)
    assertEquals(0.0, r[2], 0.0)
    assertEquals(listOf(0.0), ReelPrompts.relevance(listOf(c), floatArrayOf(1f, 0f, 0f)))
  }

  @Test fun theCacheRoundTripsAndRefusesAnotherKeyOrADamagedFile() {
    val v = ReelPrompts.unitAll(everyAxis().map { it.copyOf() })
    val bytes = ReelPrompts.encodeCache("m1:${ReelPrompts.tableHash()}", v)
    val back = ReelPrompts.decodeCache(bytes, "m1:${ReelPrompts.tableHash()}")!!
    assertEquals(v.size, back.size)
    v.indices.forEach { assertTrue(v[it].contentEquals(back[it])) }
    assertNull(ReelPrompts.decodeCache(bytes, "m2:${ReelPrompts.tableHash()}"))
    assertNull(ReelPrompts.decodeCache(bytes.copyOf(bytes.size - 3), "m1:${ReelPrompts.tableHash()}"))
    assertNull(ReelPrompts.decodeCache(ByteArray(0), "m1"))
    assertNull(ReelPrompts.decodeCache("not ours".toByteArray(), "m1"))
  }
}
