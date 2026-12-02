package expo.modules.inflowcore.core

import kotlin.math.abs

/** A money-out transaction that may have paid a waiting bill. Only a prompt ("Looks paid?"): the owner decides. */
data class PaidHint(val suggestionId: Long, val txnId: Long, val amountMinor: Long, val currency: String, val at: Long)

/**
 * I1: when a waiting bill has a money-out transaction of the same amount within 7 days of its due date (not an own transfer),
 * its card asks "Looks paid?". It never closes a bill by itself: the bill amount is the largest number in the message
 * (SuggestionRules' marked shortcut), so a match can be wrong. Computed when the suggestions are listed, from the ledger;
 * "Not yet" is kept in meta as "suggestionId:txnId" pairs, so nothing in the schema changes.
 */
object LooksPaid {
  const val META = "looksPaidNotYet"
  const val WINDOW_MS = 7 * 86_400_000L
  const val MAX_NOT_YET = 200
  // The bill keeps no currency (its key holds only the largest number in the text): it is taken as rupees.
  const val BILL_CURRENCY = "PKR"

  /** The amount in minor units from a bill's dedupe key ("bill:<minor>:<date>"); null for 0 (no number in the text) or anything else. */
  fun billMinor(dedupeKey: String): Long? {
    val parts = dedupeKey.split(':')
    if (parts.size != 3 || parts[0] != "bill") return null
    return parts[1].toLongOrNull()?.takeIf { it > 0 }
  }

  /** Done from "Looks paid?" moves only a bill that is still waiting. */
  fun canMarkDone(s: Suggestion?): Boolean = s != null && s.kind == SuggestionKind.BILL && s.state == SuggestionState.WAITING

  fun match(bill: Suggestion, txns: List<Txn>, notYet: Set<String>, currency: String = BILL_CURRENCY): Txn? {
    if (bill.kind != SuggestionKind.BILL || bill.state != SuggestionState.WAITING) return null
    val due = bill.dueAt ?: return null
    val minor = billMinor(bill.dedupeKey) ?: return null
    return txns
      .filter { it.direction == Direction.OUT && !it.own && it.currency == currency && it.amountMinor == minor && abs(it.at - due) <= WINDOW_MS && key(bill.id, it.id) !in notYet }
      .minWithOrNull(compareBy({ abs(it.at - due) }, { it.id }))
  }

  /** One hint per waiting bill at most. [txns] reads the ledger for [from, to). */
  fun hints(waiting: List<Suggestion>, txns: (from: Long, to: Long) -> List<Txn>, notYetMeta: String?): List<PaidHint> {
    val notYet = parse(notYetMeta)
    return waiting.filter { it.kind == SuggestionKind.BILL }.mapNotNull { bill ->
      val due = bill.dueAt ?: return@mapNotNull null
      if (billMinor(bill.dedupeKey) == null) return@mapNotNull null
      match(bill, txns(due - WINDOW_MS, due + WINDOW_MS + 1), notYet)?.let { PaidHint(bill.id, it.id, it.amountMinor, it.currency, it.at) }
    }
  }

  fun key(suggestionId: Long, txnId: Long) = "$suggestionId:$txnId"

  fun parse(meta: String?): Set<String> =
    meta.orEmpty().split(',').map { it.trim() }.filter { Regex("^\\d+:\\d+$").matches(it) }.toSet()

  /** The meta after "Not yet" on this pair, or null (nothing to write) when [suggestionId] is not a waiting bill. Pairs of bills no longer waiting are dropped, and at most [MAX_NOT_YET] newest are kept. */
  fun notYet(meta: String?, suggestionId: Long, txnId: Long, waitingBills: Set<Long>): String? {
    if (suggestionId !in waitingBills) return null
    val kept = parse(meta).filter { it.substringBefore(':').toLong() in waitingBills } - key(suggestionId, txnId)
    return (kept + key(suggestionId, txnId)).takeLast(MAX_NOT_YET).joinToString(",")
  }

  fun toMap(h: PaidHint): Map<String, Any?> =
    mapOf("suggestionId" to h.suggestionId, "txnId" to h.txnId, "amountMinor" to h.amountMinor, "currency" to h.currency, "at" to h.at)
}
