package expo.modules.inflowcore.android

import expo.modules.inflowcore.core.Direction
import expo.modules.inflowcore.core.JarvisShares
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Jarvis's two lists over the made-up month in real SQLite: the totals are the Money tab's, and the kept-from-AI flag follows Ask AI's own rule. */
class JarvisShareSqlTest {
  private val db = SqliteDb.open()
  private val month = MadeUpMonth(db)

  @After fun close() = db.close()

  private fun sendable() = LedgerSql.sendableIds(month.from, month.to).let { db.ids(it.sql, *it.array) }.toSet()
  private data class Row(val direction: Any?, val currency: Any?, val category: Any?, val amount: Long, val count: Int, val kept: Any?)
  private fun rows() = JarvisShares.moneyRows(month.between(month.from, month.to), sendable()).drop(1).map { Row(it[1], it[2], it[3], it[4] as Long, it[5] as Int, it[6]) }

  @Test fun everyTotalIsTheMoneyTabsRow() {
    val tab = month.moneyTab()
    val rows = rows()
    val out = rows.filter { it.direction == "out" }
    assertEquals(tab.categories.map { listOf(it.currency, it.category, it.total, it.count) }.toSet(), out.filter { it.category != null }.map { listOf(it.currency, it.category, it.amount, it.count) }.toSet())
    assertEquals(tab.unsorted.map { listOf(it.currency, it.moneyOut, it.count) }, out.filter { it.category == null }.map { listOf(it.currency, it.amount, it.count) })
    for (currency in listOf("PKR", "USD")) {
      val accounts = tab.accounts.filter { it.currency == currency }
      assertEquals("$currency out", accounts.sumOf { it.moneyOut }, out.filter { it.currency == currency }.sumOf { it.amount })
      assertEquals("$currency in", accounts.sumOf { it.moneyIn }, rows.filter { it.direction == "in" && it.currency == currency }.sumOf { it.amount })
      assertEquals("$currency payments", accounts.sumOf { it.count }, rows.filter { it.currency == currency }.sumOf { it.count })
    }
    assertEquals("the owner's own moves", 2, JarvisShares.moneyRows(month.between(month.from, month.to), sendable())[0][5])
  }

  @Test fun aTotalIsFlaggedWhenAskAiWouldLeaveOneOfItsPaymentsOut() {
    val asked = month.askTxns(month.from, month.to - 1, 10_000).map { it.id }.toSet()
    assertEquals("the same payments Ask AI may send", asked, sendable())
    val all = month.between(month.from, month.to).filter { !it.own }
    for (r in rows()) {
      val mine = all.filter { (if (it.direction == Direction.IN) "in" else "out") == r.direction && it.currency == r.currency && it.category == r.category }
      assertEquals("$r", if (mine.any { it.id !in asked }) 1 else 0, r.kept)
    }
    assertEquals(setOf("Food & dining", "Sent to people", "Groceries"), rows().filter { it.kept == 1 }.map { it.category }.toSet())
    month.pay("2026-12-13T10:00", 5_000, "Book Nook", "Shopping")
    assertEquals(0, rows().single { it.category == "Shopping" }.kept)
    month.alsoPushed()
    assertEquals("the bank's app told it too", 1, rows().single { it.category == "Shopping" }.kept)
  }

  @Test fun todosDueInTheRangeWithWhichOnesCameFromAMessage() {
    val from = 1_000L
    val to = 2_000L
    month.sms("2026-12-10T10:00", "Please bring the papers")
    val item = db.ids("SELECT MAX(id) FROM items").single()
    db.exec("INSERT INTO items(id, hash, pkg, app_label, text, posted_at, captured_at, search, otp_expires_at) VALUES (90001, 'otp', 'x', 'App', 'code', 1, 1, '', 5)")
    fun todo(itemId: Long, text: String, due: Long?, done: Int = 0) = db.exec("INSERT INTO todos(item_id, text, due_at, done) VALUES (?, ?, ?, ?)", itemId, text, due, done)
    todo(0, "Mine", 1_500)
    todo(item, "Bring the papers", 1_200)
    todo(0, "On the first moment", from)
    todo(0, "On the last moment", to)
    todo(0, "Before", from - 1)
    todo(0, "No day", null)
    todo(0, "Done", 1_500, done = 1)
    todo(90001, "From a code that ran out", 1_500)
    todo(77_777, "Its message is gone", 1_500)
    val q = SqlItemStore.jarvisTodosSql(from, to, 10)
    assertEquals(listOf(listOf("On the first moment", "1000", "0"), listOf("Bring the papers", "1200", "$item"), listOf("Mine", "1500", "0")), db.rows(q.sql, *q.array).map { it.drop(1) })
  }

  @Test fun noAmountOrTitleOfHealthIsNamedInTheSql() {
    for (sql in listOf(SqlItemStore.jarvisTodosSql(1, 2, 3).sql, LedgerSql.sendableIds(1, 2).sql)) for (word in listOf("medicine", "health", "journal", "dose")) assertFalse(sql.contains(word))
    assertTrue(LedgerSql.sendableIds(1, 2).args == listOf<Any?>(1L, 2L))
  }
}
