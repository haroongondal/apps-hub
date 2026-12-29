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
import expo.modules.haloengine.core.two
import expo.modules.haloengine.core.withAlpha
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin

/** Hours over minutes in tall digits bent from one thin line, as wide as the screen: huge, yet most of it is dark. */
class TallLines : Face {
  override val id = "tall-lines"
  override val name = "Tall lines"
  override val supportsSeconds = false
  private val pen = Pen()

  override fun draw(input: FaceInput, out: DrawList) = with(input) {
    val info = infoLine()
    val stroke = 0.028f
    var u = min(right - left, (bottom - top) * 0.8f) * 0.96f // the width both digits share; the size only changes their height
    val tall = 0.72f * scale
    var s = if (info.isEmpty()) 0f else 0.05f * u
    val total = (2 * tall + ROW_GAP + stroke) * u + if (s > 0f) 0.09f * u + lineHeight(s) else 0f
    val k = min(1f, (bottom - top) / total)
    u *= k; s *= k
    val y0 = blockTop(total * k) + stroke * u / 2f
    val w = (1f - GAP - stroke) / 2f * u
    val x0 = centreX - (w + GAP * u / 2f)
    for ((row, text, colour) in listOf(Triple(0, hourText(hour, options.h24), main), Triple(1, two(minute), accent))) {
      val y = y0 + row * (tall + ROW_GAP) * u
      text.forEachIndexed { i, c ->
        val x = if (text.length == 1) centreX - w / 2f else x0 + i * (w + GAP * u)
        pen.digit(out, c - '0', x, y, w, tall * u, colour, stroke * u)
      }
    }
    if (s > 0f) out.text(centreX, y0 + total * k - stroke * u / 2f - lineHeight(s) + TEXT_ASCENT * s, s, info, withAlpha(main, 0.75f), DrawList.JOST, DrawList.CENTRE, fitPx = right - left)
  }

  /** Draws digits as lines and quarter turns in a box of w x h. */
  private class Pen {
    private val xy = FloatArray(2 * 96)
    private var n = 0

    private fun to(x: Float, y: Float) {
      xy[2 * n] = x
      xy[2 * n + 1] = y
      n++
    }

    /** From angle a to b (degrees, 0 = right, 90 = down) around (cx, cy). */
    private fun turn(cx: Float, cy: Float, rx: Float, ry: Float, a: Int, b: Int) {
      for (i in 0..STEPS) {
        val f = (a + (b - a) * i / STEPS.toFloat()) * PI.toFloat() / 180f
        to(cx + rx * cos(f), cy + ry * sin(f))
      }
    }

    private fun end(out: DrawList, colour: Int, px: Float, closed: Boolean = false) {
      out.polyline(xy, n, colour, px, 0f, closed)
      n = 0
    }

    fun digit(out: DrawList, d: Int, x: Float, y: Float, w: Float, h: Float, colour: Int, px: Float) {
      val rx = w / 2f
      val cx = x + rx
      val x1 = x + w
      val y1 = y + h
      val mid = y + h * 0.47f
      val r = min(rx, h * 0.235f) // so that two bowls fit above each other
      when (d) {
        0 -> { turn(cx, y + r, rx, r, 180, 360); turn(cx, y1 - r, rx, r, 0, 180); end(out, colour, px, closed = true) }
        1 -> { to(cx - 0.42f * w, y + 0.36f * w); to(cx + 0.06f * w, y); to(cx + 0.06f * w, y1); end(out, colour, px) }
        2 -> { turn(cx, y + r, rx, r, 180, 360); turn(cx, y + h * 0.36f, rx, r, 0, 40); to(x, y1); to(x1, y1); end(out, colour, px) }
        3 -> {
          turn(cx, y + r, rx, r, 180, 360); turn(cx, mid - r, rx, r, 0, 90); to(cx - 0.12f * w, mid); end(out, colour, px)
          to(cx - 0.12f * w, mid); turn(cx, mid + r, rx, r, 270, 360); turn(cx, y1 - r, rx, r, 0, 180); end(out, colour, px)
        }
        4 -> { to(x + 0.76f * w, y1); to(x + 0.76f * w, y); to(x, y + 0.7f * h); to(x1, y + 0.7f * h); end(out, colour, px) }
        5 -> { to(x1 - 0.04f * w, y); to(x + 0.06f * w, y); to(x + 0.02f * w, mid - 0.02f * h); turn(cx, mid - 0.06f * h + r, rx, r, 215, 360); turn(cx, y1 - r, rx, r, 0, 180); end(out, colour, px) }
        6 -> bowl(out, x, y, w, h, colour, px, turned = false)
        7 -> { to(x, y); to(x1, y); to(x + 0.3f * w, y1); end(out, colour, px) }
        8 -> {
          turn(cx, y + r, rx * 0.92f, r, 180, 360); turn(cx, mid - r, rx * 0.92f, r, 0, 180); end(out, colour, px, closed = true)
          turn(cx, mid + r, rx, r, 180, 360); turn(cx, y1 - r, rx, r, 0, 180); end(out, colour, px, closed = true)
        }
        9 -> bowl(out, x, y, w, h, colour, px, turned = true)
      }
    }

    /** 6, and 9 as the same shape turned half round. */
    private fun bowl(out: DrawList, x: Float, y: Float, w: Float, h: Float, colour: Int, px: Float, turned: Boolean) {
      val rx = w / 2f
      val r = min(rx, h * 0.235f)
      val cx = x + rx
      val top = y + h * 0.38f
      turn(cx, y + r, rx, r, 340, 180)
      turn(cx, y + h - r, rx, r, 180, 0)
      turn(cx, top + r, rx, r, 360, 180)
      if (turned) for (i in 0 until n) { xy[2 * i] = 2 * cx - xy[2 * i]; xy[2 * i + 1] = 2 * y + h - xy[2 * i + 1] }
      end(out, colour, px)
    }
  }

  private companion object {
    const val GAP = 0.13f
    const val ROW_GAP = 0.15f
    const val STEPS = 14
  }
}
