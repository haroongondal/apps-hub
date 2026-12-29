package expo.modules.haloengine.core.faces

import expo.modules.haloengine.core.DrawList
import expo.modules.haloengine.core.Face
import expo.modules.haloengine.core.FaceInput
import expo.modules.haloengine.core.TEXT_ASCENT
import expo.modules.haloengine.core.accent
import expo.modules.haloengine.core.blockTop
import expo.modules.haloengine.core.centreX
import expo.modules.haloengine.core.hourText
import expo.modules.haloengine.core.infoLine
import expo.modules.haloengine.core.lineHeight
import expo.modules.haloengine.core.main
import expo.modules.haloengine.core.scale
import expo.modules.haloengine.core.timeText
import expo.modules.haloengine.core.withAlpha
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.asin
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin

/** The curved scale of an old radio, tuned to now: hours are the stations, the scale turns behind a needle that stays in the middle, and the time stands below. */
class RadioDial : Face {
  override val id = "radio-dial"
  override val name = "Radio dial"
  override val supportsSeconds = false

  override fun draw(input: FaceInput, out: DrawList) = with(input) {
    val time = timeText(hour, minute, options.h24)
    val info = infoLine()
    var w = min(right - left, (bottom - top) * 0.9f)
    var t = w * 0.26f * scale
    var s = if (info.isEmpty()) 0f else 0.05f * w * scale.coerceIn(0.85f, 1.1f)
    val dial = 0.52f // height of the scale and needle, in w
    val total = dial * w + lineHeight(t) + if (s > 0f) 0.6f * s + lineHeight(s) else 0f
    val k = min(1f, (bottom - top) / total)
    w *= k; t *= k; s *= k
    val y0 = blockTop(total * k)
    val cx = centreX
    val r = RADIUS * w
    val cy = y0 + 0.13f * w + r // the outer ends of the ticks touch this circle; the numbers stand above it
    val now = hour * 60 + minute
    val reach = asin(0.47f / RADIUS) // where the scale meets the sides
    val first = Math.floorDiv(now - 180, 5) * 5
    for (m in first..now + 180 step 5) {
      val a = (m - now) / 60f * HOUR
      if (abs(a) > reach) continue
      val fade = (1f - abs(a) / reach * 0.6f)
      val whole = Math.floorMod(m, 60) == 0
      val length = if (whole) 0.12f else if (Math.floorMod(m, 15) == 0) 0.075f else 0.045f
      val x = cx + r * sin(a); val y = cy - r * cos(a)
      out.line(x, y, x - length * w * sin(a), y + length * w * cos(a), withAlpha(main, fade * if (whole) 1f else 0.7f), max(1.5f, w * if (whole) 0.009f else 0.005f))
      if (whole && abs(a) < reach * 0.93f) {
        val size = 0.075f * w
        out.text(cx + (r + 0.075f * w) * sin(a), cy - (r + 0.075f * w) * cos(a) + 0.35f * size, size, hourText(Math.floorMod(m, 1440) / 60, options.h24), withAlpha(main, fade), DrawList.JOST_BOLD, DrawList.CENTRE)
      }
    }
    out.line(cx, y0 + 0.1f * w, cx, y0 + 0.42f * w, accent, max(2f, 0.012f * w))
    out.dot(cx, y0 + 0.42f * w, 0.022f * w, accent, 0f)
    out.text(cx, y0 + dial * w + TEXT_ASCENT * t, t, time, main, DrawList.JOST, DrawList.CENTRE, fitPx = right - left)
    if (s > 0f) out.text(cx, y0 + total * k - lineHeight(s) + TEXT_ASCENT * s, s, info, withAlpha(main, 0.75f), DrawList.JOST, DrawList.CENTRE, fitPx = right - left)
  }

  private companion object {
    const val RADIUS = 0.78f
    const val HOUR = 0.36f // turn of the scale per hour, in radians
  }
}
