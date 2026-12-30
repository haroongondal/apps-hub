package expo.modules.inflowcore.core

import expo.modules.inflowcore.applink.SiblingPackages
import java.time.Instant
import java.time.ZoneId

/** An open to-do with a due time. [itemId]: the message Inflow made it from, so the words may be someone else's; 0 for one the owner wrote. */
data class JarvisTodo(val id: Long, val text: String, val dueAt: Long, val itemId: Long) {
  val fromMessage get() = itemId != 0L
}

/**
 * The two lists Inflow answers Jarvis (AI hub) with, unless the owner's choice is Off. Rules and examples: packages/autopilot-contract/fixtures/jarvis.json.
 * They are shown on the phone, after AI hub's fingerprint unless the choice is Without, and go to no AI. An empty answer means that Inflow could not answer, so "nothing found" is a row too.
 */
object JarvisShares {
  /** The owner's one choice for both lists. "1" is what On was saved as before there were three, so whoever had it on keeps the fingerprint. */
  const val META = "jarvisReads"
  const val OFF = "off"
  private const val WITHOUT = "without"
  private val SAVED = mapOf("fingerprint" to "1", WITHOUT to "without")

  /** off, fingerprint or without. Nothing saved, or anything unknown, is off. */
  fun choice(meta: String?): String = SAVED.entries.firstOrNull { it.value == meta }?.key ?: OFF

  /** What to save for [choice]; null takes the saved one away. */
  fun metaFor(choice: String): String? = SAVED[choice]

  /** What AI hub asks before the fingerprint, money_total/0/1: answered from the choice alone. Null for any other range, which only the ledger can answer. */
  fun question(from: Long, to: Long, meta: String?): List<Array<Any?>>? =
    if (from == 0L && to == 1L) listOf(arrayOf<Any?>("looked", null, null, null, 0L, 0, 0, if (choice(meta) == WITHOUT) "not_needed" else "needed")) else null

  const val MONEY_PATH = "money_total"
  val MONEY_COLUMNS = arrayOf("kind", "direction", "currency", "category", "amount_minor", "count", "kept_from_ai", "fingerprint")
  const val MONEY_MAX = 200
  val MONEY_OFF = arrayOf<Any?>("off", null, null, null, 0L, 0, 0, null)

  const val COMING_PATH = "coming_up"
  val COMING_COLUMNS = arrayOf("kind", "n", "title", "due_at", "all_day", "from_message", "may_be_paid")
  const val COMING_MAX = 51
  val COMING_OFF = arrayOf<Any?>("off", 0, null, null, 0, 0, 0)

  private const val MAX_TITLE = 200

  fun callerIsAiHub(packages: Array<String>?): Boolean = packages != null && packages.size == 1 && packages[0] == SiblingPackages.AI_HUB

  /** `<from>/<to>` in epoch ms, or null for anything else. */
  fun range(segments: List<String>): Pair<Long, Long>? {
    if (segments.size != 2 || segments.any { s -> s.length !in 1..16 || !s.all { it in '0'..'9' } }) return null
    val (from, to) = segments.map { it.toLong() }
    return if (from < to && to <= NexusShares.MAX_SAFE_LONG) from to to else null
  }

  private class Total(val direction: Direction, val currency: String, val category: String?, val amount: Long, val count: Int, val kept: Boolean)

  /**
   * [txns]: every payment of the range, as the Money tab reads them; MoneyTotals adds them up, so the two can't differ. [sendable]: the ids Ask AI may send.
   * A total with any other payment in it is flagged, because it must never go into a request.
   */
  fun moneyRows(txns: List<Txn>, sendable: Set<Long>): List<Array<Any?>> {
    val totals = txns.groupBy { it.direction to it.category }.flatMap { (key, group) ->
      MoneyTotals.perCurrency(group).map { sum ->
        val amount = if (key.first == Direction.OUT) sum.moneyOut else sum.moneyIn
        Total(key.first, sum.currency, key.second, amount, sum.count, group.any { !it.own && it.currency == sum.currency && it.id !in sendable })
      }
    }.sortedWith(compareBy({ it.direction != Direction.OUT }, { it.currency }, { -it.amount }, { it.category == null }, { it.category }))
    if (totals.size >= MONEY_MAX) return emptyList()   // a cut list would give a wrong sum
    val looked = arrayOf<Any?>("looked", null, null, null, 0L, txns.count { it.own }, 0, null)
    return listOf(looked) + totals.map { arrayOf<Any?>("total", it.direction.name.lowercase(), it.currency, it.category, it.amount, it.count, if (it.kept) 1 else 0, null) }
  }

  val COMING_STATES = setOf(SuggestionState.WAITING, SuggestionState.STARTED, SuggestionState.DONE)

  /**
   * What is still to come of [all] suggestions in [COMING_STATES]. Run closes a bill when it sets the reminder ([reminded]) and a meeting when it goes to the
   * calendar, and both still come. A bill that is closed without a reminder is paid.
   */
  fun stillDue(all: List<Suggestion>, reminded: Set<Long>, now: Long): List<Suggestion> = all.filter { s ->
    val open = when (s.state) {
      SuggestionState.WAITING, SuggestionState.STARTED -> true
      SuggestionState.DONE -> s.kind == SuggestionKind.EVENT || s.id in reminded
      SuggestionState.SKIPPED, SuggestionState.EXPIRED -> false
    }
    open && s.dueAt != null && s.expiresAt > now
  }

  /**
   * The bills of [due] that "Looks paid?" has a payment for. Nothing closes a bill once its reminder is set, so here every state is asked about, not only
   * WAITING. A match can be wrong, so the bill stays in the list.
   */
  fun mayBePaid(due: List<Suggestion>, txns: (from: Long, to: Long) -> List<Txn>, notYetMeta: String?): Set<Long> =
    LooksPaid.hints(due.map { it.copy(state = SuggestionState.WAITING) }, txns, notYetMeta).map { it.suggestionId }.toSet()

  private class Thing(val kind: String, val title: String?, val dueAt: Long, val allDay: Boolean, val fromMessage: Boolean = false, val mayBePaid: Boolean = false)

  /**
   * Bills and meetings without a word of their message, and the owner's to-dos by title, soonest first. A to-do and a bill or meeting of one message
   * and day are one thing: the to-do stays, with the meeting's time and the bill's "may be paid".
   */
  fun comingRows(due: List<Suggestion>, mayBePaid: Set<Long>, todos: List<JarvisTodo>, from: Long, to: Long, zone: ZoneId): List<Array<Any?>> {
    fun day(ms: Long) = Instant.ofEpochMilli(ms).atZone(zone).toLocalDate()
    val same = mutableSetOf<Long>()
    val listed = todos.mapNotNull { t ->
      val title = Briefing.clean(t.text, MAX_TITLE).ifEmpty { null } ?: return@mapNotNull null
      val allDay = TodoReminders.allDay(t.dueAt, zone)
      // A to-do with a time of its own is not the meeting: "send the slides by 10, meeting at 3".
      val twin = due.firstOrNull {
        t.fromMessage && it.itemId == t.itemId && it.dueAt?.let(::day) == day(t.dueAt) &&
          (it.kind == SuggestionKind.BILL || it.kind == SuggestionKind.EVENT && (allDay || it.dueAt == t.dueAt))
      }
      twin?.let { same += it.id }
      val time = twin?.dueAt?.takeIf { allDay && twin.kind == SuggestionKind.EVENT }
      Thing("todo", title, time ?: t.dueAt, allDay && time == null, t.fromMessage, twin?.id in mayBePaid)
    }
    val things = listed + due.filter { it.id !in same }.mapNotNull {
      val dueAt = it.dueAt ?: return@mapNotNull null
      when (it.kind) {
        SuggestionKind.BILL -> Thing("bill", null, dueAt, allDay = true, mayBePaid = it.id in mayBePaid)
        SuggestionKind.EVENT -> Thing("meeting", null, dueAt, allDay = false)
        SuggestionKind.REPLY, SuggestionKind.MONEY -> null
      }
    }
    val inside = things.filter { it.dueAt in from until to }.sortedBy { it.dueAt }
    val looked = arrayOf<Any?>("looked", inside.size, null, null, 0, 0, 0)
    return listOf(looked) + inside.take(COMING_MAX - 1).mapIndexed { i, t -> arrayOf<Any?>(t.kind, i + 1, t.title, t.dueAt, if (t.allDay) 1 else 0, if (t.fromMessage) 1 else 0, if (t.mayBePaid) 1 else 0) }
  }
}
