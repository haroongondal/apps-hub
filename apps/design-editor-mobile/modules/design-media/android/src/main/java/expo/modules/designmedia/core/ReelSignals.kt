package expo.modules.designmedia.core

import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

// Pixel signals from a small thumbnail (at most 256 px on the long side) that tell a receipt, a page, a screenshot or a
// meme from a photo of people or places (docs/design-editor/reel-redesign.md, section 4.1). Pure maths on ARGB pixels;
// the numbers go only to the reel picker on the phone (PixelSignals in packages/media-core/src/reel-score.ts).
data class PixelSignals(val paper: Double, val colour: Double, val edges: Double, val rhythm: Double, val flat: Double)

object ReelSignals {
  const val PAPER_LUMA = 0.78 // near white
  const val PAPER_CHROMA = 0.12 // and unsaturated
  const val EDGE_CUT = 0.35 // Sobel magnitude on 0..1 luma (the largest possible is 4)
  const val FLAT_COLOURS = 8

  fun of(argb: IntArray, w: Int, h: Int): PixelSignals {
    require(w > 0 && h > 0 && argb.size >= w * h) { "pixels" }
    val n = w * h
    val luma = DoubleArray(n)
    var paper = 0
    var rgSum = 0.0; var ybSum = 0.0; var rgSq = 0.0; var ybSq = 0.0
    val counts = IntArray(4096)
    for (i in 0 until n) {
      val p = argb[i]
      val r = (p shr 16) and 0xff
      val g = (p shr 8) and 0xff
      val b = p and 0xff
      val y = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255.0
      luma[i] = y
      val chroma = (max(r, max(g, b)) - min(r, min(g, b))) / 255.0
      if (y >= PAPER_LUMA && chroma <= PAPER_CHROMA) paper++
      val rg = (r - g).toDouble()
      val yb = 0.5 * (r + g) - b
      rgSum += rg; ybSum += yb; rgSq += rg * rg; ybSq += yb * yb
      counts[((r shr 4) shl 8) or ((g shr 4) shl 4) or (b shr 4)]++
    }
    val rgMean = rgSum / n; val ybMean = ybSum / n
    val rgVar = max(0.0, rgSq / n - rgMean * rgMean); val ybVar = max(0.0, ybSq / n - ybMean * ybMean)
    val colour = sqrt(rgVar + ybVar) + 0.3 * sqrt(rgMean * rgMean + ybMean * ybMean)
    val flat = counts.sortedDescending().take(FLAT_COLOURS).sum().toDouble() / n
    return PixelSignals(paper.toDouble() / n, colour, edges(luma, w, h), rhythm(luma, w, h), flat)
  }

  // The picture inside black bars baked in around it (a video frame or a screenshot saved as a photo), as shares of the
  // whole; null when there are none. Bars come in pairs of one size, so a photo that is only dark at one end has none.
  fun picture(argb: IntArray, w: Int, h: Int): FaceBox? {
    fun black(p: Int) = max((p shr 16) and 0xff, max((p shr 8) and 0xff, p and 0xff)) <= 24
    fun rowIsBar(y: Int) = (0 until w).count { !black(argb[y * w + it]) } <= w / 50
    fun columnIsBar(x: Int) = (0 until h).count { !black(argb[it * w + x]) } <= h / 50
    fun pair(first: Int, last: Int, size: Int) = min(first, last) * 100 >= size * 3 && abs(first - last) <= max(2, size / 50)
    val top = (0 until h).takeWhile(::rowIsBar).size
    if (top == h) return null
    val bottom = (h - 1 downTo 0).takeWhile(::rowIsBar).size
    val left = (0 until w).takeWhile(::columnIsBar).size
    val right = (w - 1 downTo 0).takeWhile(::columnIsBar).size
    // One pixel more on each side, because the thumbnail blurs the edge of a bar into the picture.
    val (y0, y1) = if (pair(top, bottom, h)) top + 1 to h - bottom - 1 else 0 to h
    val (x0, x1) = if (pair(left, right, w)) left + 1 to w - right - 1 else 0 to w
    if ((y0 == 0 && x0 == 0) || (x1 - x0) * 5 < w || (y1 - y0) * 5 < h) return null
    return FaceBox(x0.toDouble() / w, y0.toDouble() / h, (x1 - x0).toDouble() / w, (y1 - y0).toDouble() / h)
  }

  // Share of inner pixels with a strong Sobel edge.
  fun edges(luma: DoubleArray, w: Int, h: Int): Double {
    if (w < 3 || h < 3) return 0.0
    var strong = 0
    for (y in 1 until h - 1) for (x in 1 until w - 1) {
      fun at(dx: Int, dy: Int) = luma[(y + dy) * w + x + dx]
      val gx = at(1, -1) + 2 * at(1, 0) + at(1, 1) - at(-1, -1) - 2 * at(-1, 0) - at(-1, 1)
      val gy = at(-1, 1) + 2 * at(0, 1) + at(1, 1) - at(-1, -1) - 2 * at(0, -1) - at(1, -1)
      if (sqrt(gx * gx + gy * gy) >= EDGE_CUT) strong++
    }
    return strong.toDouble() / ((w - 2) * (h - 2))
  }

  // How strongly the rows' darkness repeats, as lines of text do: the highest normalised autocorrelation of the
  // detrended row profile at a lag of 3 rows to a quarter of the height, 0 when the rows do not vary.
  fun rhythm(luma: DoubleArray, w: Int, h: Int): Double {
    if (h < 16) return 0.0
    val rows = DoubleArray(h) { y -> var s = 0.0; for (x in 0 until w) s += 1 - luma[y * w + x]; s / w }
    // Remove the slow trend (a 9-row moving mean), so shading and gradients do not count as rhythm.
    val k = 4
    val d = DoubleArray(h) { y ->
      var s = 0.0; var c = 0
      for (j in max(0, y - k)..min(h - 1, y + k)) { s += rows[j]; c++ }
      rows[y] - s / c
    }
    val e0 = d.sumOf { it * it }
    if (e0 < 1e-6 * h) return 0.0
    var best = 0.0
    for (lag in 3..max(3, h / 4)) {
      var s = 0.0
      for (y in 0 until h - lag) s += d[y] * d[y + lag]
      best = max(best, s / e0 * h / (h - lag))
    }
    return best.coerceIn(0.0, 1.0)
  }

  // The size of a phone screen, either way round (a screenshot keeps the screen's exact size).
  fun screenSized(w: Int, h: Int, screenW: Int, screenH: Int): Boolean =
    screenW > 0 && screenH > 0 && ((w == screenW && h == screenH) || (w == screenH && h == screenW))

  // Variance of a 3x3 Laplacian on luma, the sharpness measure Clean up keeps, for a photo the index has not reached.
  fun laplacian(luma: DoubleArray, w: Int, h: Int): Double {
    if (w < 3 || h < 3) return 0.0
    var s = 0.0; var sq = 0.0; var n = 0
    for (y in 1 until h - 1) for (x in 1 until w - 1) {
      val i = y * w + x
      val v = (4 * luma[i] - luma[i - 1] - luma[i + 1] - luma[i - w] - luma[i + w]) * 255
      s += v; sq += v * v; n++
    }
    val m = s / n
    return abs(sq / n - m * m)
  }
}
