package expo.modules.designmedia.core

import kotlin.math.abs
import kotlin.math.hypot
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

// What Clean up may offer as "Blurry", next to "Tick all" and Delete: drawn pictures through the real scores and groups,
// and made-up closeness to the prompts for photos of old prints.
class BlurryTest {
  private val w = 512
  private val h = 384

  // Each pixel is the average of four points, so edges are as soft as in a real thumbnail and no softer.
  private fun picture(grey: (Double, Double) -> Int) = IntArray(w * h) { i ->
    val x = i % w
    val y = i / w
    (grey(x + .25, y + .25) + grey(x + .75, y + .25) + grey(x + .25, y + .75) + grey(x + .75, y + .75)) / 4
  }

  private fun oval(x: Double, y: Double, cx: Int, cy: Int, rx: Int, ry: Int) =
    ((x - cx) / rx).let { it * it } + ((y - cy) / ry).let { it * it } <= 1

  // Two passes of a box blur of `r` pixels each way: a photo out of focus. One pass of 1: a camera's own softness, pixel for pixel.
  private fun blurred(p: IntArray, r: Int, w: Int = this.w, h: Int = this.h, passes: Int = 2): IntArray {
    fun pass(a: IntArray) = IntArray(w * h) { i ->
      var s = 0
      for (dy in -r..r) for (dx in -r..r) s += a[(i / w + dy).coerceIn(0, h - 1) * w + (i % w + dx).coerceIn(0, w - 1)]
      s / ((2 * r + 1) * (2 * r + 1))
    }
    return (1..passes).fold(p) { a, _ -> pass(a) }
  }

  private fun scores(p: IntArray, w: Int = this.w, h: Int = this.h) =
    scoresOf(IntArray(p.size) { p[it] * 0x010101 }, w, h) { sw, sh -> bilinear(p, w, h, sw, sh).let { s -> IntArray(s.size) { s[it] * 0x010101 } } }

  // Bitmap.createScaledBitmap with its filter on: each pixel mixes the four nearest ones, so every edge gets softer.
  private fun bilinear(p: IntArray, w: Int, h: Int, sw: Int, sh: Int) = IntArray(sw * sh) { i ->
    val x = ((i % sw + .5) * w / sw - .5).coerceIn(0.0, w - 1.0)
    val y = ((i / sw + .5) * h / sh - .5).coerceIn(0.0, h - 1.0)
    val (x0, y0) = minOf(x.toInt(), w - 2) to minOf(y.toInt(), h - 2)
    fun row(r: Int) = p[r * w + x0] * (1 - (x - x0)) + p[r * w + x0 + 1] * (x - x0)
    Math.round(row(y0) * (1 - (y - y0)) + row(y0 + 1) * (y - y0)).toInt()
  }

  private fun offered(s: PhotoScores, threshold: Double = BLUR_DEFAULT, path: String = "DCIM/Camera/", print: Boolean = false) =
    cleanupGroups(listOf(CleanupPhoto(1, ByteArray(512), s, 1, 1, 1, path, print)), emptySet(), CleanupOptions(threshold)).any { it.kind == CleanupKind.BLURRY }

  private val portrait = picture { x, y ->
    when {
      abs(y - 250) < 2 && abs(x - 256) < 24 -> 100
      oval(x, y, 220, 185, 12, 6) || oval(x, y, 292, 185, 12, 6) -> 60
      oval(x, y, 256, 100, 92, 50) -> 50
      oval(x, y, 256, 192, 95, 140) -> 120
      else -> 0
    }
  }
  private val drawing = picture { x, y ->
    val handle = hypot(x - 315, y - 200)
    if ((abs(x - 240) < 70 && abs(y - 200) < 60) || (x > 310 && handle > 28 && handle < 40)) 130 else 235
  }
  private val clock = picture { x, y ->
    if (listOf(130, 210, 300, 380).any { abs(abs(x - it) - 22) < 1.5 } && abs(y - 190) < 40) 120 else 0
  }
  private val scene = picture { x, y ->
    60 + (if (((x / 64).toInt() + (y / 48).toInt()) % 2 == 1) 110 else 0) + (if (oval(x, y, 256, 192, 100, 100)) 40 else 0)
  }

  @Test
  fun aSharpSubjectOnAPlainBackgroundIsNotBlurry() {
    for ((name, p) in mapOf("portrait on black" to portrait, "flat drawing" to drawing, "clock with thin digits" to clock)) {
      val s = scores(p)
      assertTrue("$name has little detail in all: ${s.laplacian}", s.laplacian < BLUR_DEFAULT)
      for (t in listOf(BLUR_MIN, BLUR_DEFAULT, BLUR_MAX)) assertFalse("$name at $t", offered(s, t))
    }
  }

  // The thumbnail sizes the phone loads for 1080x1080, 1080x1350, 1080x1920, 4000x3000 and 1600x1200 pictures.
  private val loaded = listOf(540 to 540, 540 to 675, 360 to 640, 571 to 428, 800 to 600)

  // A flat mug on cream at a loaded size, no edge on a whole pixel: each pixel is the average of 8 by 8 points.
  private fun mug(w: Int, h: Int, shift: Double) = IntArray(w * h) { i ->
    val m = minOf(w, h)
    var s = 0
    for (dy in 0 until 8) for (dx in 0 until 8) {
      val x = (i % w + (dx + .5) / 8 - w * .47 - shift) / m
      val y = (i / w + (dy + .5) / 8 - h * .52 - shift) / m
      val handle = hypot(x - .17, y)
      s += if ((abs(x) < .171 && abs(y) < .153) || (x > .17 && handle > .062 && handle < .098)) 92 else 236
    }
    s / 64
  }

  @Test
  fun aSharpDrawingStaysSharpThroughThePhonesOwnShrinking() {
    for ((lw, lh) in loaded) for (k in 0 until 8) {
      val s = scores(mug(lw, lh, k / 8.0), lw, lh)
      assertTrue("${lw}x$lh has little detail in all: ${s.laplacian}", s.laplacian < BLUR_DEFAULT)
      assertFalse("${lw}x$lh moved $k/8: fineness ${s.fineness}", offered(s, BLUR_MAX))
    }
  }

  // A picture under 1024 px is loaded at its own size, where a camera's edges are a few pixels wide.
  @Test
  fun aSharpPhotoLoadedAtItsOwnSizeIsNotBlurry() {
    for ((lw, lh) in listOf(500 to 400, 600 to 600, 720 to 540, 960 to 960, 1000 to 750)) {
      val p = blurred(mug(lw, lh, .3), 1, lw, lh, passes = 1)
      val s = scores(p, lw, lh)
      assertFalse("${lw}x$lh: fineness ${s.fineness}, Laplacian ${s.laplacian}", offered(s, BLUR_MAX))
      assertTrue("${lw}x$lh out of focus", offered(scores(blurred(p, 2, lw, lh), lw, lh)))
    }
  }

  // The softest a sharp edge can come out: half way between two pixels, here all four edges of a box.
  @Test
  fun aSharpBoxWithEveryEdgeHalfWayBetweenPixelsIsNotBlurry() {
    for ((lw, lh) in loaded) {
      fun cover(at: Int, from: Int, to: Int) = if (at == from || at == to) 1 else if (at in from..to) 2 else 0 // in halves
      val box = IntArray(lw * lh) { 236 - 36 * cover(it % lw, lw / 8, lw * 7 / 8) * cover(it / lw, lh / 8, lh * 7 / 8) }
      val s = scores(box, lw, lh)
      assertFalse("${lw}x$lh: fineness ${s.fineness}, Laplacian ${s.laplacian}", offered(s, BLUR_MAX))
    }
  }

  @Test
  fun aPhotoOutOfFocusIsStillFound() {
    assertFalse(offered(scores(scene), BLUR_MAX))
    assertTrue("a little", offered(scores(blurred(scene, 1, passes = 3))))
    assertTrue("very", offered(scores(blurred(scene, 2)), BLUR_MIN))
    assertTrue("a portrait out of focus", offered(scores(blurred(portrait, 2))))
    for ((lw, lh) in loaded) assertTrue("${lw}x$lh, then shrunk", offered(scores(blurred(mug(lw, lh, .5), 2, lw, lh), lw, lh)))
  }

  @Test
  fun aPictureTooDarkOrTooBrightToJudgeIsNotBlurry() {
    val dark = blurred(scene, 2).map { it / 20 }.toIntArray()
    val lit = blurred(picture { x, y -> if (oval(x, y, 256, 192, 30, 30)) 220 else 4 }, 2)
    val bright = blurred(scene, 2).map { 245 + it / 25 }.toIntArray()
    for ((name, p) in mapOf("nearly black" to dark, "black with one light" to lit, "nearly white" to bright)) assertFalse(name, offered(scores(p), BLUR_MAX))
    val only = cleanupGroups(listOf(CleanupPhoto(1, ByteArray(512), scores(dark), 1, 1, 1, null, false)), emptySet(), CleanupOptions())
    assertEquals("it is too dark, and only that", listOf(CleanupKind.DARK), only.map { it.kind })
    assertFalse("a blank picture", offered(scores(IntArray(w * h) { 128 }), BLUR_MAX))
  }

  @Test
  fun aScreenshotIsNotBlurry() {
    assertFalse(offered(scores(blurred(scene, 2)), path = "DCIM/Screenshots/"))
  }

  // One axis per prompt, so each number below is the photo's closeness (cosine) to that prompt; every other prompt gets 0.20.
  private val axes = ReelPrompts.ALL.indices.map { i -> FloatArray(64) { if (it == i) 1f else 0f } }
  private fun closeTo(vararg cosines: Pair<String, Double>) = FloatArray(64) { i ->
    ReelPrompts.ALL.getOrNull(i)?.let { p -> (cosines.toMap()[p] ?: 0.20).toFloat() } ?: 0f
  }

  @Test
  fun aFamilyPrintIsAPrintAlthoughItShowsPeople() {
    val family = arrayOf("a group photo of family and friends" to 0.28, "a photo of people smiling" to 0.27, "Eid celebration" to 0.27, "a wedding" to 0.26)
    assertTrue(ReelPrompts.isPrint(closeTo("a faded old family photograph" to 0.27, "an old printed photograph" to 0.25, *family), axes))
    assertTrue("at the beach", ReelPrompts.isPrint(closeTo("a beach" to 0.27, "a faded old family photograph" to 0.27, *family), axes))
  }

  @Test
  fun aBlurryStreetOrAPictureOfNothingIsNoPrint() {
    assertFalse(ReelPrompts.isPrint(closeTo("a city street" to 0.26, "a landscape" to 0.23, "an old printed photograph" to 0.22), axes))
    assertFalse("close to no prompt", ReelPrompts.isPrint(closeTo(), axes))
  }

  @Test
  fun withoutThePrintCheckEverySoftPhotoMayBeAPrint() {
    fun row(id: Long, p: IntArray) = PhotoRow(PhotoKey(id, 0, 0), ByteArray(64) { 1 }, scores(p))
    val rows = listOf(row(1, blurred(scene, 2)), row(2, scene))
    assertEquals(setOf(1L), maybePrints(rows, null))
    assertEquals(emptySet<Long>(), maybePrints(rows, axes))
  }
}
