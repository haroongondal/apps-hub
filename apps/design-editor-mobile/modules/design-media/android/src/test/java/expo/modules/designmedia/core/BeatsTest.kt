package expo.modules.designmedia.core

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Random
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.exp
import kotlin.math.sin
import kotlin.math.sqrt

// The beat finder (reel-redesign.md P3-1 and P3-2), on made-up songs whose beats are known: drum patterns at 70, 100,
// 128 and 174 BPM with a kick on each bar, swung hats, players a few milliseconds off and noise under it all; spoken
// words, plain noise and silence, which have no steady beat.
class BeatsTest {
  data class Song(val samples: FloatArray, val beats: DoubleArray, val downbeat: Int)

  private fun burst(out: FloatArray, at: Double, rate: Int, amp: Double, decayS: Double, hz: Double?, rnd: Random) {
    val start = (at * rate).toInt()
    val len = (decayS * 6 * rate).toInt()
    for (k in 0 until len) {
      val ix = start + k
      if (ix !in out.indices) break
      val t = k.toDouble() / rate
      val env = exp(-t / decayS)
      val v = if (hz != null) sin(2 * PI * hz * t) else rnd.nextGaussian() * 0.5
      out[ix] += (amp * env * v).toFloat()
    }
  }

  // A drum loop: a kick on beats 1 and 3 (louder on 1), a snare on 2 and 4, a click on every beat, a quiet hat on the swung off-beat (2/3 of the
  // way through each beat) when `swing`, each hit up to `jitterMs` early or late, and noise `noise` under everything.
  fun drums(bpm: Double, seconds: Double, swing: Boolean, noise: Double, jitterMs: Double, seed: Long, rate: Int = Beats.RATE, lead: Double = 0.6, firstBar: Int = 0): Song {
    val rnd = Random(seed)
    val out = FloatArray((seconds * rate).toInt())
    val beat = 60 / bpm
    val beats = ArrayList<Double>()
    var i = 0
    while (lead + i * beat < seconds - 0.5) {
      val t = lead + i * beat + (rnd.nextDouble() * 2 - 1) * jitterMs / 1000
      beats += t
      val inBar = (i + firstBar) % 4
      if (inBar == 0 || inBar == 2) burst(out, t, rate, if (inBar == 0) 0.7 else 0.4, 0.09, 55.0, rnd) // kick
      if (inBar % 2 == 1) burst(out, t, rate, 0.3, 0.05, null, rnd) // snare
      burst(out, t, rate, if (inBar == 0) 0.45 else 0.3, 0.012, null, rnd)
      if (swing) burst(out, t + beat * 2 / 3 + (rnd.nextDouble() * 2 - 1) * jitterMs / 1000, rate, 0.12, 0.006, null, rnd)
      i++
    }
    for (k in out.indices) out[k] += (rnd.nextGaussian() * noise).toFloat()
    return Song(out, beats.toDoubleArray(), (4 - firstBar % 4) % 4)
  }

  // Speech-like: syllables of shaped noise and voiced hum at an uneven pace, with pauses.
  fun speech(seconds: Double, seed: Long): FloatArray {
    val rnd = Random(seed)
    val rate = Beats.RATE
    val out = FloatArray((seconds * rate).toInt())
    var t = 0.3
    while (t < seconds - 1) {
      val len = 0.08 + rnd.nextDouble() * 0.3
      val pitch = 110 + rnd.nextDouble() * 120
      val start = (t * rate).toInt()
      val n = (len * rate).toInt()
      for (k in 0 until n) {
        if (start + k >= out.size) break
        val u = k.toDouble() / n
        val shape = sin(PI * u)
        out[start + k] += (0.3 * shape * (sin(2 * PI * pitch * k / rate) + 0.3 * rnd.nextGaussian())).toFloat()
      }
      t += len + if (rnd.nextDouble() < 0.15) 0.4 + rnd.nextDouble() * 0.8 else 0.03 + rnd.nextDouble() * 0.15
    }
    return out
  }

  // Share of `want` beats (away from the ends) that have a found beat within tolS, and share of found beats near a real one.
  private fun matched(found: DoubleArray, want: DoubleArray, tolS: Double): Pair<Double, Double> {
    val inner = want.filter { it > want.first() + 2 && it < want.last() - 2 }
    val hit = inner.count { w -> found.any { abs(it - w) <= tolS } }
    val inside = found.filter { it > want.first() + 2 && it < want.last() - 2 }
    val good = inside.count { f -> want.any { abs(it - f) <= tolS } }
    return hit.toDouble() / inner.size to good.toDouble() / inside.size.coerceAtLeast(1)
  }

  @Test
  fun `P3-1 tempo within 2 percent and 95 percent of beats within 30 ms on click tracks with noise and swing`() {
    for ((k, bpm) in listOf(70.0, 100.0, 128.0, 174.0).withIndex()) {
      for (swing in listOf(false, true)) {
        val song = drums(bpm, 60.0, swing, noise = 0.02, jitterMs = 6.0, seed = 10L + k)
        val g = Beats.analyze(song.samples)!!
        val (recall, precision) = matched(g.beats, song.beats, 0.030)
        val msg = "$bpm bpm swing=$swing: found ${"%.2f".format(g.bpm)} bpm, recall $recall precision $precision, confidence ${g.confidence}"
        assertTrue(msg, abs(g.bpm - bpm) / bpm <= 0.02)
        assertTrue(msg, recall >= 0.95 && precision >= 0.95)
        assertTrue(msg, g.confidence >= 0.5)
      }
    }
  }

  @Test
  fun `P3-2 stand-in drum loops (made in code, not recorded songs) land within 50 ms for 90 percent of beats, with the bar`() {
    // Five loops of different feel: straight and swung, quiet and noisy, a late first bar. No recorded CC0 loops are
    // in the repository (decision 2026-12-03 in docs/handoffs/wave-25.md); the phone check P3-4 covers real songs.
    val loops = listOf(
      drums(84.0, 40.0, swing = true, noise = 0.05, jitterMs = 12.0, seed = 1),
      drums(96.0, 40.0, swing = false, noise = 0.01, jitterMs = 3.0, seed = 2, firstBar = 1),
      drums(118.0, 40.0, swing = true, noise = 0.03, jitterMs = 8.0, seed = 3, firstBar = 2),
      drums(140.0, 40.0, swing = false, noise = 0.08, jitterMs = 5.0, seed = 4, lead = 1.3),
      drums(160.0, 40.0, swing = true, noise = 0.02, jitterMs = 4.0, seed = 5, firstBar = 3),
    )
    for ((i, song) in loops.withIndex()) {
      val g = Beats.analyze(song.samples)!!
      val (recall, precision) = matched(g.beats, song.beats, 0.050)
      val msg = "loop $i: ${"%.2f".format(g.bpm)} bpm, recall $recall precision $precision, downbeat ${g.downbeat}"
      assertTrue(msg, recall >= 0.9 && precision >= 0.9)
      // The bar: a found beat at the found downbeat sits on a real bar start (beat index % 4 == the song's downbeat).
      val first = g.beats[g.downbeat]
      val ix = song.beats.indices.minByOrNull { abs(song.beats[it] - first) }!!
      assertEquals(msg, song.downbeat, ix % 4)
    }
  }

  @Test
  fun `spoken words and noise have no steady beat, so the reel keeps an even pace`() {
    for (seed in 1L..4L) {
      val g = Beats.analyze(speech(40.0, seed))
      assertTrue("speech $seed: ${g?.confidence}", g == null || g.confidence < 0.35)
    }
    val rnd = Random(9)
    val noise = FloatArray(30 * Beats.RATE) { (rnd.nextGaussian() * 0.2).toFloat() }
    val g = Beats.analyze(noise)
    assertTrue("noise: ${g?.confidence}", g == null || g.confidence < 0.35)
  }

  @Test
  fun `silence and very short sounds give no grid`() {
    assertNull(Beats.analyze(FloatArray(20 * Beats.RATE)))
    assertNull(Beats.analyze(drums(120.0, 5.0, false, 0.01, 0.0, 1).samples))
  }

  @Test
  fun `the loudest 30 seconds start where the song gets loud`() {
    val quiet = drums(120.0, 30.0, false, 0.005, 0.0, 1)
    val loud = drums(120.0, 40.0, true, 0.02, 0.0, 2)
    for (k in loud.samples.indices) loud.samples[k] *= 2f
    val song = quiet.samples + loud.samples + quiet.samples
    val g = Beats.analyze(song)!!
    assertTrue("${g.bestStartS}", g.bestStartS >= 29.0 && g.bestStartS <= 41.0)
  }

  @Test
  fun `MonoDown mixes to mono at 11025 Hz from 44100 and 48000, keeps the pitch and stops at the cap`() {
    for (rate in listOf(44_100, 48_000, 22_050)) {
      val seconds = 2
      val pcm = ShortArray(rate * seconds * 2) { i -> val f = i / 2; (sin(2 * PI * 440.0 * f / rate) * 12_000).toInt().toShort() }
      val d = MonoDown(rate, 2)
      d.add(pcm.copyOfRange(0, 3001 * 2)) // in pieces, as a decoder hands them
      d.add(pcm.copyOfRange(3001 * 2, pcm.size))
      val out = d.result()
      assertEquals("$rate", seconds * Beats.RATE.toDouble(), out.size.toDouble(), 3.0)
      var crossings = 0
      for (i in 1 until out.size) if (out[i - 1] < 0 && out[i] >= 0) crossings++
      assertEquals("$rate", 440.0 * seconds, crossings.toDouble(), 3.0)
      val rms = sqrt(out.sumOf { it.toDouble() * it } / out.size)
      assertEquals("$rate", 12_000 / 32_768.0 / sqrt(2.0), rms, 0.02)
    }
    val capped = MonoDown(44_100, 1, maxS = 1.0)
    capped.add(ShortArray(44_100 * 3) { 100 })
    assertEquals(Beats.RATE, capped.result().size)
    assertTrue(capped.full)
  }

  @Test
  fun `the FFT finds a sine in its bin`() {
    val fft = Fft(64)
    val re = DoubleArray(64) { sin(2 * PI * 5 * it / 64) }
    val im = DoubleArray(64)
    fft.transform(re, im)
    val mags = DoubleArray(33) { sqrt(re[it] * re[it] + im[it] * im[it]) }
    assertEquals(32.0, mags[5], 1e-9)
    for (k in mags.indices) if (k != 5) assertEquals(0.0, mags[k], 1e-9)
    val x = DoubleArray(8) { 1.0 }
    val y = DoubleArray(8)
    Fft(8).transform(x, y)
    assertArrayEquals(doubleArrayOf(8.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0), x, 1e-12)
  }
}
