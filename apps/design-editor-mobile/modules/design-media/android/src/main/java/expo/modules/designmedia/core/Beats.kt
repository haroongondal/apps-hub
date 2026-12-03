package expo.modules.designmedia.core

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.floor
import kotlin.math.ln
import kotlin.math.log2
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sqrt

// A song's beats, found on the phone with no library (reel-redesign.md, section 5.5). The same shape as BeatGrid in
// packages/media-core/src/reel-plan.ts: times are seconds in the song file, `downbeat` is the index (0..3) of the first
// beat that starts a bar, `confidence` 0..1 says how steady the beat is (the reel plans on it only at 0.35 or more),
// and `bestStartS` is where the loudest 30 s begin.
class BeatGrid(val bpm: Double, val beats: DoubleArray, val downbeat: Int, val confidence: Double, val bestStartS: Double)

// Mono at Beats.RATE from interleaved 16-bit PCM at any rate: the channels are averaged, a box filter one input step
// wide takes off what the lower rate cannot hold, and output samples are read between input samples. At most maxS
// seconds are kept; `full` says when the rest of the song can be skipped.
class MonoDown(rateIn: Int, private val channels: Int, maxS: Double = Beats.MAX_S) {
  private val step = rateIn.toDouble() / Beats.RATE
  private val cap = (maxS * Beats.RATE).toInt()
  private var out = FloatArray(min(cap, Beats.RATE * 16))
  private var n = 0
  private var pos = 0.0 // the next output sample's place, in input frames
  private var seen = 0L // input frames read
  private var prev = 0f
  private val width = max(1, ceil(step).toInt())
  private val ring = FloatArray(width)
  private var ringSum = 0.0
  private var ringIx = 0

  init {
    require(rateIn > 0 && channels > 0)
  }

  val full: Boolean get() = n >= cap

  fun add(pcm: ShortArray, count: Int = pcm.size) {
    var i = 0
    while (i + channels <= count && n < cap) {
      var s = 0f
      for (c in 0 until channels) s += pcm[i + c]
      val mono = s / channels / 32768f
      ringSum += mono - ring[ringIx]
      ring[ringIx] = mono
      ringIx = (ringIx + 1) % width
      val smooth = (ringSum / width).toFloat()
      while (pos <= seen && n < cap) {
        put(if (seen == 0L) smooth else prev + (smooth - prev) * (pos - (seen - 1)).toFloat())
        pos += step
      }
      prev = smooth
      seen++
      i += channels
    }
  }

  private fun put(v: Float) {
    if (n == out.size) out = out.copyOf(min(cap, out.size * 2))
    out[n++] = v
  }

  fun result(): FloatArray = out.copyOf(n)
}

object Beats {
  const val RATE = 11_025
  const val WINDOW = 1024
  const val HOP = 256
  const val MAX_S = 180.0
  const val MIN_S = 8.0 // a shorter sound has no beat worth cutting to
  const val MIN_BPM = 60.0
  const val MAX_BPM = 180.0
  const val PRIOR_BPM = 120.0
  const val PRIOR_OCTAVES = 0.9
  const val TIGHTNESS = 100.0
  const val SLOWER = 1.5 // switch to half the tempo when its peak is this much stronger
  const val FASTER = 0.9 // switch to twice the tempo when its peak is at least this share of the found one
  const val BEST_WINDOW_S = 30.0
  const val MAX_BEATS = 600
  const val FPS = RATE.toDouble() / HOP
  const val LOG_GAIN = 1000.0
  const val LOW_HZ = 150.0

  class Envelope(val onset: DoubleArray, val low: DoubleArray, val energy: DoubleArray)

  // Spectral flux per hop (log magnitude, rising part only), over all bins and over the bass bins; the hop's energy.
  // Frame t's window is centred on sample t * HOP, so frame t stands for time t / FPS.
  fun envelope(mono: FloatArray): Envelope {
    val frames = mono.size / HOP + 1
    val fft = Fft(WINDOW)
    val hann = DoubleArray(WINDOW) { 0.5 - 0.5 * cos(2 * PI * it / WINDOW) }
    val bins = WINDOW / 2
    val lowBins = (LOW_HZ * WINDOW / RATE).toInt() + 1
    val re = DoubleArray(WINDOW)
    val im = DoubleArray(WINDOW)
    var prev = DoubleArray(bins + 1)
    var cur = DoubleArray(bins + 1)
    val onset = DoubleArray(frames)
    val low = DoubleArray(frames)
    val energy = DoubleArray(frames)
    val scale = 4.0 / WINDOW // a full-scale sine reads about 1
    for (t in 0 until frames) {
      val start = t * HOP - WINDOW / 2
      for (k in 0 until WINDOW) {
        val ix = start + k
        re[k] = if (ix in mono.indices) mono[ix] * hann[k] else 0.0
        im[k] = 0.0
      }
      fft.transform(re, im)
      var flux = 0.0
      var fluxLow = 0.0
      for (k in 1..bins) {
        cur[k] = ln(1 + LOG_GAIN * scale * sqrt(re[k] * re[k] + im[k] * im[k]))
        val rise = cur[k] - prev[k]
        if (t > 0 && rise > 0) {
          flux += rise
          if (k <= lowBins) fluxLow += rise
        }
      }
      onset[t] = flux
      low[t] = fluxLow
      var e = 0.0
      val from = t * HOP
      for (ix in from until min(mono.size, from + HOP)) e += mono[ix].toDouble() * mono[ix]
      energy[t] = e
      val swap = prev; prev = cur; cur = swap
    }
    return Envelope(clean(onset), clean(low), energy)
  }

  // High-pass (less a 0.4 s running mean), half-wave rectified, and scaled to unit spread.
  fun clean(x: DoubleArray): DoubleArray {
    val half = (0.2 * FPS).roundToInt()
    val prefix = DoubleArray(x.size + 1)
    for (i in x.indices) prefix[i + 1] = prefix[i] + x[i]
    val out = DoubleArray(x.size) { i ->
      val a = max(0, i - half)
      val b = min(x.size, i + half + 1)
      max(0.0, x[i] - (prefix[b] - prefix[a]) / (b - a))
    }
    val mean = out.average()
    val sd = sqrt(out.sumOf { (it - mean) * (it - mean) } / max(1, out.size))
    if (sd > 1e-12) for (i in out.indices) out[i] /= sd
    return out
  }

  // The envelope's autocorrelation, mean removed, as a share of its energy (1 at lag 0).
  fun autocorrelation(env: DoubleArray, maxLag: Int): DoubleArray {
    val mean = env.average()
    val e = DoubleArray(env.size) { env[it] - mean }
    val zero = e.sumOf { it * it }
    return DoubleArray(maxLag + 1) { lag ->
      if (zero <= 0) 0.0 else {
        var s = 0.0
        for (t in 0 until e.size - lag) s += e[t] * e[t + lag]
        s / zero
      }
    }
  }

  private fun lagOf(bpm: Double) = FPS * 60 / bpm
  fun bpmOf(lag: Double) = FPS * 60 / lag

  fun prior(lag: Double): Double {
    val o = log2(bpmOf(lag) / PRIOR_BPM) / PRIOR_OCTAVES
    return exp(-0.5 * o * o)
  }

  // The strongest correlation within one lag of `lag`, read between lags.
  private fun acNear(ac: DoubleArray, lag: Double): Double {
    var best = -1.0
    val lo = max(1, floor(lag).toInt() - 1)
    val hi = min(ac.size - 1, ceil(lag).toInt() + 1)
    for (l in lo..hi) best = max(best, ac[l])
    return best
  }

  // Sub-lag place of a peak: the top of the parabola through it and its neighbours.
  private fun refine(y: DoubleArray, i: Int): Double {
    if (i <= 0 || i >= y.size - 1) return i.toDouble()
    val a = y[i - 1]; val b = y[i]; val c = y[i + 1]
    val d = a - 2 * b + c
    return if (d >= 0) i.toDouble() else i + (0.5 * (a - c) / d).coerceIn(-0.5, 0.5)
  }

  // The beat period in frames and how steady it is (0..1): the autocorrelation peak in 60..180 BPM weighted toward
  // 120 BPM, then settled against the peaks at twice and half that tempo.
  fun tempo(env: DoubleArray): Pair<Double, Double> {
    val lagLo = ceil(lagOf(MAX_BPM)).toInt()
    val lagHi = floor(lagOf(MIN_BPM)).toInt()
    val ac = autocorrelation(env, 2 * lagHi + 2)
    var best = -1
    var bestV = Double.NEGATIVE_INFINITY
    for (l in lagLo..lagHi) {
      if (ac[l] < ac[l - 1] || ac[l] < ac[l + 1]) continue
      val v = ac[l] * prior(l.toDouble())
      if (v > bestV) { bestV = v; best = l }
    }
    if (best < 0) return lagOf(PRIOR_BPM) to 0.0
    var period = refine(ac, best)
    val here = acNear(ac, period)
    if (bpmOf(period * 2) >= MIN_BPM - 1e-9 && acNear(ac, period * 2) >= SLOWER * here) period *= 2
    else if (bpmOf(period / 2) <= MAX_BPM + 1e-9 && acNear(ac, period / 2) >= FASTER * here) period /= 2
    // Steadiness: how far the period's peak stands above the typical correlation between beat lengths.
    val inRange = (lagLo..lagHi).map { ac[it] }.sorted()
    val median = inRange[inRange.size / 2]
    val conf = ((acNear(ac, period) - median) / max(1e-9, 1 - median)).coerceIn(0.0, 1.0)
    return period to conf
  }

  // Dynamic-programming beat tracker (Ellis 2007): each beat is an onset plus the best earlier beat, less a penalty for
  // a gap unlike the period. The weak beats at either end are dropped.
  class Tracked(val frames: IntArray, val local: DoubleArray)

  fun track(env: DoubleArray, period: Double): Tracked {
    val n = env.size
    if (n < 3 || period < 2) return Tracked(IntArray(0), env)
    val p = period.roundToInt()
    val g = DoubleArray(2 * p + 1) { val x = (it - p) * 32.0 / period; exp(-0.5 * x * x) }
    val local = DoubleArray(n) { t ->
      var s = 0.0
      for (k in g.indices) { val ix = t + k - p; if (ix in 0 until n) s += env[ix] * g[k] }
      s
    }
    val thresh = 0.01 * (local.maxOrNull() ?: 0.0)
    val cum = DoubleArray(n)
    val back = IntArray(n) { -1 }
    val lo = (2 * period).roundToInt()
    val hi = max(1, (period / 2).roundToInt())
    var first = true
    for (t in 0 until n) {
      var best = Double.NEGATIVE_INFINITY
      var at = -1
      for (q in t - hi downTo max(0, t - lo)) {
        val l = ln((t - q) / period)
        val s = cum[q] - TIGHTNESS * l * l
        if (s > best) { best = s; at = q }
      }
      cum[t] = if (at >= 0) local[t] + best else local[t]
      if (first && local[t] < thresh) back[t] = -1 else { back[t] = at; first = false }
    }
    // The last beat: the latest peak of the running score that reaches half the typical peak.
    val peaks = (1 until n - 1).filter { cum[it] > cum[it - 1] && cum[it] >= cum[it + 1] }
    if (peaks.isEmpty()) return Tracked(IntArray(0), local)
    val med = peaks.map { cum[it] }.sorted()[peaks.size / 2]
    var t = peaks.last { cum[it] >= 0.5 * med }
    val out = ArrayList<Int>()
    while (t >= 0) { out += t; t = back[t] }
    out.reverse()
    // Trim weak beats at the ends (an intro or a fade with no drums).
    val strength = out.map { local[it] }
    val rms = sqrt(strength.sumOf { it * it } / max(1, strength.size))
    var a = 0
    var b = out.size
    while (a < b && strength[a] < 0.5 * rms) a++
    while (b > a && strength[b - 1] < 0.5 * rms) b--
    return Tracked(out.subList(a, b).toIntArray(), local)
  }

  // Which of the four beats in a bar comes first: the phase whose beats hold the most bass and onset energy.
  fun downbeat(beats: IntArray, env: Envelope): Int {
    if (beats.size < 8) return 0
    val sums = DoubleArray(4)
    val counts = IntArray(4)
    for ((i, b) in beats.withIndex()) {
      var v = 0.0
      for (d in -1..1) { val ix = b + d; if (ix in env.onset.indices) v = max(v, env.low[ix] + 0.5 * env.onset[ix]) }
      sums[i % 4] += v
      counts[i % 4]++
    }
    return (0 until 4).maxByOrNull { if (counts[it] == 0) 0.0 else sums[it] / counts[it] } ?: 0
  }

  // Where the loudest 30 s start, in seconds (0 for a shorter song).
  fun loudestStart(energy: DoubleArray): Double {
    val w = (BEST_WINDOW_S * FPS).roundToInt()
    if (energy.size <= w) return 0.0
    var sum = 0.0
    for (i in 0 until w) sum += energy[i]
    var best = sum
    var at = 0
    for (i in w until energy.size) {
      sum += energy[i] - energy[i - w]
      if (sum > best + 1e-12) { best = sum; at = i - w + 1 }
    }
    return at / FPS
  }

  // Mono samples at RATE (MonoDown) to the song's beat grid, or null when the sound is too short or silent.
  fun analyze(mono: FloatArray): BeatGrid? {
    if (mono.size < MIN_S * RATE) return null
    if (mono.all { abs(it) < 1e-4f }) return null
    val env = envelope(mono)
    val (period, conf) = tempo(env.onset)
    val tracked = track(env.onset, period)
    val frames = tracked.frames.take(MAX_BEATS).toIntArray()
    if (frames.size < 2) return BeatGrid(bpmOf(period), DoubleArray(0), 0, 0.0, loudestStart(env.energy))
    val local = tracked.local
    val times = DoubleArray(frames.size) { (refine(local, frames[it]) / FPS).coerceAtLeast(0.0) }
    // The tempo from the beats themselves: the slope of a straight line through them.
    val n = times.size
    val mi = (n - 1) / 2.0
    val mt = times.average()
    var num = 0.0
    var den = 0.0
    for (i in 0 until n) { num += (i - mi) * (times[i] - mt); den += (i - mi) * (i - mi) }
    val bpm = if (num > 0) 60 / (num / den) else bpmOf(period)
    return BeatGrid(bpm, times, downbeat(frames, env), conf, loudestStart(env.energy))
  }
}
