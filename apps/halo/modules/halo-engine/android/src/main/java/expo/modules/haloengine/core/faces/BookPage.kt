package expo.modules.haloengine.core.faces

import expo.modules.haloengine.core.DrawList
import expo.modules.haloengine.core.Face
import expo.modules.haloengine.core.FaceInput
import expo.modules.haloengine.core.TEXT_ASCENT
import expo.modules.haloengine.core.accent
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
import kotlin.math.max
import kotlin.math.min

/** A page of a book: the weekday as the running head, the time as the chapter title in a large serif, the time again as its first sentence, and the day of the year as the page number. */
class BookPage(private val locale: () -> Locale) : Face {
  constructor() : this(Locale::getDefault)

  override val id = "book-page"
  override val name = "Book page"
  override val supportsSeconds = false

  override fun draw(input: FaceInput, out: DrawList) = with(input) {
    val day = LocalDate.ofEpochDay(epochDay)
    val time = timeText(hour, minute, options.h24)
    val sentence = "It is ${wordTime(hour, minute)}."
    val foot = listOf(day.dayOfYear.toString(), infoLine(date = false)).filter { it.isNotEmpty() }.joinToString("  ·  ")
    val w = min(right - left, bottom - top)
    var page = w * min(1f, 0.86f * max(1f, scale * 0.9f)) // the text block; small makes the type smaller, not the page
    var t = min(w * 0.31f * scale, page / (time.length * 0.56f))
    var s = w * 0.062f * scale.coerceIn(0.85f, 1.1f)
    val total = (if (options.date) 2.2f * s else 0f) + lineHeight(t) + 0.2f * t + lineHeight(s) + 2.2f * s
    val k = min(1f, (bottom - top) / total)
    page *= k; t *= k; s *= k
    var y = blockTop(total * k)
    val x0 = centreX - page / 2f
    val x1 = centreX + page / 2f
    val small = 0.8f * s
    val rule = max(1.5f, 0.03f * s)
    if (options.date) {
      val weekday = day.dayOfWeek.getDisplayName(TextStyle.FULL_STANDALONE, locale())
      out.text(x0, y + TEXT_ASCENT * small, small, weekday, withAlpha(main, 0.75f), DrawList.PLAYFAIR, DrawList.LEFT, fitPx = 0.5f * page)
      out.text(x1, y + TEXT_ASCENT * small, small, dateText.substringAfter(' ', dateText), withAlpha(main, 0.75f), DrawList.PLAYFAIR, DrawList.RIGHT, fitPx = 0.45f * page)
      out.line(x0, y + 1.25f * s, x1, y + 1.25f * s, withAlpha(accent, 0.7f), rule)
      y += 2.2f * s
    }
    out.text(x0, y + TEXT_ASCENT * t, t, time, main, DrawList.PLAYFAIR, DrawList.LEFT, fitPx = page)
    y += lineHeight(t) + 0.2f * t
    out.text(x0, y + TEXT_ASCENT * s, s, sentence, accent, DrawList.PLAYFAIR, DrawList.LEFT, fitPx = page)
    y += lineHeight(s) + 1.2f * s
    out.text(centreX, y + TEXT_ASCENT * small, small, foot, withAlpha(main, 0.65f), DrawList.PLAYFAIR, DrawList.CENTRE, fitPx = page)
  }
}
