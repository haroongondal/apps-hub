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
import java.time.LocalDate
import java.time.format.TextStyle
import java.util.Locale
import kotlin.math.PI
import kotlin.math.max
import kotlin.math.min

/** The whole month under the time, Monday first: days gone by are faint, today is ringed. The month is always shown; the Date switch adds nothing here. */
class MonthPage(private val locale: () -> Locale) : Face {
  constructor() : this(Locale::getDefault)

  override val id = "month"
  override val name = "Month"
  override val supportsSeconds = false
  private val ring = FloatArray(2 * 48)

  override fun draw(input: FaceInput, out: DrawList) = with(input) {
    val day = LocalDate.ofEpochDay(epochDay)
    val time = timeText(hour, minute, options.h24)
    val info = infoLine(date = false)
    val shift = day.withDayOfMonth(1).dayOfWeek.value - 1 // empty places before the 1st
    val rows = (shift + day.lengthOfMonth() + 6) / 7
    val w = min(right - left, bottom - top)
    var cell = min(w * 0.122f * scale, w / 7f)
    var t = w * 0.24f * min(scale, 1.1f)
    var s = if (info.isEmpty()) 0f else max(0.4f * cell, 0.038f * w)
    val total = lineHeight(t) + 1.35f * cell + (rows + 1) * ROW * cell + if (s > 0f) 0.4f * cell + lineHeight(s) else 0f
    val k = min(1f, (bottom - top) / total)
    cell *= k; t *= k; s *= k
    val y0 = blockTop(total * k)
    val x0 = centreX - 3 * cell // the middle of the first column
    out.text(centreX, y0 + TEXT_ASCENT * t, t, time, main, DrawList.JOST, DrawList.CENTRE)
    var y = y0 + lineHeight(t) + 0.85f * cell
    val month = day.month.getDisplayName(TextStyle.FULL_STANDALONE, locale()).replaceFirstChar { it.titlecase(locale()) }
    out.text(x0 - 0.3f * cell, y, 0.52f * cell, month, accent, DrawList.JOST_BOLD, DrawList.LEFT, fitPx = 5 * cell)
    y += 0.5f * cell
    val size = 0.44f * cell
    fun put(col: Int, row: Int, text: String, colour: Int, font: Int) =
      out.text(x0 + col * cell, y + (row + 0.5f) * ROW * cell + 0.35f * size, size, text, colour, font, DrawList.CENTRE)
    for (i in 0 until 7) put(i, 0, "MTWTFSS"[i].toString(), withAlpha(accent, 0.7f), DrawList.JOST)
    for (d in 1..day.lengthOfMonth()) {
      val at = shift + d - 1
      val today = d == day.dayOfMonth
      put(at % 7, 1 + at / 7, d.toString(), if (today) accent else withAlpha(main, if (d < day.dayOfMonth) 0.5f else 0.9f), if (today) DrawList.JOST_BOLD else DrawList.JOST)
      if (today) arc(out, x0 + at % 7 * cell, y + (1.5f + at / 7) * ROW * cell, 0.42f * cell, 0f, 2 * PI.toFloat(), accent, max(2f, 0.04f * cell), ring)
    }
    if (s > 0f) out.text(centreX, y0 + total * k - lineHeight(s) + TEXT_ASCENT * s, s, info, withAlpha(main, 0.75f), DrawList.JOST, DrawList.CENTRE, fitPx = right - left)
  }

  private companion object {
    const val ROW = 0.92f // row height in cells
  }
}
