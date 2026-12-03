package expo.modules.designmedia.core

import kotlin.math.max
import kotlin.math.min

// A box blur on ARGB pixels (alpha kept), done on the CPU so the reel needs no second GL pass: three passes look like a
// Gaussian (the title card), one horizontal pass looks like motion (the whip pan's in-between frames).
object Blur {
  fun box(px: IntArray, w: Int, h: Int, rx: Int, ry: Int, passes: Int = 3): IntArray {
    require(px.size == w * h)
    var cur = px.copyOf()
    var tmp = IntArray(px.size)
    repeat(passes) {
      if (rx > 0) { line(cur, tmp, w, h, rx, horizontal = true); val t = cur; cur = tmp; tmp = t }
      if (ry > 0) { line(cur, tmp, w, h, ry, horizontal = false); val t = cur; cur = tmp; tmp = t }
    }
    return cur
  }

  // One running-sum pass along rows or columns; edges repeat the border pixel.
  private fun line(src: IntArray, dst: IntArray, w: Int, h: Int, r: Int, horizontal: Boolean) {
    val len = if (horizontal) w else h
    val count = if (horizontal) h else w
    val n = 2 * r + 1
    for (k in 0 until count) {
      val at = { i: Int -> val j = min(len - 1, max(0, i)); if (horizontal) src[k * w + j] else src[j * w + k] }
      var sr = 0; var sg = 0; var sb = 0
      for (i in -r..r) { val p = at(i); sr += (p shr 16) and 255; sg += (p shr 8) and 255; sb += p and 255 }
      for (i in 0 until len) {
        val o = if (horizontal) k * w + i else i * w + k
        dst[o] = (src[o] and -0x1000000) or ((sr / n) shl 16) or ((sg / n) shl 8) or (sb / n)
        val add = at(i + r + 1); val drop = at(i - r)
        sr += ((add shr 16) and 255) - ((drop shr 16) and 255)
        sg += ((add shr 8) and 255) - ((drop shr 8) and 255)
        sb += (add and 255) - (drop and 255)
      }
    }
  }

  // Darkens RGB by `keep` (0..1), alpha kept.
  fun darken(px: IntArray, keep: Double): IntArray = IntArray(px.size) { i ->
    val p = px[i]
    fun c(v: Int) = (v * keep).toInt().coerceIn(0, 255)
    (p and -0x1000000) or (c((p shr 16) and 255) shl 16) or (c((p shr 8) and 255) shl 8) or c(p and 255)
  }
}

// Holds at most one value: asking for another key drops the one held. The reel's overlays use it so only the bitmap
// of the transition playing now stays in memory.
class OneSlot<K, V> {
  private var key: K? = null
  private var value: V? = null

  @Synchronized fun get(k: K, make: () -> V): V {
    if (key == k) value?.let { return it }
    value = null
    key = k
    return make().also { value = it }
  }

  @Synchronized fun clear() { key = null; value = null }

  @Synchronized fun held(): K? = if (value != null) key else null
}
