package expo.modules.inflowcore.core

import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.ZonedDateTime

enum class DigestKind(val title: String) { MORNING("Morning summary"), EVENING("Evening summary") }

/** [lines] are private text (shown only once the phone is unlocked); [publicText] is a count, never a line; [personal] is true when any shown line is about the owner (money, medicine, steps, who is home, to-do titles). */
data class DigestContent(val kind: DigestKind, val title: String, val lines: List<String>, val publicText: String, val personal: Boolean)

/** The 08:00 and 20:00 summary. Reads only through [BriefingInputs], so health reaches it only through the briefing's own gated source. */
object Digest {
  const val META = "digest"
  const val MAX_LINES = 5
  const val MAX_TEXT = 60
  const val LATE_MS = 3 * 3_600_000L
  val MORNING_AT: LocalTime = LocalTime.of(8, 0)
  private val EVENING_AT = LocalTime.of(20, 0)

  /** The next 08:00 or 20:00 strictly after [now] in [zone]. */
  fun nextAt(now: Long, zone: ZoneId): Long {
    val today = Instant.ofEpochMilli(now).atZone(zone).toLocalDate()
    return (0L..2L).flatMap { d -> slots(today.plusDays(d), zone).map { it.second } }.first { it > now }
  }

  /** The slot an alarm that fires at [now] was for: the latest one not after [now], or null when it is more than 3 hours old (too late to post). */
  fun kindAt(now: Long, zone: ZoneId): DigestKind? {
    val today = Instant.ofEpochMilli(now).atZone(zone).toLocalDate()
    val latest = (slots(today.minusDays(1), zone) + slots(today, zone)).filter { it.second <= now }.maxByOrNull { it.second } ?: return null
    return latest.first.takeIf { now - latest.second <= LATE_MS }
  }

  /** Null when there is nothing to say: no notification is posted for an empty summary. */
  fun build(kind: DigestKind, inputs: BriefingInputs, now: Long, zone: ZoneId): DigestContent? {
    val shown = when (kind) {
      DigestKind.MORNING -> morning(Briefing.build(inputs, now, zone), todoLine(inputs, now, zone))
      DigestKind.EVENING -> evening(inputs, now, zone)
    }.map { (text, personal) -> Briefing.clean(text, MAX_TEXT) to personal }.filter { it.first.isNotEmpty() }.take(MAX_LINES)
    if (shown.isEmpty()) return null
    return DigestContent(kind, kind.title, shown.map { it.first }, publicText(kind, shown.size), shown.any { it.second })
  }

  /** What a secure lock screen may show: null (nothing at all) when a shown line is personal, else the count. */
  fun lockScreenText(c: DigestContent): String? = if (c.personal) null else c.publicText

  fun publicText(kind: DigestKind, count: Int): String = "$count ${if (count == 1) "thing" else "things"} ${if (kind == DigestKind.MORNING) "today" else "tonight"}"

  // The briefing lines, with its to-do count swapped for the titles line, which goes right after the bills and meetings.
  private fun morning(lines: List<BriefingLine>, todo: Pair<String, Boolean>?): List<Pair<String, Boolean>> {
    val rest = lines.filter { it.kind != BriefingKind.TODOS.key }.map { it.text to (it.personal == 1) }
    if (todo == null) return rest
    val at = lines.count { it.kind == BriefingKind.BILL.key || it.kind == BriefingKind.EVENT.key }
    return rest.take(at) + todo + rest.drop(at)
  }

  /**
   * One line of the to-dos still open from before today (overdue) and due today, soonest first: "To do: Call the bank, Pay rent and 2 more".
   * The titles are personal, so a summary that shows this line is secret on the lock screen.
   */
  fun todoLine(inputs: BriefingInputs, now: Long, zone: ZoneId): Pair<String, Boolean>? {
    val today = Instant.ofEpochMilli(now).atZone(zone).toLocalDate()
    val titles = inputs.todos(ms(today.plusDays(1), zone)).sortedWith(compareBy({ it.dueAt }, { it.id }))
      .map { Briefing.clean(it.text, MAX_TEXT) }.filter { it.isNotEmpty() }
    if (titles.isEmpty()) return null
    var shown = 0
    var text = TODO_PREFIX + titles.first()
    while (shown + 1 < titles.size) {
      val next = "$text, ${titles[shown + 1]}"
      val left = titles.size - shown - 2
      if ((if (left > 0) next + more(left) else next).length > MAX_TEXT) break
      text = next
      shown++
    }
    val left = titles.size - shown - 1
    return (if (left > 0) TextCut.take(text, MAX_TEXT - more(left).length).trimEnd(' ', ',') + more(left) else text) to true
  }

  private const val TODO_PREFIX = "To do: "

  private fun more(n: Int) = " and $n more"

  // Money out today (not the owner's own transfers) per currency, then the to-dos still open today, then the bills and meetings due tomorrow. No health, no other app's lines.
  private fun evening(inputs: BriefingInputs, now: Long, zone: ZoneId): List<Pair<String, Boolean>> {
    val today = Instant.ofEpochMilli(now).atZone(zone).toLocalDate()
    val dayStart = ms(today, zone)
    val tomorrow = ms(today.plusDays(1), zone)
    val spent = inputs.txns(dayStart, tomorrow)
      .filter { it.direction == Direction.OUT && !it.own }
      .groupBy { it.currency }.mapValues { (_, l) -> l.sumOf { it.amountMinor } }
      .filterValues { it > 0 }.toSortedMap().map { (currency, minor) -> "Spent ${Briefing.money(currency, minor)} today" to (BriefingKind.SPENT.personal == 1) }
    val due = inputs.due()
      .filter { (it.kind == SuggestionKind.BILL || it.kind == SuggestionKind.EVENT) && it.dueAt >= tomorrow && it.dueAt < ms(today.plusDays(2), zone) }
      .sortedWith(compareBy({ it.dueAt }, { it.id })).take(Briefing.MAX_DUE)
      .map { SuggestionTitle.of(it.kind, null, it.dueAt, now, zone) to false }
    return spent + listOfNotNull(todoLine(inputs, now, zone)) + due
  }

  private fun slots(day: LocalDate, zone: ZoneId) =
    listOf(DigestKind.MORNING to ms(day, MORNING_AT, zone), DigestKind.EVENING to ms(day, EVENING_AT, zone))

  private fun ms(day: LocalDate, zone: ZoneId) = day.atStartOfDay(zone).toInstant().toEpochMilli()

  private fun ms(day: LocalDate, at: LocalTime, zone: ZoneId) = ZonedDateTime.of(day, at, zone).toInstant().toEpochMilli()
}
