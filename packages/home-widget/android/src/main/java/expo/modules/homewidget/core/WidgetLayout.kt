package expo.modules.homewidget.core

/** COLUMN and BUTTONS (a row) hold buttons only; ROW adds the first line beside them; CARD has a title, lines and a button row. */
enum class WidgetShape { COLUMN, BUTTONS, ROW, CARD }

/** How much of the content is drawn at one size. [labels]: names under the button icons. */
data class WidgetPlan(val shape: WidgetShape, val lines: Int, val buttons: Int, val labels: Boolean)

/** Picks the layout for a widget's size in dp. The numbers match the layouts in res/layout (home_widget_*). */
object WidgetLayout {
  const val PAD = 12f
  const val EDGE = 8f          // the smaller padding of a column or a row
  const val BUTTON = 48f
  const val GAP = 8f
  const val TITLE = 24f
  const val LINE = 24f
  const val LABEL = 16f
  const val NAMED = 40f        // a button with its name: this and the name's own height
  const val LABEL_WIDTH = 60f  // room for the longest label, "Repeating", under its icon
  const val ROW_TEXT = 130f
  const val NARROW = 200f      // below this a card line has no room for a text and its detail

  fun plan(width: Float, height: Float, lines: Int, buttons: Int, fontScale: Float = 1f): WidgetPlan {
    val font = maxOf(1f, fontScale)
    val slot = BUTTON + GAP
    fun fit(space: Float, each: Float = slot) = ((space + GAP) / each).toInt().coerceIn(minOf(1, buttons), buttons)

    if (width < 2 * EDGE + 2 * BUTTON + GAP) return WidgetPlan(WidgetShape.COLUMN, 0, fit(height - 2 * EDGE), false)
    if (height < 2 * PAD + (TITLE + LINE) * font + GAP + BUTTON) {
      val beside = width - 2 * EDGE - ROW_TEXT - GAP
      return if (beside >= BUTTON) WidgetPlan(WidgetShape.ROW, minOf(1, lines), fit(beside), false) else WidgetPlan(WidgetShape.BUTTONS, 0, fit(width - 2 * EDGE), false)
    }
    val inside = width - 2 * PAD
    val shown = fit(inside)
    val left = height - 2 * PAD - TITLE * font - GAP
    val named = left - NAMED - LABEL * font
    val each = if (shown == 0) 0f else (inside + GAP) / shown - GAP
    // Labels only when two lines still fit above them, and wider text needs wider buttons.
    val labels = each >= LABEL_WIDTH * font && named >= 2 * LINE * font
    val room = if (labels) named else left - BUTTON
    return WidgetPlan(WidgetShape.CARD, (room / (LINE * font)).toInt().coerceIn(0, lines), shown, labels)
  }
}
