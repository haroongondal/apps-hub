package expo.modules.inflowcore.core

import java.util.Collections

/**
 * "Always this category": the owner's rule for one name ([match] is MoneyTotals.partyKey, their row on the Money tab) or, when [words], for
 * every payment whose name or message holds those words in a row ([match] is WhatFor.phrase). Money out and money in have their own rules.
 */
data class CategoryRule(val match: String, val category: String, val since: Long, val direction: Direction = Direction.OUT, val words: Boolean = false)

/** What a rule is about among the payments already saved: [found] of them, of which [moves] would change category. */
data class RuleReach(val found: Int, val moves: Int)

/** One payment to ask about. [name] is the person as the Money tab shows them, [choices] the buttons in order. */
data class MoneyQuestion(val txn: Txn, val name: String, val choices: List<String>)

/**
 * What a payment is for, when the owner says so once for many. Two ways in: Money's "What was this for?"
 * (docs/superpowers/specs/2026-12-27-inflow-what-was-this-for-design.md), which asks about payments to people the AI could only call "Sent to
 * people", at most three from the last week and never twice; and "Always this category" on a payment, a person's page or the rules page.
 * A payment's category comes from the first of these that has one: the owner's own pick, the rule for its name, the rule with the longest words
 * in it, the AI. A rule sorts the payments since it was made before the AI is asked; older ones move only with a tap that says how many.
 * The rules stay in the encrypted ledger. A payment's category goes where every category goes: Ask AI, the reports, the CSV.
 */
class WhatFor(private val store: LedgerStore) {
  // A payment with no category yet is not asked about: only the AI's "Sent to people" says it went to a person and not a shop.
  fun questions(now: Long): List<MoneyQuestion> =
    store.between(now - WEEK_MS, Long.MAX_VALUE)
      .filter { it.category == Categories.TO_PEOPLE && !it.categorySet && !it.asked && nameOf(it) != null }
      .sortedWith(compareByDescending<Txn> { it.at }.thenByDescending { it.id })
      .take(MAX_QUESTIONS)
      .map { MoneyQuestion(it, MoneyTotals.shownName(it), choices(nameOf(it)!!)) }

  fun answer(txnId: Long, category: String) {
    store.setCategory(txnId, category)
    store.setAsked(txnId)
  }

  /** "Not now": this payment is never asked about again. */
  fun putAway(txnId: Long) = store.setAsked(txnId)

  /** How many other payments to this payment's person a "Yes" sorts too. */
  fun older(txnId: Long): Int = store.get(txnId)?.let { t -> nameOf(t)?.let { unsortedOf(it, t).size } } ?: 0

  /**
   * "Yes": the category of this payment becomes its person's, and the older payments nobody sorted get it too. [told] is how many of those the
   * owner was shown. When that is no longer the number (the AI named another one meanwhile), nothing changes and the new number comes back, so
   * what moves is always what was told. Null once saved.
   */
  fun remember(txnId: Long, told: Int, now: Long): Int? {
    val t = store.get(txnId) ?: return null
    val rule = CategoryRule(nameOf(t) ?: return null, t.category ?: return null, now, t.direction)
    val older = unsortedOf(rule.match, t)
    if (older.size != told) return older.size
    val before = saved(rule)
    if (before != null && before.category != rule.category) settle(before)   // what an earlier rule sorted was not in the number told: it stays
    store.putRule(rule)
    // The answered payment is part of the rule from here on, so Change moves it too.
    (older + t).forEach { sortBy(rule, it) }
    return null
  }

  /** The rule for the person or shop shown under [name], in any spelling of A to Z. */
  fun rule(name: String, direction: Direction = Direction.OUT): CategoryRule? = saved(CategoryRule(MoneyTotals.fold(name), "", 0, direction))

  /** Why this rule cannot be, in plain words, or null when it can. */
  fun problem(rule: CategoryRule): String? = when {
    rule.category !in Categories.forDirection(rule.direction) -> "That category doesn't fit these payments."
    !rule.words && !somebody(rule.match) -> "That name can be anybody's. Use words from the message instead."
    else -> null
  }

  fun reach(rule: CategoryRule): RuleReach = about(rule).let { all -> RuleReach(all.size, all.count { moves(it, rule) }) }

  /**
   * Saves a rule, or its new category. [told] is how many older payments the owner was shown and wants moved; null = "Only from now on", and
   * then those an earlier category of this rule sorted stay for good. When the number is no longer true nothing changes and the new one comes
   * back. Null once saved. A payment sorted by hand never moves.
   */
  fun save(rule: CategoryRule, told: Int?): Int? {
    val older = if (told == null) emptyList() else about(rule).filter { moves(it, rule) }
    if (told != null && older.size != told) return older.size
    val before = saved(rule)
    if (told == null && before != null && before.category != rule.category) settle(before)
    // A payment told late (an email) that was made before a Change is still the rule's, unless the owner said "only from now on".
    store.putRule(if (told != null && before != null) rule.copy(since = minOf(before.since, rule.since)) else rule)
    older.forEach { sortBy(rule, it) }
    return null
  }

  /** No rule any more. What it sorted stays as it is. */
  fun stop(rule: CategoryRule) {
    store.removeRule(rule)
    settle(rule)
  }

  private fun saved(rule: CategoryRule): CategoryRule? = store.rules().firstOrNull { it.words == rule.words && it.match == rule.match && it.direction == rule.direction }

  private fun sortBy(rule: CategoryRule, t: Txn) = store.setCategory(t.id, rule.category, byRule = true, ruleWords = rule.match.takeIf { rule.words })

  /** What the rule sorted counts as sorted by hand from now on, so no later rule moves it. */
  private fun settle(rule: CategoryRule) = store.sortedByRule(rule).forEach { store.setCategory(it.id, it.category) }

  /** The payments a rule is about, those it sorted that are marked as an own transfer since then too. */
  private fun about(rule: CategoryRule): List<Txn> {
    val found = if (!rule.words) store.paidTo(rule.match, rule.direction) else {
      val saying = store.saying(SearchText.likeTerms(rule.match))   // narrows; says() checks whole words
      store.all().filter { !it.own && it.direction == rule.direction && says(it, rule.match) { if (it.id in saying) store.sourceTexts(it.id) else emptyList() } }
    }
    return (found + store.sortedByRule(rule)).distinctBy { it.id }
  }

  private fun moves(t: Txn, rule: CategoryRule): Boolean = t.category != rule.category && (!t.categorySet || (t.byRule && rank(t) <= rank(rule)))

  /** A name goes before any words, longer words before shorter ones. */
  private fun rank(rule: CategoryRule): Int = if (rule.words) rule.match.length else Int.MAX_VALUE
  private fun rank(sorted: Txn): Int = sorted.ruleWords?.length ?: Int.MAX_VALUE

  private fun says(t: Txn, phrase: String, texts: () -> List<String>): Boolean {
    val wanted = AskMoney.words(phrase)
    fun holds(s: String) = Collections.indexOfSubList(AskMoney.words(s), wanted) >= 0
    return listOfNotNull(t.label, t.counterparty).any(::holds) || texts().any(::holds)
  }

  private fun unsortedOf(person: String, but: Txn): List<Txn> = store.paidTo(person, but.direction).filter { it.id != but.id && unsorted(it) }

  /** Nobody gave it a purpose: not the owner, and the AI had none or only knew it went to a person. */
  private fun unsorted(t: Txn): Boolean = !t.categorySet && (t.category == null || t.category == Categories.TO_PEOPLE)

  /** The rules that fit this payment, the first one that counts first. */
  private fun rulesFor(t: Txn, byOwner: Boolean): Sequence<CategoryRule> {
    val rules = store.rules().filter { it.direction == t.direction }
    if (rules.isEmpty() || t.own) return emptySequence()
    val texts by lazy { store.sourceTexts(t.id) }
    fun named(key: String?) = rules.firstOrNull { !it.words && it.match == key }
    val name = nameOf(t)?.let { named(it) ?: if (byOwner) null else named(underBankName(t)) }
    return sequenceOf(name).filterNotNull() +
      rules.filter { it.words }.sortedWith(compareByDescending<CategoryRule> { it.match.length }.thenByDescending { it.since }).asSequence().filter { says(t, it.match) { texts } }
  }

  /** The rule this payment goes to when the owner takes their own pick back. */
  fun ruleOn(txnId: Long): CategoryRule? = store.get(txnId)?.let { rulesFor(it, byOwner = true).firstOrNull() }

  /**
   * Sorts a payment that came in, got a name or a message, or lost its category, when a rule fits it. True when it did. [byOwner]: the owner's
   * own change to this one payment asks for it.
   */
  fun sort(txnId: Long, byOwner: Boolean = false): Boolean {
    val t = store.get(txnId)?.takeUnless { it.categorySet && !it.byRule } ?: return false
    // Since the rule was made the owner's word wins over the AI's. Older payments moved with the tap, as many as it told: a later AI reading adds none.
    val rule = rulesFor(t, byOwner).firstOrNull { (t.at >= it.since || (byOwner && unsorted(t))) && (!t.byRule || rank(it) > rank(t)) } ?: return false
    // The AI will not be asked, so the clean name it gave this person before goes on this payment too: they stay one row on the Money tab.
    if (!rule.words && t.label == null) store.paidTo(rule.match, rule.direction).lastOrNull { it.label != null }?.label?.let { store.setOwnerLabel(txnId, it) }
    sortBy(rule, t)
    return true
  }

  /** The owner gave a payment another name ([before] is how it was). What the first person's rule sorted follows the new person's rule, or keeps its category as a hand choice. */
  fun renamed(before: Txn) {
    val t = store.get(before.id) ?: return
    if (t.byRule && t.ruleWords == null && MoneyTotals.partyKey(t) != MoneyTotals.partyKey(before)) {
      val rule = nameOf(t)?.let { rule(it, t.direction) }
      if (rule != null) sortBy(rule, t) else store.setCategory(t.id, t.category)
    } else {
      sort(t.id, byOwner = true)
    }
  }

  /** [sort] for every payment waiting for the AI, so none a rule has sorted since it was made is sent. */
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
    val person = store.namedUnder(bankName, t.direction).map(MoneyTotals::partyKey).distinct().singleOrNull() ?: return null
    val name = AskMoney.words(person)
    return person.takeIf { name.isNotEmpty() && AskMoney.words(bankName).containsAll(name) }
  }

  private fun choices(person: String): List<String> =
    (listOfNotNull(store.paidTo(person).lastOrNull { it.category != null && it.category != Categories.TO_PEOPLE }?.category) + USUAL).distinct()

  /** The person's or shop's row on the Money tab. Null for an own transfer, and for a name that is nobody's: "Funds transfer", "JAZZCASH MOBILE ACCOUNT". */
  private fun nameOf(t: Txn): String? = if (t.own) null else MoneyTotals.partyKey(t).takeIf(::somebody)

  companion object {
    const val WEEK_MS = 7 * 86_400_000L
    private const val MAX_QUESTIONS = 3
    private const val MIN_WORDS = 3
    private const val MAX_WORDS = 100
    const val TOO_SHORT = "Type 3 to 100 letters or numbers."
    private val USUAL = listOf("Food & dining", "Family", "Rent", "Transport")

    /** False for a name every other payment through the same wallet or bank can have too. */
    fun somebody(name: String): Boolean = name.isNotBlank() && !PlaceholderName.matches(name) && !PlaceholderName.namesNobody(name)

    /** The words of a rule as they are kept and compared; null when there is too little in them to tell payments apart. */
    fun phrase(typed: String): String? = AskMoney.words(typed).joinToString(" ").takeIf { it.length in MIN_WORDS..MAX_WORDS }
  }
}
