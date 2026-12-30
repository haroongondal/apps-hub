package expo.modules.deputyagent.core

import java.io.File
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import kotlinx.serialization.json.put

/** The totals on the broker app's account page as they stood on the screen at [at]: the page's own labels, in the order of [BrokerPage.NAMES], each with its amount. */
data class BrokerReading(val at: Long, val figures: Map<String, String>)

/**
 * Reads that page without any AI. A label and its amount belong together by where they stand: in one row, or the amount directly under the label.
 * A label without exactly one such amount is left out, never guessed, and nothing that can be tapped is looked at: a share's own total stands there.
 */
object BrokerPage {
  /** The same list as in packages/autopilot-contract/fixtures/jarvis-broker.json. */
  val NAMES = listOf(
    "Ledger Balance", "Liquidity Total", "Account Worth", "Free Cash", "Portfolio Holdings", "Total Loss", "Total Profit", "Investment Value", "Current Value", "Realised P/L",
  )
  /** One line of the page, which goes by either name. */
  val LOSS_OR_PROFIT = setOf("Total Loss", "Total Profit")
  // Both on the screen: this is the account page and none of the app's others.
  private val MARKS = listOf("Ledger Balance", "Account Worth")

  // [0-9], not \d: on Android that takes every script's digits.
  private const val NUMBER = "((?:[0-9]{1,3}(?:,[0-9]{2,3})*,[0-9]{3}|[0-9]+)(?:\\.[0-9]+)?)"
  private const val SIGN = "([-\u2212+])?"
  private const val CURRENCY = "(?:PKR|Rs\\.?|\u20A8)"
  private const val PERCENT = "\\(?\\s*$SIGN\\s*[0-9]+(?:\\.[0-9]+)?\\s*%\\s*\\)?"
  private val AMOUNT = Regex("(?i)(\\()?\\s*$SIGN\\s*$CURRENCY?\\s*$SIGN\\s*$NUMBER\\s*(\\))?(?:(?:\\s+|(?=\\())$PERCENT)?")
  private val NEITHER = Regex("(?i)$CURRENCY|$PERCENT") // drawn beside an amount: no part of it, and no word between it and its label

  /**
   * The amount as it stands there, without currency and percent and with a minus for one in brackets; null when it is not clearly one amount, or
   * when its percent fell and it shows no minus itself: then only its colour says that it is a loss.
   */
  fun amount(text: String): String? {
    val (open, before, after, number, close, percent) = AMOUNT.matchEntire(text.replace('\u00A0', ' ').trim())?.destructured ?: return null
    val sign = before + after
    if (open.isEmpty() != close.isEmpty() || sign.length > 1 || sign == "+" && open.isNotEmpty()) return null
    val minus = open.isNotEmpty() || isMinus(sign)
    return if (isMinus(percent) && !minus) null else (if (minus) "-" else "") + number
  }

  private fun isMinus(sign: String) = sign == "-" || sign == "\u2212"

  private class Piece(text: String, val b: Bounds) {
    val amount = amount(text)
    val word = amount == null && !NEITHER.matches(text)
    /** A percent on its own that fell. */
    val fell = !word && amount == null && text.any { isMinus(it.toString()) }
    val name = text.removeSuffix(":").trim().let { t -> NAMES.firstOrNull { it.equals(t, ignoreCase = true) } }
    val x = (b.left + b.right) / 2
    val y = (b.top + b.bottom) / 2

    fun sameRow(o: Piece) = o.y in b.top..b.bottom || y in o.b.top..o.b.bottom
    fun sameColumn(o: Piece) = o.b.left < b.right && b.left < o.b.right
  }

  fun read(obs: Observation, at: Long): BrokerReading? {
    if (obs.context.pkg != DefaultTrust.BROKER || PageCheck.loading(obs)) return null
    val pieces = withoutTappable(obs.all.filter { it.pkg == DefaultTrust.BROKER }).filter { it.visible }
      .mapNotNull { n -> (n.text?.ifBlank { null } ?: n.desc?.ifBlank { null })?.let { Piece(it.trim(), n.bounds) } }
    val labels = pieces.filter { it.name != null }
    if (MARKS.any { m -> labels.none { it.name == m } }) return null
    val words = pieces.filter { it.word }
    val amounts = pieces.filter { it.amount != null }

    val beside = { a: Piece, b: Piece -> a.sameRow(b) && a.x < b.x && words.none { it !== a && it !== b && a.sameRow(it) && it.x > a.x && it.x < b.x } }
    val under = { a: Piece, b: Piece ->
      !a.sameRow(b) && a.sameColumn(b) && a.y < b.y && b.b.top - a.b.bottom <= 2 * (a.b.bottom - a.b.top) &&
        words.none { it !== a && it !== b && (it.sameColumn(a) || it.sameColumn(b)) && !it.sameRow(a) && it.y > a.y && (it.y < b.y || it.sameRow(b)) }
    }
    val found = listOf(beside, under).map { follows -> follows to labels.associateWith { l -> amounts.filter { follows(l, it) } } }
    val taken = found.flatMap { (_, pairs) -> pairs.values.flatten() }
    // An amount that no label has, standing right before one: this page writes the amount first, so every pair made that way is off by one.
    val sound = found.filter { (follows, _) -> amounts.none { a -> a !in taken && labels.any { follows(a, it) } } }.map { it.second }

    // As in amount(), for a percent drawn as an element of its own: it belongs to the amount beside it, and only when there is none to the one above.
    val inRow = { p: Piece -> amounts.filter { beside(it, p) }.maxByOrNull { it.x } ?: amounts.filter { beside(p, it) }.minByOrNull { it.x } }
    val lostSign = { a: Piece -> !a.amount!!.startsWith("-") && pieces.any { p -> p.fell && (inRow(p)?.let { it === a } ?: under(a, p)) } }

    val figures = LinkedHashMap<String, String>()
    for (name in NAMES) {
      val label = labels.singleOrNull { it.name == name } ?: continue
      val amount = sound.flatMap { it.getValue(label) }.singleOrNull()?.takeIf { a -> taken.count { it === a } == 1 && !lostSign(a) } ?: continue
      figures[name] = amount.amount!!
    }
    // More than one such label: one of them can be a share's.
    if (labels.count { it.name in LOSS_OR_PROFIT } > 1) figures.keys.removeAll(LOSS_OR_PROFIT)
    // Nothing but zeros: the page has not filled in, or there is nothing to tell.
    return if (figures.values.any { v -> v.any { it in '1'..'9' } }) BrokerReading(at, figures) else null
  }

  /** Without every element that can be tapped and all that lies in it: each share has a total loss or profit of its own there. */
  private fun withoutTappable(nodes: List<NodeRef>): List<NodeRef> {
    var tappable = Int.MAX_VALUE // the depth of the one that the walk is in
    return nodes.filter { n ->
      if (n.depth <= tappable) tappable = if (n.clickable) n.depth else Int.MAX_VALUE
      n.depth < tappable
    }
  }
}

private const val DAY_MS = 24 * 60 * 60_000L

/** The newest reading and no other, in one file. */
class BrokerStore(private val file: File) {
  fun get(): BrokerReading? = runCatching {
    val o = Json.parseToJsonElement(file.readText()).jsonObject
    val figures = o.getValue("figures").jsonObject.mapValues { (name, v) ->
      v.jsonPrimitive.content.also { require(name in BrokerPage.NAMES && v.jsonPrimitive.isString && BrokerPage.amount(it) == it) }
    }
    require(figures.isNotEmpty())
    BrokerReading(o.getValue("at").jsonPrimitive.long, figures)
  }.getOrNull()

  /** Keeps [new], unless it lacks a line that the last one has: then the page had not filled in. After a day the page itself has changed, and old figures go. */
  fun offer(new: BrokerReading) {
    val last = get()
    if (last != null && new.at - last.at in 0..DAY_MS && !lines(new).containsAll(lines(last))) return
    val part = File(file.path + ".part")
    part.writeText(buildJsonObject { put("at", new.at); put("figures", JsonObject(new.figures.mapValues { JsonPrimitive(it.value) })) }.toString())
    if (!part.renameTo(file)) part.delete() // renamed in one go: Jarvis never reads half a file
  }

  fun clear() {
    file.delete()
  }

  // "Portfolio Holdings" is a heading on the page, so it is never a line that is gone.
  private fun lines(r: BrokerReading) = (r.figures.keys - "Portfolio Holdings").map { if (it in BrokerPage.LOSS_OR_PROFIT) BrokerPage.LOSS_OR_PROFIT.first() else it }.toSet()
}
