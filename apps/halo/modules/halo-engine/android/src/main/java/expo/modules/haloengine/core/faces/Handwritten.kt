package expo.modules.haloengine.core.faces

import expo.modules.haloengine.core.DrawList
import expo.modules.haloengine.core.Face
import expo.modules.haloengine.core.FaceInput
import expo.modules.haloengine.core.TEXT_ASCENT
import expo.modules.haloengine.core.TEXT_DESCENT
import expo.modules.haloengine.core.accent
import expo.modules.haloengine.core.blockTop
import expo.modules.haloengine.core.centreX
import expo.modules.haloengine.core.infoLine
import expo.modules.haloengine.core.lineHeight
import expo.modules.haloengine.core.main
import expo.modules.haloengine.core.scale
import expo.modules.haloengine.core.withAlpha
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin

/** The time as a note someone left: "twenty past", then the hour large, and a pen stroke under it. Always in words and in twelve hours, like the word clock. */
class Handwritten : Face {
  override val id = "handwritten"
  override val name = "Handwritten"
  override val supportsSeconds = false
  private val stroke = FloatArray(2 * 40)

  override fun draw(input: FaceInput, out: DrawList) = with(input) {
    val (phrase, hourWord) = wordParts(hour, minute)
    val (first, second) = if (phrase.isEmpty()) hourWord to "o’clock" else phrase to hourWord
    val info = infoLine()
    val w = min(right - left, bottom - top)
    var big = w * 0.34f * scale
    var small = w * 0.15f * scale
    var s = if (info.isEmpty()) 0f else w * 0.062f * min(scale, 1.1f)
    val (a, b) = if (phrase.isEmpty()) big to small else small to big
    val total = lineHeight(a) + GAP * small + lineHeight(b) + 0.3f * big + if (s > 0f) 0.8f * s + lineHeight(s) else 0f
    val k = min(1f, (bottom - top) / total)
    big *= k; small *= k; s *= k
    val y0 = blockTop(total * k)
    val room = (right - left) * 0.94f
    val x0 = centreX - room / 2f
    // The first line starts at the left, the second ends at the right, as a hand would place them.
    val y1 = y0 + TEXT_ASCENT * a * k
    val y2 = y0 + lineHeight(a) * k + GAP * small + TEXT_ASCENT * b * k
    out.text(x0 + 0.06f * room, y1, a * k, first, if (phrase.isEmpty()) main else accent, DrawList.DANCING_BOLD, DrawList.LEFT, fitPx = 0.9f * room)
    out.text(x0 + 0.94f * room, y2, b * k, second, if (phrase.isEmpty()) accent else main, DrawList.DANCING_BOLD, DrawList.RIGHT, fitPx = 0.9f * room)
    val yy = y2 + TEXT_DESCENT * b * k + 0.16f * big
    val n = stroke.size / 2
    for (i in 0 until n) {
      val f = i / (n - 1f)
      stroke[2 * i] = x0 + room * (0.3f + 0.64f * f)
      stroke[2 * i + 1] = yy - 0.1f * big * sin(f * 3.6f) + 0.06f * big * f
    }
    out.polyline(stroke, n, withAlpha(accent, 0.8f), max(2f, 0.007f * w), 0f, false)
    if (s > 0f) out.text(centreX, y0 + total * k - lineHeight(s) + TEXT_ASCENT * s, s, info, withAlpha(main, 0.75f), DrawList.DANCING_BOLD, DrawList.CENTRE, fitPx = room)
  }

  private companion object {
    const val GAP = 0.22f // between the two lines, in sizes of the small one: tails and tall letters would touch
  }
}
