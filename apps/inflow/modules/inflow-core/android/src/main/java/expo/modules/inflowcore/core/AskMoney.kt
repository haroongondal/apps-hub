package expo.modules.inflowcore.core

import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

enum class AskBy { CATEGORY, NAME, DAY, MONTH, PAYMENT }

/** Which sum the question asks for, as the AI named it. A null [direction] is both ways; the lists and [name] narrow it. It holds no number. */
data class AskTotal(val direction: Direction?, val categories: List<String> = emptyList(), val name: String? = null, val by: AskBy? = null)

/**
 * Ask AI's sums. The AI only says which total is meant (AskPlan.total); the choice is checked here, the numbers are added up on the phone by
 * MoneyTotals, as on the Money tab, and the sentence is written here. The total counts payments that are kept from the AI, so nothing
 * worked out here may ever go into a request.
 */
object AskMoney {
  const val CANT = "Inflow can't work out that total. It can add up money in or money out between two dates, for a category, or for one person or shop named in your question."
  private const val MAX_ROWS = 31
  private const val MAX_PAYMENTS = 5
  private val DAY = DateTimeFormatter.ofPattern("d MMMM yyyy", Locale.ENGLISH)
  private val MONTH = DateTimeFormatter.ofPattern("MMMM yyyy", Locale.ENGLISH)

  /**
   * Questions that need payments added up, counted or compared: never answered from the list the AI sees, which is only part of the payments.
   * Only asked about a question the plan says needs payments; words alone never refuse one about messages or health.
   */
  private val SUM = Regex(
    "\\b(spen[dt]|spending|expenses?|total|altogether|in all|average|most|least|biggest|largest|highest|smallest|lowest|cheapest)\\b" +
      "|\\bhow (many|often)\\b|\\bnumber of\\b|\\bhow much\\b.*\\b(sen[dt]|g[eo]t|g[ia]ven?|pa(y|id)|receiv\\w*|earn\\w*|transfer\\w*|withdr[ae]w\\w*|cost|lend|lent)\\b" +
      "|\\bkitn\\w*\\b.*\\b(kharch|bhej|pais|diy)|کتن.*(خرچ|بھیج|پیس|رقم)",
    RegexOption.IGNORE_CASE,
  )
  private val ONE_PAYMENT = Regex("^\\s*(when|where)\\b|\\b(latest|most recent|last (time|bill|payment|one))\\b", RegexOption.IGNORE_CASE)

  fun asksForSum(question: String): Boolean = SUM.containsMatchIn(question) && !ONE_PAYMENT.containsMatchIn(question)

  /** The plan's "total" field. Null when it names something Inflow has no such total for, so nothing is guessed. */
  fun parse(e: JsonElement?): AskTotal? {
    val o = e as? JsonObject ?: return null
    fun text(k: String) = (o[k] as? JsonPrimitive)?.takeIf { it !is JsonNull && it.isString }?.content?.trim()?.ifEmpty { null }
    val names = when (val c = o["categories"]) {
      null, JsonNull -> emptyList()
      is JsonArray -> c.map { (it as? JsonPrimitive)?.takeIf(JsonPrimitive::isString)?.content ?: return null }
      else -> return null
    }
    val direction = when (text("direction")) {
      "out" -> Direction.OUT
      "in" -> Direction.IN
      "both" -> null
      else -> return null
    }
    // Each half of the list belongs to one direction, so a category asks for that direction and no other.
    val categories = names.map { Categories.canonical(it, direction ?: return null) ?: return null }.distinct()
    val by = text("by")?.let { b -> AskBy.entries.firstOrNull { it.name.equals(b, ignoreCase = true) } ?: return null }
    return AskTotal(direction, categories, text("name"), by)
  }

  /** The answer in Inflow's own words, and how many transactions it counts. [ledger] is every transaction of the plan's dates, as the Money tab reads them; [earlier] the owner's questions before this one. */
  fun answer(question: String, plan: AskPlan, ledger: List<Txn>, now: Long, zone: ZoneId, earlier: List<String> = emptyList()): Pair<String, Int> {
    val total = plan.total ?: return CANT to 0
    // The person or shop must be in the owner's own words, in this question or an earlier one ("how much did I send him?"): a name the AI came up with is not what was asked.
    val asked = total.name
    if (asked != null && (words(asked).isEmpty() || (earlier + question).none { isNamed(it, asked) })) return CANT to 0
    // The question is narrower than any total Inflow has ("on snacks"): the whole month is not the answer.
    if (asked == null && total.categories.isEmpty() && (plan.words != null || plan.sender != null)) return CANT to 0
    val (own, rest) = ledger.partition { it.own }
    val picked = (if (asked == null) rest else named(rest, asked)).filter { total.direction == null || it.direction == total.direction }
    val counted = picked.filter { total.categories.isEmpty() || it.category in total.categories }
    val dates = dates(plan, now, zone)
    val lines = mutableListOf<String>()
    for (d in total.direction?.let(::listOf) ?: listOf(Direction.OUT, Direction.IN)) {
      val rows = counted.filter { it.direction == d }
      val parties = MoneyTotals.of(rows).parties.map { MoneyTotals.fold(it.name ?: "") }.toSet().size
      val whom = asked?.let { (if (d == Direction.OUT) " to " else " from ") + if (parties > 1) "$parties names that match $it" else it } ?: ""
      val what = (if (d == Direction.OUT) "Money out" else "Money in") + whom +
        (if (total.categories.isEmpty()) "" else " for " + total.categories.joinToString(" and "))
      lines += if (rows.isEmpty()) "$what, $dates: none found." else "$what, $dates: ${sums(rows, d)}."
      if (total.by != null) lines += split(rows, d, total.by, zone)
      if (asked != null && total.by != AskBy.NAME && rows.isNotEmpty()) lines += "Names counted: " + partyRows(rows, d).let { r -> cut(r, MAX_ROWS).joinToString(", ") }
    }
    if (total.direction == null) MoneyTotals.perCurrency(counted).forEach { lines += "Net: ${money(it.currency, it.moneyIn - it.moneyOut)}." }
    if (total.categories.isNotEmpty() || total.by == AskBy.CATEGORY) {
      val unsorted = picked.count { it.category == null }
      if (unsorted > 0) lines += if (total.categories.isEmpty()) "${payments(unsorted)} not in a category yet." else "Not counted: ${payments(unsorted)} not in a category yet."
    }
    if (own.isNotEmpty()) lines += "Moves between your own accounts are not counted."
    return lines.joinToString("\n") to counted.size
  }

  /** "PKR 12,345.00 in 15 payments and USD 20.00 in 1 payment": currencies side by side, never added together. */
  private fun sums(rows: List<Txn>, d: Direction): String = MoneyTotals.perCurrency(rows).joinToString(" and ") { "${money(it.currency, if (d == Direction.OUT) it.moneyOut else it.moneyIn)} in ${payments(it.count)}" }

  private fun split(rows: List<Txn>, d: Direction, by: AskBy, zone: ZoneId): List<String> = when (by) {
    AskBy.CATEGORY -> cut(rows.filter { it.category != null }.groupBy { it.category!! }.entries.sortedByDescending { e -> e.value.sumOf { it.amountMinor } }.map { "${it.key}: ${sums(it.value, d)}" }, MAX_ROWS)
    AskBy.NAME -> cut(partyRows(rows, d), MAX_ROWS)
    AskBy.DAY -> cut(rows.sortedByDescending { it.at }.groupBy { DAY.format(date(it.at, zone)) }.map { "${it.key}: ${sums(it.value, d)}" }, MAX_ROWS)
    AskBy.MONTH -> cut(rows.sortedByDescending { it.at }.groupBy { MONTH.format(date(it.at, zone)) }.map { "${it.key}: ${sums(it.value, d)}" }, MAX_ROWS)
    // The biggest of each currency: amounts in two currencies cannot be put in one order.
    AskBy.PAYMENT -> rows.groupBy { it.currency }.values.flatMap { c -> c.sortedByDescending { it.amountMinor }.take(MAX_PAYMENTS) }
      .map { "${MoneyTotals.shownName(it).ifEmpty { ReportFigures.UNKNOWN }}, ${DAY.format(date(it.at, zone))}: ${money(it.currency, it.amountMinor)}" }
  }

  private fun partyRows(rows: List<Txn>, d: Direction): List<String> =
    MoneyTotals.of(rows).parties.map { "${it.name ?: ReportFigures.UNKNOWN}: ${money(it.currency, if (d == Direction.OUT) it.moneyOut else it.moneyIn)} in ${payments(it.count)}" }

  private fun cut(rows: List<String>, max: Int): List<String> = if (rows.size <= max) rows else rows.take(max) + "and ${rows.size - max} more"

  /** Whole Money tab rows only: those named so; when there is none, those whose name only starts so ("Imtiaz" for IMTIAZSTORE). */
  private fun named(rows: List<Txn>, asked: String): List<Txn> =
    rows.filter { isNamed(MoneyTotals.shownName(it), asked) }
      .ifEmpty { joined(asked).let { a -> if (a.length < MIN_START) emptyList() else rows.filter { joined(MoneyTotals.shownName(it)).startsWith(a) } } }

  private const val MIN_START = 5
  private val NOT_WORD = Regex("[^\\p{L}\\p{N}]+")

  fun words(s: String): List<String> = SearchText.normalize(s).split(NOT_WORD).filter { it.isNotEmpty() }

  private fun joined(s: String): String = words(s).joinToString("")

  /** Every word of [asked] is in [text], or some words of [text] in a row spell it without spaces and marks: McDonalds is McDonald's, Foodpanda is Food Panda. Part of a word is not enough. */
  private fun isNamed(text: String, asked: String): Boolean {
    val have = words(text)
    val whole = joined(asked)
    return have.containsAll(words(asked)) || have.indices.any { i -> (i until have.size).any { j -> have.subList(i, j + 1).joinToString("") == whole } }
  }

  private fun payments(n: Int) = "$n ${if (n == 1) "payment" else "payments"}"

  /** As the Money tab writes it: "PKR 12,345.00". */
  fun money(currency: String, minor: Long): String = "$currency " + String.format(Locale.ENGLISH, "%,.2f", TxnFields.main(minor))

  /** "1 to 27 December 2026": the days covered, up to today when the dates run past it. */
  private fun dates(plan: AskPlan, now: Long, zone: ZoneId): String {
    val first = date(plan.from, zone)
    val last = date(if (now in plan.from..plan.to) now else plan.to, zone)
    return when {
      first == last -> DAY.format(first)
      first.year == last.year && first.month == last.month -> "${first.dayOfMonth} to ${DAY.format(last)}"
      else -> "${DAY.format(first)} to ${DAY.format(last)}"
    }
  }

  private fun date(at: Long, zone: ZoneId): LocalDate = Instant.ofEpochMilli(at).atZone(zone).toLocalDate()
}
