package expo.modules.homewidget.core

/**
 * One line of the card: [detail] sits at the end (a time, an amount). [target] is what a tap opens; null opens the app.
 * A narrow card shows the text alone, unless [short] stands in for it beside the detail.
 */
data class WidgetLine(val text: String, val detail: String = "", val target: String? = null, val short: String? = null)

/** [icon] is a drawable resource. The first button of a widget is its main one. */
data class WidgetButton(val icon: Int, val label: String, val target: String)

/** What an app wants shown, most useful first; the size decides how much of it is drawn. [empty] stands in for the lines when there are none. */
data class WidgetContent(val title: String, val lines: List<WidgetLine>, val buttons: List<WidgetButton>, val empty: String)
