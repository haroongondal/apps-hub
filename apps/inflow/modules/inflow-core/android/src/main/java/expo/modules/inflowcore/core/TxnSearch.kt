package expo.modules.inflowcore.core

/**
 * P17: the search box on Money > All. Every word must match the transaction's name (the clean name or the bank's text), its
 * account label, its category or currency, or its amount. Words are folded like SearchText (Urdu and Arabic letters, case) and
 * Urdu or Arabic digits count as ASCII. A word that is a number ("8000", "8,000", "1500.50") also matches the amount: whole units
 * when it has no decimals (8000 finds 8,000.00 and 8,000.50), else the exact amount. "Rs" alone is not a word to match.
 */
object TxnSearch {
  private const val MAX_TERMS = 8
  private val SPACES = Regex("\\s+")
  private val NUMBER = Regex("^\\d+(\\.\\d{1,2})?$")
  private val CURRENCY_WORDS = setOf("rs", "rs.")

  fun terms(query: String): List<String> =
    SearchText.normalize(Digits.ascii(query)).split(SPACES).filter { it.isNotEmpty() && it !in CURRENCY_WORDS }.take(MAX_TERMS)

  fun matches(terms: List<String>, label: String?, counterparty: String?, account: String, category: String?, amountMinor: Long, currency: String): Boolean {
    val text = listOfNotNull(label, counterparty, account, category, currency).joinToString(" ") { SearchText.normalize(Digits.ascii(it)) }
    return terms.all { term -> term in text || amount(term, amountMinor) }
  }

  private fun amount(term: String, amountMinor: Long): Boolean {
    val n = term.replace(",", "")
    if (!NUMBER.matches(n) || n.length > 15) return false
    val dot = n.indexOf('.')
    if (dot < 0) return amountMinor / 100 == n.toLong()
    return amountMinor == n.substring(0, dot).toLong() * 100 + n.substring(dot + 1).padEnd(2, '0').toLong()
  }
}
