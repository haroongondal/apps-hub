package expo.modules.designmedia.core

import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sin

// An in-place radix-2 FFT for the beat finder (Beats.kt). No library: the sizes are small and fixed (1024 points).
class Fft(val size: Int) {
  private val cosT: DoubleArray
  private val sinT: DoubleArray
  private val rev: IntArray

  init {
    require(size >= 2 && size and (size - 1) == 0) { "size must be a power of two" }
    cosT = DoubleArray(size / 2) { cos(-2 * PI * it / size) }
    sinT = DoubleArray(size / 2) { sin(-2 * PI * it / size) }
    val bits = Integer.numberOfTrailingZeros(size)
    rev = IntArray(size) { Integer.reverse(it) ushr (32 - bits) }
  }

  // Forward transform of (re, im), both of length size, in place.
  fun transform(re: DoubleArray, im: DoubleArray) {
    require(re.size == size && im.size == size)
    for (i in 0 until size) {
      val j = rev[i]
      if (j > i) {
        val tr = re[i]; re[i] = re[j]; re[j] = tr
        val ti = im[i]; im[i] = im[j]; im[j] = ti
      }
    }
    var len = 2
    while (len <= size) {
      val half = len / 2
      val step = size / len
      var start = 0
      while (start < size) {
        for (k in 0 until half) {
          val wr = cosT[k * step]
          val wi = sinT[k * step]
          val a = start + k
          val b = a + half
          val xr = re[b] * wr - im[b] * wi
          val xi = re[b] * wi + im[b] * wr
          re[b] = re[a] - xr; im[b] = im[a] - xi
          re[a] += xr; im[a] += xi
        }
        start += len
      }
      len *= 2
    }
  }
}
