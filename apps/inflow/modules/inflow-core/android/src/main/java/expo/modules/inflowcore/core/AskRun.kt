package expo.modules.inflowcore.core

import java.time.ZoneId

/** [sources]: null for an answer that may never go to the AI again: a sum worked out on the phone, or none at all. */
class AskReply(
  val answer: String?, val error: String?, val from: Long = 0, val to: Long = 0, val items: Int = 0, val txns: Int = 0,
  val plan: AskSearch? = null, val sources: AskSources? = null,
)

// R29, R10: the plan and the answer both go to AI hub. Health text is read only through [health], which the caller builds from the owner's Ask switch, so with the switch off none exists.
class AskRun(
  private val ai: TextAi,
  private val spend: (AiReply) -> Unit,
  private val capReached: () -> Boolean,
  private val apps: () -> List<Pair<String, String>>,
  private val items: (plan: AskPlan, pkgs: List<String>) -> List<AskItem>,
  private val txns: (plan: AskPlan) -> List<Txn>,
  private val ledger: (from: Long, to: Long) -> List<Txn>,   // every transaction of the dates, kept from the AI or not: only AskMoney may read it, and no request is made after it
  private val health: (from: Long, to: Long) -> HealthForAsk?,
  private val now: () -> Long,
  private val zone: ZoneId,
  /** Whether all these messages and payments may be sent now. */
  private val sendable: (AskSources) -> Boolean = { false },
) {
  /** [earlier]: the turns of the chat before this question. */
  fun run(question: String, earlier: List<AskTurn> = emptyList()): AskReply = try {
    answer(question, earlier)
  } catch (e: AiError) {
    AskReply(null, e.message?.replace(HubCopy.LATER, "Try again."))
  }

  /** Whether what was made from these may go to the AI again. What saw health numbers needs their switch, which [health] reads, still on. */
  private fun mayGo(from: AskSources): Boolean = (!from.health || health(now(), now()) != null) && sendable(from)

  private fun answer(question: String, turns: List<AskTurn>): AskReply {
    if (capReached()) return AskReply(null, AiRun.CAP_REACHED)
    val t = now()
    // R44: only SMS and email apps are offered to the plan, so WhatsApp and the rest never even appear in a request.
    val eligible = apps()
    // The plan never sees health numbers, so an answer made from them stays out of it.
    val asked = Ask.earlier(turns) { !it.health && mayGo(it) }
    val planReply = ai.complete(Ask.planSystem(), Ask.planUser(question, eligible, t, zone, asked.text))
    spend(planReply)
    val plan = Ask.parsePlan(planReply.text, t, zone)
    val searched = AskSearch(Ask.planJson(plan, zone), asked.sources)
    // A sum is worked out and worded here, from the Money tab's own numbers. The AI only said which one, and never sees the result.
    if (plan.money && (plan.sum || AskMoney.asksForSum(question))) {
      val (answer, counted) = AskMoney.answer(question, plan, ledger(plan.from, plan.to), t, zone, turns.map { it.question })
      return AskReply(answer, null, plan.from, plan.shownTo(t), 0, counted, searched)
    }
    if (capReached()) return AskReply(null, AiRun.CAP_REACHED)
    // A package the plan made up is not an app of ours; if none is left, the whole range is searched.
    val pkgs = plan.pkgs.filter { p -> eligible.any { it.first == p } }
    // P5: words and a sender only narrow the search; when nothing matches them, the newest in the range go instead and the answer is told so.
    val (found, unmatched) = Ask.find(plan) { p -> items(p, pkgs) }
    val money = if (plan.money) txns(plan) else emptyList()
    val h = health(plan.from, plan.to)
    // Looked at again here: the owner may have kept something back while the AI planned.
    val earlier = Ask.earlier(turns, ::mayGo)
    val (sentItems, sentTxns) = Ask.fit(found, money, zone, Ask.MAX_ANSWER_CHARS - earlier.text.length)   // the newest that fit: a bigger request is refused by the provider
    val sent = Ask.answerUser(question, sentItems, sentTxns, t, zone, h, found.size - sentItems.size, money.size - sentTxns.size, unmatched, earlier.text)
    val answer = ai.complete(Ask.answerSystem(h != null), sent)
    spend(answer)
    val text = answer.text.trim()
    if (text.isEmpty()) return AskReply(null, Ask.NO_ANSWER, plan = searched)
    // An amount of an earlier answer is known too, when that answer passed this same check.
    val known = turns.filter { it.reply?.sources?.checked == true }.mapNotNull { earlier.answers[it.id] }
    val passed = AmountCheck.passes(text, (known + Ask.facts(sentItems, sentTxns, h)).joinToString("\n"), plan.money)
    val own = AskSources(sentItems.map { it.id }.toSet(), sentTxns.flatMap { it.items }.toSet(), h != null, checked = plan.money)
    // A payment with no message behind it could not be followed, so an answer made with one is never sent again.
    val sources = if (passed && sentTxns.all { it.items.isNotEmpty() }) own.with(earlier.sources).with(searched.sources) else null
    return AskReply(if (passed) text else Ask.UNCHECKED, null, plan.from, plan.shownTo(t), sentItems.size, sentTxns.size, searched, sources)
  }
}
