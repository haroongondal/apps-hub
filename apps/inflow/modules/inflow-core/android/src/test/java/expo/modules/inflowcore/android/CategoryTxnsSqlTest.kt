package expo.modules.inflowcore.android

import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** The payments behind a "Where it went" row, over the made-up month in real SQLite: they are the row's own, so they add up to it. */
class CategoryTxnsSqlTest {
  private val db = SqliteDb.open()
  private val month = MadeUpMonth(db)

  @After fun close() = db.close()

  private fun amounts(category: String?, currency: String): List<Long> =
    SqlLedgerStore.categoryClause(category, currency, month.from, month.to).let { db.rows("SELECT t.amount_minor FROM txns t WHERE ${it.sql}", *it.array) }.map { it[0]!!.toLong() }

  @Test fun everyRowsPaymentsAddUpToTheRow() {
    val tab = month.moneyTab()
    assertTrue(tab.categories.size > 5 && tab.categories.any { it.currency == "USD" })
    for (row in tab.categories) assertEquals("$row", row.total to row.count, amounts(row.category, row.currency).let { it.sum() to it.size })
  }

  @Test fun whatNobodySortedYetIsARowOfItsOwnAndTheRowsAddUpToMoneyOut() {
    val tab = month.moneyTab()
    assertEquals(listOf(Triple("PKR", 61_000L + 62_000L, 2)), tab.unsorted.map { Triple(it.currency, it.moneyOut, it.count) })
    assertEquals(listOf(61_000L, 62_000L), amounts(null, "PKR").sorted())
    assertEquals(emptyList<Long>(), amounts(null, "USD"))
    for (currency in listOf("PKR", "USD")) {
      val out = tab.accounts.filter { it.currency == currency }.sumOf { it.moneyOut }
      assertEquals(currency, out, tab.categories.filter { it.currency == currency }.sumOf { it.total } + tab.unsorted.filter { it.currency == currency }.sumOf { it.moneyOut })
    }
  }
}
