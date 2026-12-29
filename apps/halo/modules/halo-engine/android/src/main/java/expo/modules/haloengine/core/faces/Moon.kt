package expo.modules.haloengine.core.faces

import expo.modules.haloengine.core.DrawList
import expo.modules.haloengine.core.Face
import expo.modules.haloengine.core.FaceInput
import expo.modules.haloengine.core.TEXT_ASCENT
import expo.modules.haloengine.core.accent
import expo.modules.haloengine.core.arc
import expo.modules.haloengine.core.blockTop
import expo.modules.haloengine.core.centreX
import expo.modules.haloengine.core.infoLine
import expo.modules.haloengine.core.lineHeight
import expo.modules.haloengine.core.main
import expo.modules.haloengine.core.scale
import expo.modules.haloengine.core.timeText
import expo.modules.haloengine.core.withAlpha
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

/**
 * Tonight's moon as an engraving: thin lines across the lit part, thinner over the dark seas, with a small clock below. Lines and not a filled disc,
 * so it lights half as much and nothing solid stays in one place.
 * shortcut: drawn as seen north of the equator (the phone's place is never read); mirror it if someone in the south asks.
 */
class Moon : Face {
  override val id = "moon"
  override val name = "Moon"
  override val supportsSeconds = false
  private val rim = FloatArray(2 * 120)

  override fun draw(input: FaceInput, out: DrawList) = with(input) {
    val width = right - left
    val time = timeText(hour, minute, options.h24)
    val info = infoLine()
    var r = min(width, bottom - top) * 0.27f * min(scale, 1.2f)
    var t = min(width, bottom - top) * 0.15f * scale
    var s = if (info.isEmpty()) 0f else width * 0.044f * max(scale, 0.9f)
    val total = 2 * r + 0.75f * t + lineHeight(t) + if (s > 0f) 0.5f * s + lineHeight(s) else 0f
    val k = min(1f, (bottom - top) / total)
    r *= k; t *= k; s *= k
    val y0 = blockTop(total * k)
    val cx = centreX
    val cy = y0 + r
    for ((sx, sy, size) in STARS) out.dot(cx + sx * width / 2f, cy + sy * r, max(1.5f, size * r), withAlpha(accent, 0.8f), 0f)
    arc(out, cx, cy, r, 0f, 2 * PI.toFloat(), withAlpha(accent, 0.55f), max(1.5f, 0.012f * r), rim)
    val phase = moonPhase(epochDay, hour, minute)
    // The edge of the shadow: from the right rim (new) over the middle (half) to the left rim (full), and round again.
    val edge = cos(2 * PI * phase).toFloat()
    val step = 2 * r / ROWS
    for (i in 0 until ROWS) {
      val y = (i + 0.5f) * 2f / ROWS - 1f
      val half = sqrt(1f - y * y) * 0.975f
      if (phase < 0.5f) row(out, cx, cy, r, y, half * edge, half, step) else row(out, cx, cy, r, y, -half, -half * edge, step)
    }
    val base = cy + r + 0.75f * t + TEXT_ASCENT * t
    out.text(cx, base, t, time, main, DrawList.JOST, DrawList.CENTRE)
    if (s > 0f) out.text(cx, base + 0.24f * t + 0.5f * s + TEXT_ASCENT * s, s, info, withAlpha(main, 0.75f), DrawList.JOST, DrawList.CENTRE, fitPx = width)
  }

  /** One line of the engraving from a to b (in moon radii), thin where it crosses a sea. */
  private fun FaceInput.row(out: DrawList, cx: Float, cy: Float, r: Float, y: Float, a: Float, b: Float, step: Float) {
    fun line(from: Float, to: Float, lit: Boolean) {
      if (to - from > 0.01f) out.line(cx + from * r, cy + y * r, cx + to * r, cy + y * r, if (lit) main else withAlpha(main, 0.6f), step * if (lit) 0.6f else 0.22f)
    }
    var x = a
    for ((sx, sy, sr) in SEAS) {
      val d = sr * sr - (y - sy) * (y - sy)
      if (d <= 0f) continue
      val from = max(x, sx - sqrt(d))
      val to = min(b, sx + sqrt(d))
      if (to <= from) continue
      line(x, from, true)
      line(from, to, false)
      x = to
    }
    line(x, b, true)
  }

  private companion object {
    const val ROWS = 46
    // x, y and radius in moon radii, left to right.
    val SEAS = listOf(Triple(-0.5f, -0.12f, 0.26f), Triple(-0.12f, -0.5f, 0.2f), Triple(0.02f, 0.5f, 0.17f), Triple(0.3f, -0.18f, 0.24f), Triple(0.62f, 0.22f, 0.15f))
    // x in half widths, y in moon radii, size in moon radii.
    val STARS = listOf(Triple(-0.86f, -0.62f, 0.018f), Triple(-0.72f, 0.72f, 0.012f), Triple(0.8f, -0.86f, 0.014f), Triple(0.9f, 0.3f, 0.02f), Triple(-0.94f, 0.18f, 0.01f), Triple(0.7f, 0.92f, 0.01f))
  }
}

/**
 * 0 = new, 0.25 = first half, 0.5 = full, 0.75 = last half. Counted in mean months from a known new moon (6 January 2000, 18:14 UTC), so it can be
 * up to about 14 hours off, which no one sees in a picture; the phone's own time of day is used as it is.
 */
fun moonPhase(epochDay: Long, hour: Int, minute: Int): Float {
  val days = epochDay + (hour * 60 + minute) / 1440.0 - NEW_MOON
  return ((days / MONTH).mod(1.0)).toFloat()
}

private const val NEW_MOON = 10_962.76
private const val MONTH = 29.530588853
