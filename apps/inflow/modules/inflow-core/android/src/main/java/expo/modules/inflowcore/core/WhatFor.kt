package expo.modules.inflowcore.core

/** The category the owner asked Inflow to keep using for one person ([person] is MoneyTotals.partyKey, their row on the Money tab), and since when. */
data class PersonRule(val person: String, val category: String, val since: Long)

/** One payment to ask about. [name] is the person as the Money tab shows them, [choices] the buttons in order. */
data class MoneyQuestion(val txn: Txn, val name: String, val choices: List<String>)

/**
 * Money's "What was this for?" (docs/superpowers/specs/2026-12-27-inflow-what-was-this-for-design.md). It asks about payments to people the AI could
 * only call "Sent to people", at most three from the last week and never twice. An answer changes the payment's category and nothing else about it.
 * After a "Yes" the person is remembered: their next payments, and the older ones nobody sorted, get that category here, before the AI is asked.
 * Who is remembered, and as what, stays in the encrypted ledger. A payment's category goes where every category goes: Ask AI, the reports, the CSV.
 */
class WhatFor(private val store: LedgerStore) {
  // A payment with no category yet is not asked about: only the AI's "Sent to people" says it went to a person and not a shop.
  fun questions(now: Long): List<MoneyQuestion> =
    store.between(now - WEEK_MS, Long.MAX_VALUE)
      .filter { it.category == Categories.TO_PEOPLE && !it.categorySet && !it.asked && personOf(it) != null }
      .sortedWith(compareByDescending<Txn> { it.at }.thenByDescending { it.id })
      .take(MAX_QUESTIONS)
      .map { MoneyQuestion(it, MoneyTotals.shownName(it), choices(personOf(it)!!)) }

  fun answer(txnId: Long, category: String) {
    store.setCategory(txnId, category)
    store.setAsked(txnId)
  }

  /** "Not now": this payment is never asked about again. */
  fun putAway(txnId: Long) = store.setAsked(txnId)

  /** How many other payments to this payment's person a "Yes" sorts too. */
  fun older(txnId: Long): Int = store.get(txnId)?.let(::personOf)?.let { unsortedOf(it, txnId).size } ?: 0

  /**
   * "Yes": the category of this payment becomes its person's, and the older payments nobody sorted get it too. [told] is how many of those the
   * owner was shown. When that is no longer the number (the AI named another one meanwhile), nothing changes and the new number comes back, so
   * what moves is always what was told. Null once saved.
   */
  fun remember(txnId: Long, told: Int, now: Long): Int? {
    val t = store.get(txnId) ?: return null
    val category = t.category ?: return null
    val person = personOf(t) ?: return null
    val older = unsortedOf(person, txnId)
    if (older.size != told) return older.size
    if (rule(person)?.category != category) settle(person)   // what an earlier rule sorted was not in the number told: it stays
    store.putRule(PersonRule(person, category, now))
    // The answered payment is part of the rule from here on, so Change moves it too.
    (older.map { it.id } + txnId).forEach { store.setCategory(it, category, byRule = true) }
    return null
  }

  /** The rule for the person shown under [name], in any spelling of A to Z. */
  fun rule(name: String): PersonRule? = MoneyTotals.fold(name).let { key -> store.rules().firstOrNull { it.person == key } }

  /** Another category from now on. The payments the rule sorted move with it, so a wrong Yes is put right in one tap; the ones sorted by hand stay. */
  fun change(name: String, category: String) {
    val rule = rule(name) ?: return
    store.putRule(rule.copy(category = category))
    store.sortedByRule(rule.person).forEach { store.setCategory(it.id, category, byRule = true) }
  }

  /** No rule any more. What it sorted stays as it is. */
  fun stop(name: String) {
    val rule = rule(name) ?: return
    store.removeRule(rule.person)
    settle(rule.person)
  }

  /** What the person's rule sorted counts as sorted by hand from now on, so no later rule moves it. */
  private fun settle(person: String) = store.sortedByRule(person).forEach { store.setCategory(it.id, it.category) }

  private fun unsortedOf(person: String, except: Long): List<Txn> = store.paidTo(person).filter { it.id != except && unsorted(it) }

  /** Nobody gave it a purpose: not the owner, and the AI had none or only knew it went to a person. */
  private fun unsorted(t: Txn): Boolean = !t.categorySet && (t.category == null || t.category == Categories.TO_PEOPLE)

  /**
   * Sorts a payment that came in, got a name or lost its category, when its person is remembered. True when it did. [byOwner]: the owner's own
   * change to this one payment asks for it.
   */
  fun sort(txnId: Long, byOwner: Boolean = false): Boolean {
    val rules = store.rules().associateBy { it.person }
    if (rules.isEmpty()) return false
    val t = store.get(txnId)?.takeUnless { it.categorySet } ?: return false
    val person = personOf(t) ?: return false
    val rule = rules[person] ?: rules[if (byOwner) null else underBankName(t)] ?: return false
    // Since the Yes the owner's word wins over the AI's. Older payments moved with the Yes, as many as it told: a later AI reading adds none.
    if (t.at < rule.since && !(byOwner && unsorted(t))) return false
    // The AI will not be asked, so the clean name it gave this person before goes on this payment too: they stay one row on the Money tab.
    if (t.label == null) store.paidTo(rule.person).lastOrNull { it.label != null }?.label?.let { store.setOwnerLabel(txnId, it) }
    store.setCategory(txnId, rule.category, byRule = true)
    return true
  }

  /** The owner gave a payment another name ([before] is how it was). What the first person's rule sorted follows the new person's rule, or keeps its category as a hand choice. */
  fun renamed(before: Txn) {
    val t = store.get(before.id) ?: return
    if (t.byRule && MoneyTotals.partyKey(t) != MoneyTotals.partyKey(before)) {
      val rule = personOf(t)?.let(::rule)
      store.setCategory(t.id, rule?.category ?: t.category, byRule = rule != null)
    } else {
      sort(t.id, byOwner = true)
    }
  }

  /** [sort] for every payment waiting for the AI, so none made to a remembered person since the Yes is sent. */
  fun sortWaiting() {
    if (store.rules().isNotEmpty()) store.uncategorized(Int.MAX_VALUE).forEach { sort(it.id) }
  }

  /**
   * A payment that just came in has only the bank's spelling, which may not be the clean name its person is remembered under. It is theirs only when
   * every named payment under that spelling is one person and the spelling holds every word of their name: "MOBILE ACCOUNT", or a name the bank cut
   * short, can be anybody, so the AI is asked as before.
   */
  private fun underBankName(t: Txn): String? {
    val bankName = t.counterparty?.takeIf { t.label == null } ?: return null
    val person = store.namedUnder(bankName).map(MoneyTotals::partyKey).distinct().singleOrNull() ?: return null
    val name = AskMoney.words(person)
    return person.takeIf { name.isNotEmpty() && AskMoney.words(bankName).containsAll(name) }
  }

  private fun choices(person: String): List<String> =
    (listOfNotNull(store.paidTo(person).lastOrNull { it.category != null && it.category != Categories.TO_PEOPLE }?.category) + USUAL).distinct()

  /** The person's row on the Money tab. Null for money in, an own transfer, and a name that is nobody's: "Funds transfer", "JAZZCASH MOBILE ACCOUNT". */
  private fun personOf(t: Txn): String? =
    if (t.direction != Direction.OUT || t.own) null else MoneyTotals.partyKey(t).takeUnless { it.isBlank() || PlaceholderName.matches(it) || PlaceholderName.namesNobody(it) }

  companion object {
    const val WEEK_MS = 7 * 86_400_000L
    private const val MAX_QUESTIONS = 3
    private val USUAL = listOf("Food & dining", "Family", "Rent", "Transport")
  }
}
