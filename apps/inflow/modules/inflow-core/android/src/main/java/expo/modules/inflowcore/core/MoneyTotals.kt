package expo.modules.inflowcore.core

data class AccountTotal(val account: String, val currency: String, val moneyIn: Long, val moneyOut: Long, val count: Int)
data class CategoryTotal(val category: String, val currency: String, val total: Long, val count: Int)

/** A null [name] is "Unknown" on screen, or the one row of own transfers when [own]. */
data class PartyTotal(val name: String?, val own: Boolean, val currency: String, val moneyIn: Long, val moneyOut: Long, val count: Int)
/** [unsorted]: money out nobody has sorted yet, so it and [categories] add up to all money out. */
data class MoneySummary(val accounts: List<AccountTotal>, val categories: List<CategoryTotal>, val parties: List<PartyTotal>, val unsorted: List<CurrencyTotal>)

/** Money in and out of one currency, own transfers left out. */
data class CurrencyTotal(val currency: String, val moneyIn: Long, val moneyOut: Long, val count: Int)

/**
 * The one place the Money tab's numbers are added up; Ask AI's totals come from here too, so the two can never differ.
 * Own transfers are left out of everything but their own row, and currencies are never added together. Minor units.
 */
object MoneyTotals {
  fun of(txns: List<Txn>): MoneySummary {
    val rest = txns.filter { !it.own }
    val accounts = rest.groupBy { it.account to it.currency }.map { (k, ts) -> AccountTotal(k.first, k.second, sum(ts, Direction.IN), sum(ts, Direction.OUT), ts.size) }
      .sortedWith(compareBy({ it.account }, { it.currency }))
    // Money out only.
    val (sorted, waiting) = rest.filter { it.direction == Direction.OUT }.partition { it.category != null }
    val unsorted = waiting.groupBy { it.currency }.map { (c, ts) -> CurrencyTotal(c, 0, sum(ts, Direction.OUT), ts.size) }
    val categories = sorted.groupBy { it.category!! to it.currency }
      .map { (k, ts) -> CategoryTotal(k.first, k.second, sum(ts, Direction.OUT), ts.size) }.sortedWith(compareBy({ -it.total }, { it.category }))
    // The name shown is the spelling of the newest row.
    val parties = txns.groupBy { Triple(it.own, if (it.own) "" else partyKey(it), it.currency) }.map { (k, ts) ->
      PartyTotal(if (k.first) null else partyName(ts), k.first, k.third, sum(ts, Direction.IN), sum(ts, Direction.OUT), ts.size)
    }.sortedWith(compareBy({ -(it.moneyIn + it.moneyOut) }, { it.name ?: "" }))
    return MoneySummary(accounts, categories, parties, unsorted)
  }

  /** One total per currency, the biggest first (the Money tab's month overview). */
  fun perCurrency(txns: List<Txn>): List<CurrencyTotal> =
    of(txns).accounts.groupBy { it.currency }.map { (c, a) -> CurrencyTotal(c, a.sumOf { it.moneyIn }, a.sumOf { it.moneyOut }, a.sumOf { it.count }) }
      .sortedByDescending { it.moneyIn + it.moneyOut }

  /** The name a person or shop is shown under: the clean name, else the bank's text. */
  fun shownName(t: Txn): String = t.label ?: t.counterparty ?: ""

  /** Folds A to Z only, as SQLite's lower() does in SqlLedgerStore.PARTY_KEY_T, which lists the same person's transactions. */
  fun partyKey(t: Txn): String = fold(shownName(t))

  fun fold(name: String): String = name.map { if (it in 'A'..'Z') it + 32 else it }.joinToString("")

  fun partyName(sameParty: List<Txn>): String? = shownName(sameParty.maxWith(compareBy({ it.at }, { it.id }))).ifEmpty { null }

  private fun sum(txns: List<Txn>, direction: Direction): Long = txns.filter { it.direction == direction }.sumOf { it.amountMinor }
}
