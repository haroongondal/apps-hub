package expo.modules.haloengine.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Wave 7: the colour, spectrum and drawing maths at zero, odd, huge and broken inputs. */
class MathsEdgeTest {
  private fun finite(out: DrawList) {
    for (i in 0 until out.opCount) {
      assertTrue("size $i", out.size[i].isFinite())
      assertTrue("glow $i", out.glow[i].isFinite())
      for (k in 0 until 2 * out.count[i]) assertTrue("point $i/$k", out.points[out.start[i] + k].isFinite())
    }
  }

  @Test fun everyPatternDrawsWithNoColoursOnATinyOrEmptyScreen() {
    for ((w, h) in listOf(0f to 0f, 1f to 1f, 4f to 4000f)) {
      val path = EdgePath(w, h, floatArrayOf(500f, 500f, 500f, 500f), FloatArray(4))
      for (factory in Patterns.all) {
        val p = factory()
        val spectrum = SpectrumFrame(FloatArray(32) { 1f }, 1f, true)
        val out = DrawList()
        for (i in 0 until 30) {
          out.clear()
          p.draw(FrameInput(path, spectrum, 5_000L + i * 16L, if (i == 3) 86_400_000L else 16L, PatternParams(), IntArray(0)), out)
          finite(out)
        }
      }
    }
  }

  @Test fun theEdgePathStaysFiniteForAnyT() {
    val p = EdgePath(1080f, 2400f, floatArrayOf(Float.NaN, -5f, Float.POSITIVE_INFINITY, 1e9f), floatArrayOf(0f, 0f, 0f, 0f))
    assertTrue(p.length.isFinite() && p.length > 0f)
    val e = EdgePoint()
    for (t in listOf(0f, 1f, -1f, 0.999999f, 1e7f, -1e7f, Float.MIN_VALUE)) {
      p.at(t, e)
      assertTrue("$t ${e.x},${e.y}", e.x.isFinite() && e.y.isFinite() && e.x in -0.01f..1080.01f && e.y in -0.01f..2400.01f)
    }
  }

  @Test fun spectrumOfAnyFrameSizeStaysInRange() {
    for (size in listOf(0, 1, 2, 3, 5, 7, 64, 1023, 1024, 4096)) {
      val s = Spectrum()
      val loud = ByteArray(size) { if (it % 2 == 0) 127 else -128 }
      var f = s.update(loud, 0L)
      f = s.update(loud, 16L)
      assertTrue("$size level ${f.level}", f.level.isFinite() && f.level in 0f..1f)
      assertTrue(f.bands.all { it.isFinite() && it in 0f..1f })
    }
  }

  @Test fun aSpectrumClockThatGoesBackOrJumpsStaysFinite() {
    val s = Spectrum()
    val loud = ByteArray(1024) { 100 }
    s.update(loud, 10_000L)
    var f = s.update(ByteArray(1024), 5_000L)
    assertTrue(f.level.isFinite())
    f = s.update(ByteArray(1024), Long.MAX_VALUE / 2)
    assertEquals(0f, f.level, 0f)
    f = s.update(loud, Long.MAX_VALUE / 2 + 16)
    assertTrue(f.level.isFinite() && f.level > 0f)
  }

  @Test fun quantizeHandlesEmptyClearOneColourAndAHugeAsk() {
    assertEquals(0, Quantize.dominant(IntArray(0)).size)
    assertEquals(0, Quantize.dominant(IntArray(100) { 0x00FF0000 }).size)
    assertEquals(0, Quantize.dominant(IntArray(5) { 0xFFFF0000.toInt() }, max = 0).size)
    assertEquals(listOf(0xFFFF0000.toInt()), Quantize.dominant(IntArray(50) { 0xFFFF0000.toInt() }, max = 100).toList())
    val two = IntArray(10) { if (it < 7) 0xFF000000.toInt() else 0xFFFFFFFF.toInt() }
    assertEquals(listOf(0xFF000000.toInt(), 0xFFFFFFFF.toInt()), Quantize.dominant(two, max = 1000).toList())
  }

  @Test fun liftKeepsAnyColourOpaqueAndBright() {
    for (c in listOf(0, 0x00000000, 0x80102030.toInt(), 0xFF000000.toInt(), 0xFF0000FF.toInt(), 0xFF111111.toInt(), 0x7FFFFFFF)) {
      val l = Quantize.lift(c)
      assertEquals("alpha of ${"%08X".format(c)}", 0xFF, l ushr 24)
      val mx = maxOf((l shr 16) and 255, (l shr 8) and 255, l and 255)
      assertTrue("value of ${"%08X".format(c)}", mx >= 178)
    }
  }

  @Test fun colourAndAlphaHelpersNeverThrowOnBrokenFractions() {
    val input = FrameInput(EdgePath(10f, 10f, FloatArray(4), FloatArray(4)), SpectrumFrame(FloatArray(0), 0f, false), 0L, 0L, PatternParams(), intArrayOf(1, 2, 3))
    for (f in listOf(Float.NaN, Float.POSITIVE_INFINITY, -1e30f, 1e30f, -0.5f)) input.color(f)
    assertEquals(0, withAlpha(0xFFFFFFFF.toInt(), Float.NaN) ushr 24)
    assertEquals(0f, band(FloatArray(0), 0.5f), 0f)
    assertEquals(3f, band(floatArrayOf(1f, 3f), Float.POSITIVE_INFINITY), 0f)
  }

  @Test fun flashesWithZeroOrHugeTimesDoNotStick() {
    val ev = EdgeEvents()
    ev.flash(FlashDecision("a", null, "pulse", 0, 0L), 0xFFFFFFFF.toInt(), 1_000L)
    assertTrue(ev.active(1_000L))
    assertFalse(ev.active(1_001L))
    ev.flash(FlashDecision("b", null, "sweep", Int.MAX_VALUE, 1_500L), 0xFFFFFFFF.toInt(), 2_000L)
    val out = DrawList()
    ev.draw(EdgePath(1080f, 2400f, FloatArray(4), FloatArray(4)), PatternParams(), 2_700L, out)
    finite(out)
    assertFalse(ev.active(3_500L))
  }

  @Test fun burnInAndRandomMotionStayBoundedAtAnyTime() {
    val o = FloatArray(2)
    for (t in listOf(Long.MIN_VALUE / 2, -1L, 0L, 59_999L, Long.MAX_VALUE / 2)) {
      BurnIn.offset(t, 12f, o)
      assertTrue("$t", o.all { it.isFinite() && kotlin.math.abs(it) <= 12f })
      val bands = FloatArray(32)
      RandomMotion.fill(bands, t, 7)
      assertTrue("$t", bands.all { it in 0f..1f })
    }
  }
}
