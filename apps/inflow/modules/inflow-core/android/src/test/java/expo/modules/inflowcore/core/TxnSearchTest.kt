package expo.modules.inflowcore.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class TxnSearchTest {
  private fun hit(query: String, label: String? = "K-Electric", counterparty: String? = "KE BILL PAYMENT", account: String = "Alfalah 2310", category: String? = "Bills & utilities", amount: Long = 805_050, currency: String = "PKR") =
    TxnSearch.matches(TxnSearch.terms(query), label, counterparty, account, category, amount, currency)

  @Test fun matchesTheNameTheBankTextTheAccountAndTheCategory() {
    assertTrue(hit("k-electric"))
    assertTrue(hit("KE bill"))
    assertTrue(hit("alfalah"))
    assertTrue(hit("2310"))
    assertTrue(hit("utilities"))
    assertTrue(hit("electric alfalah"))   // every word, each anywhere
    assertFalse(hit("electric meezan"))
    assertFalse(hit("netflix"))
  }

  @Test fun aNumberMatchesTheAmountInWholeUnitsOrExactly() {
    assertTrue(hit("8050"))
    assertTrue(hit("8,050"))
    assertTrue(hit("Rs 8,050"))
    assertTrue(hit("8050.5"))
    assertTrue(hit("8050.50"))
    assertFalse(hit("8050.49"))
    assertFalse(hit("8000"))
    assertTrue(hit("pkr 8050"))
    assertTrue(hit("۸۰۵۰"))   // Urdu digits
  }

  @Test fun urduAndArabicLettersFoldToTheSameName() {
    assertTrue(hit("علی", label = "علي كريانہ", counterparty = null))
    assertTrue(hit("کریانہ", label = "علي كريانہ", counterparty = null))
    assertTrue(hit("عَلی", label = "علی کریانہ", counterparty = null))
  }

  @Test fun aNamelessTransactionStillMatchesItsAccountAndAmount() {
    assertTrue(hit("2310 8050", label = null, counterparty = null, category = null))
  }

  @Test fun termsDropRsAndAreCapped() {
    assertEquals(listOf("ke"), TxnSearch.terms("  Rs  KE "))
    assertEquals(8, TxnSearch.terms("a b c d e f g h i j").size)
    assertTrue(TxnSearch.terms("Rs").isEmpty())
  }

  // Source pin (the SQL itself was checked with sqlite3): message search reads the owner's names and the AI summary live, one bound pattern each.
  @Test fun messageSearchAlsoMatchesRenamedContactsAndAiSummaries() {
    val store = java.io.File("src/main/java/expo/modules/inflowcore/android/SqlItemStore.kt").also { assertTrue(it.absolutePath, it.isFile) }.readText()
    val branch = store.substringAfter("\"search\" -> {").substringBefore("\n      }")
    assertTrue(branch, branch.contains("where += SEARCH_WORD") && branch.contains("repeat(SEARCH_WORD_ARGS) { args += term }"))
    val word = store.substringAfter("internal val SEARCH_WORD = ").substringBefore("internal const val SEARCH_WORD_ARGS")
    for (column in listOf("i.search", "folded(\"n.name\")", "folded(\"r.summary\")", "cn.sender_key = i.conversation_key AND ${'$'}{folded(\"cn.name\")}")) assertTrue(column, word.contains(column))
    assertEquals(4, Regex("LIKE \\?").findAll(word).count())
    assertTrue(store.contains("internal const val SEARCH_WORD_ARGS = 4"))
  }
}
