package expo.modules.inflowcore.android

import expo.modules.inflowcore.core.AccountTotal
import expo.modules.inflowcore.core.CategoryTotal
import expo.modules.inflowcore.core.PartyTotal
import java.io.File
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** The Money tab's numbers moved from SQL to MoneyTotals so Ask AI can share them: the SQL it had before, kept here, must give the same numbers. */
class MoneyTotalsTest {
  private val db = SqliteDb.open()
  private val month = MadeUpMonth(db)

  @After fun close() = db.close()

  @Test fun theMoneyTabsNumbersAreTheOnesItsSqlGave() {
    val sums = "SUM(CASE direction WHEN 'IN' THEN amount_minor ELSE 0 END), SUM(CASE direction WHEN 'OUT' THEN amount_minor ELSE 0 END), COUNT(*)"
    val accounts = db.rows("SELECT account, currency, $sums FROM txns WHERE own = 0 AND at >= ? AND at < ? GROUP BY account, currency ORDER BY account, currency", month.from, month.to)
      .map { AccountTotal(it[0]!!, it[1]!!, it[2]!!.toLong(), it[3]!!.toLong(), it[4]!!.toInt()) }
    val categories = db.rows(
      "SELECT category, currency, SUM(amount_minor), COUNT(*) FROM txns WHERE own = 0 AND direction = 'OUT' AND category IS NOT NULL AND at >= ? AND at < ? " +
        "GROUP BY category, currency ORDER BY SUM(amount_minor) DESC, category", month.from, month.to,
    ).map { CategoryTotal(it[0]!!, it[1]!!, it[2]!!.toLong(), it[3]!!.toInt()) }
    val party = "COALESCE(label, counterparty, '')"
    val parties = db.rows(
      "SELECT CASE WHEN own = 1 THEN NULL ELSE $party END, own, currency, $sums, MAX(at) FROM txns WHERE at >= ? AND at < ? " +
        "GROUP BY own, CASE WHEN own = 1 THEN '' ELSE lower($party) END, currency ORDER BY SUM(amount_minor) DESC, 1", month.from, month.to,
    ).map { PartyTotal(it[0]?.ifEmpty { null }, it[1] == "1", it[2]!!, it[3]!!.toLong(), it[4]!!.toLong(), it[5]!!.toInt()) }
    val now = month.moneyTab()
    assertEquals(accounts, now.accounts)
    assertEquals(categories, now.categories)
    assertEquals(parties, now.parties)
    assertTrue(now.accounts.sumOf { it.count } > 60 && parties.any { it.own } && parties.any { it.name == null && !it.own })
    assertEquals(1, now.parties.count { it.name.equals("khan store", ignoreCase = true) })   // two spellings, one row
  }

  @Test fun theMoneyTabAndAskAiReadTheSameRowsThroughTheSameFunction() {
    val dir = File("src/main/java/expo/modules/inflowcore/android")
    assertTrue(File(dir, "SqlLedgerStore.kt").readText().contains("fun money(from: Long, to: Long): Map<String, Any> = MoneyTotals.of(between(from, to))"))
    assertTrue(File(dir, "AiRunner.kt").readText().contains("{ from, to -> SqlLedgerStore(store.db).between(from, to + 1) },"))
  }
}
