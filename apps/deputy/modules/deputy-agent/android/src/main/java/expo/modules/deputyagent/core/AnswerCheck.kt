package expo.modules.deputyagent.core

/**
 * Checks an answer against what Deputy read, before the owner gets it. What was looked at is counted here, never taken from the model.
 * It only ever sends the model back to look again or adds to the summary; it approves nothing. `code` is the run's fence code.
 */
class AnswerCheck(task: String, private val code: String) {
  private val cheapest = CHEAPEST.containsMatchIn(task)
  private val rows = LinkedHashMap<Pair<String, String>, Double>() // app and row label to the row's lowest price
  private val sorted = mutableSetOf<String>() // apps whose list was sorted by price
  private val held = mutableSetOf<String>()
  private var looked = false

  /** A sort was just tapped, so the list on screen may still be the old one. */
  var sorting = false

  /** A screen the model was shown. */
  fun saw(o: Observation) {
    looked = true
    if (!cheapest) return
    for ((i, n) in o.nodes) {
      val price = listOfNotNull(n.text, n.desc, n.childText).flatMap(::prices).minOrNull() ?: continue
      val row = o.context.pkg to (o.clickTarget(i).label ?: n.label.orEmpty())
      rows[row] = minOf(price, rows[row] ?: price)
    }
  }

  /** A step that ran in `pkg`: the label it tapped, or the link it opened. */
  fun did(pkg: String, label: String?) {
    if (!cheapest || label == null || DOWN.containsMatchIn(label)) return
    if (!(if ("://" in label) SORT_LINK.containsMatchIn(label) else label.none(Char::isDigit) && SORT.containsMatchIn(label))) return
    sorted += pkg
    sorting = true
    rows.keys.removeAll { it.first == pkg } // the list starts again from its cheapest
  }

  /** What to tell the model instead of ending the run, or null when the answer may go out. Each reason holds it back once, two at most. */
  fun hold(f: Call.Finish, filledIn: Boolean): String? {
    if (!looked || held.size == 2) return null
    val cheaper = if (cheapest) cheaper(f.summary) else emptyList()
    return when {
      filledIn && held.add("page") -> "Not finished yet: the page filled in after you read it. Read the new screen, then answer from that."
      cheapest && !byPrice() && held.add("sort") -> "Not finished yet: the list isn't sorted by price, so the first rows aren't the cheapest. Sort it by price, low to high, or filter it. " +
        "If the app can't, scroll through more of it. Then finish again."
      cheaper.isNotEmpty() && held.add("cheaper") -> "Not finished yet: these rows you have seen show a lower price. Check whether one of them meets everything the owner asked for, then finish again.\n" +
        TagFence.open("screen", code) + "\n" + cheaper.joinToString("") { TreeDump.esc(it) + "\n" } + TagFence.close("screen", code)
      f.missing != null && held.add("missing") -> "Not finished yet: look once more for what you haven't found. Scroll, or open the page that has it. If it isn't there, finish again."
      else -> null
    }
  }

  /** The summary the owner gets: how much of a list was looked at, and what was not found. */
  fun told(f: Call.Finish): String {
    val count = when (rows.size) {
      0 -> null
      1 -> "Looked at 1 result"
      else -> "Looked at about ${rows.size} results"
    }
    val looked = when {
      !cheapest || !looked -> null
      byPrice() -> count?.let { "$it, sorted by price." }
      else -> listOfNotNull(count?.let { "$it." }, "Deputy didn't sort the list by price, so a cheaper one may be further down.").joinToString(" ")
    }
    val parts = listOfNotNull(f.summary.trim(), looked, f.missing?.let { "Not found: ${it.trim().trimEnd('.')}." })
    return if (parts.size == 1) f.summary else parts.joinToString(" ") { if (it.last() in ".!?") it else "$it." }
  }

  private fun byPrice() = if (rows.isEmpty()) sorted.isNotEmpty() else rows.keys.all { it.first in sorted }

  private fun cheaper(summary: String): List<String> {
    val answer = prices(summary).minOrNull() ?: return emptyList()
    return rows.entries.filter { it.value < answer }.sortedBy { it.value }.take(5).map { it.key.second.take(200) }
  }

  companion object {
    private val CHEAPEST = Regex("(?i)\\b(cheapest|lowest[- ]price\\w*|least expensive|lowest cost|sab se sast[aie]|sasta tareen)\\b|سب سے سست[ایے]|(ال)?[أا]رخص")
    private val SORT = Regex("(?i)\\blow(est)? (price|to high)\\b|\\bcheapest\\b|\\bprice\\b")
    private val DOWN = Regex("(?i)high(est)? (to low|price|first)|(?<![a-z])desc")
    private val SORT_LINK = Regex("(?i)[?&](s|sort|order|sort_?by|order_?by)=[^&]*price")
    // shortcut: prices in Latin digits with a common currency sign; a list without one is not counted.
    private const val CURRENCY = "(?:(?<![a-z])(?:rs|pkr|inr|usd|eur|gbp|aed|sar)(?![a-z])\\.?|[₨$€£₹])"
    private const val AMOUNT = "(\\d[\\d,]*(?:\\.\\d{1,2})?)"
    private val PRICE = Regex("(?i)$CURRENCY\\s?$AMOUNT|$AMOUNT\\s?$CURRENCY(?!\\s?\\d)")

    fun prices(text: String): List<Double> = PRICE.findAll(text).mapNotNull { m -> m.groupValues.drop(1).first { it.isNotEmpty() }.replace(",", "").toDoubleOrNull() }.toList()
  }
}
