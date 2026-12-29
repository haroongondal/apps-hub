package expo.modules.inflowcore.android

import java.io.File
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** The stock tables' own statements over real SQLite: what is read, which payments leave the totals, and that every step can be taken back. */
class StockSqlTest {
  private val db = SqliteDb.open()

  @After fun close() = db.close()

  private val broker = "com.google.android.gm:example broker"
  private fun item(id: Long, sender: String = broker, pkg: String = "com.google.android.gm", email: Boolean = true, otp: Long? = null, at: Long = id * 1000) = db.exec(
    "INSERT INTO items(id, hash, pkg, app_label, sender, sender_key, text, posted_at, captured_at, search, email_hash, otp_expires_at) VALUES (?, ?, ?, 'Gmail', 'Example Broker', ?, ?, ?, ?, '', ?, ?)",
    id, "h$id", pkg, sender, "m$id", at, at, if (email) "e$id" else null, otp,
  )
  private fun txn(id: Long, vararg items: Long, byAi: Long = 1, own: Long = 0, ownSet: Long = 0) {
    db.exec("INSERT INTO txns(id, direction, amount_minor, currency, account, at, own, own_set, by_ai) VALUES (?, 'OUT', 100, 'PKR', 'Other account', 0, ?, ?, ?)", id, own, ownSet, byAi)
    for (i in items) db.exec("INSERT INTO txn_sources(txn_id, item_id, channel, at) VALUES (?, ?, 'EMAIL', 0)", id, i)
  }
  private fun mark(sender: String = broker) = db.exec(StockSql.MARK, sender, 5L)
  private fun unread(since: Long = 0) = StockSql.unread(since, 50).let { db.ids(it.sql, *it.array) }
  private fun toTakeOut() = db.ids(StockSql.PAYMENTS, broker, broker)

  @Test fun onlyWholeMessagesOfAMarkedSenderThatMayGoToTheAiAreRead() {
    item(1); item(2); item(3)
    assertEquals("nothing before the owner marks a sender", emptyList<Long>(), unread())
    mark()
    item(4, sender = "com.google.android.gm:somebody else")
    item(5, email = false)                     // only the notification: a few words of the email
    item(6, otp = 99_999_999)
    item(7, at = 10)                           // before AI was first turned on
    assertEquals(listOf(3L, 2L, 1L), unread(since = 500))
    db.exec(StockSql.READ, 3L, 0L)
    db.exec(StockSql.FAILED, 2L)
    assertEquals("one failure is tried again", listOf(2L, 1L), unread(since = 500))
    db.exec(StockSql.FAILED, 2L)
    assertEquals(listOf(1L), unread(since = 500))
    db.exec("INSERT INTO ai_blocks VALUES (?)", "sender:$broker")
    assertEquals("kept from the AI wins over the mark", emptyList<Long>(), unread(since = 500))
  }

  @Test fun onlyPaymentsTheAiAloneMadeFromTheseMessagesAreOfferedToLeaveTheTotals() {
    item(1); item(2); item(3); item(4); item(5); item(6, sender = "num:8079", pkg = "com.google.android.apps.messaging")
    txn(1, 1)
    txn(2, 2, byAi = 0)          // the bank's own numbers
    txn(3, 3, ownSet = 1)        // the owner said it is no own transfer
    txn(4, 4, own = 1)
    txn(5, 5, 6)                 // the bank's SMS tells it too
    txn(6)                       // no message left
    assertEquals(listOf(1L), toTakeOut())
  }

  @Test fun takingOutAndPuttingBackLeavesThePaymentAsItWas() {
    item(1); item(2)
    txn(1, 1); txn(2, 2)
    val before = db.rows("SELECT * FROM txns ORDER BY id")
    for (id in toTakeOut()) { db.exec(StockSql.TAKE_OUT, id); db.exec(StockSql.TAKEN, id, broker) }
    assertEquals(listOf(1L, 2L), db.ids("SELECT id FROM txns WHERE own = 1 AND own_set = 1 ORDER BY id"))
    db.exec("UPDATE txns SET own = 0, own_set = 1 WHERE id = 2")   // the owner put one back by hand meanwhile: that stays theirs
    db.exec(StockSql.PUT_BACK, broker)
    db.exec(StockSql.FORGET_TAKEN, broker)
    assertEquals(before[0], db.rows("SELECT * FROM txns WHERE id = 1").single())
    assertEquals(listOf<String?>("0", "1"), db.rows("SELECT own, own_set FROM txns WHERE id = 2").single())
    assertEquals(emptyList<Long>(), db.ids("SELECT txn_id FROM stock_moved"))
  }

  @Test fun aMonthShowsItsEventsAndTheMessagesInflowWasNotSureOf() {
    mark()
    item(1, at = 1_000); item(2, at = 2_000); item(3, at = 9_000); item(4, at = 2_500); item(5, at = 2_600)
    for (i in 1L..3L) { db.exec(StockSql.ADD, i, "BUY", "EXTX", "1500", "12.435", 1_870_025L, "PKR"); db.exec(StockSql.READ, i, 0L) }
    db.exec(StockSql.READ, 4L, 1L)
    db.exec(StockSql.FAILED, 5L); db.exec(StockSql.FAILED, 5L)
    assertEquals(listOf("2", "1"), db.rows(StockSql.EVENTS, 1_000L, 9_000L).map { it[1] })
    assertEquals(listOf("5", "4"), db.rows(StockSql.UNSURE, 1_000L, 9_000L).map { it[0] })
    // The owner stops: this sender's entries go, the messages stay.
    db.exec(StockSql.FORGET_EVENTS, broker); db.exec(StockSql.FORGET_READS, broker); db.exec(StockSql.UNMARK, broker)
    assertEquals(listOf(0L, 0L, 0L, 5L), listOf("stock_events", "stock_reads", "stock_senders", "items").map { db.ids("SELECT COUNT(*) FROM $it").single() })
  }

  // A sender marked by mistake: what the AI named as money in its messages meanwhile is kept, so Stop can count it. Nothing is read again.
  @Test fun moneyIsKeptAsideOnlyForAMarkedSenderAndComesBackWhole() {
    item(1); item(2); item(3, sender = "com.google.android.gm:somebody else")
    fun hold(id: Long, account: String?) = db.run(StockSql.HOLD, id, "OUT", 0L, 50_000L, "PKR", account, "Example Shop", "Shopping", id)
    assertEquals("not marked", 0, hold(1, null))
    mark()
    assertEquals(listOf(1, 1, 0), listOf(hold(1, null), hold(2, "Bank 1111"), hold(3, null)))
    assertEquals("read twice is kept once", 1, hold(2, "Bank 2222"))
    assertEquals(listOf(2L), db.ids(StockSql.HELD_COUNT, broker))
    assertEquals(
      listOf(listOf<String?>("1", "OUT", "0", "50000", "PKR", null, "Example Shop", "Shopping", "1000", "EMAIL"), listOf<String?>("2", "OUT", "0", "50000", "PKR", "Bank 2222", "Example Shop", "Shopping", "2000", "EMAIL")),
      db.rows(StockSql.HELD, broker),
    )
    assertEquals("for a payment the owner deletes", listOf("1", "2"), db.rows(StockSql.HELD_LIKE, "OUT", 50_000L, "PKR").map { it[0] })
    assertEquals(emptyList<Any>(), db.rows(StockSql.HELD_LIKE, "IN", 50_000L, "PKR"))
    db.exec(StockSql.DROP_HELD, 1L)
    assertEquals(listOf(1L), db.ids(StockSql.HELD_COUNT, broker))
    db.exec(StockSql.FORGET_HELD, broker)
    assertEquals(listOf(0L), db.ids("SELECT COUNT(*) FROM stock_held"))
    val stop = File("src/main/java/expo/modules/inflowcore/android/SqlStockStore.kt").readText().substringAfter("fun unmark(").substringBefore("\n  }\n")
    assertTrue("read before it is forgotten, counted after", stop.indexOf("StockSql.HELD,") in 0 until stop.indexOf("StockSql.FORGET_HELD") && stop.indexOf("StockSql.UNMARK") < stop.indexOf("count("))
  }

  // Facts for the owner's eyes: no export, report, share, widget, notification, briefing or Ask request reads them.
  @Test fun nothingElseReadsTheStockTables() {
    val main = File("src/main/java/expo/modules/inflowcore")
    val users = main.walk().filter { it.extension == "kt" && Regex("stock_(senders|events|reads|moved|held)").containsMatchIn(it.readText()) }.map { it.name }.toSortedSet()
    assertEquals(sortedSetOf("InflowSchema.kt", "SqlItemStore.kt", "SqlStockStore.kt"), users)
    val items = File(main, "android/SqlItemStore.kt").readText()
    assertEquals("a deleted message takes its entries with it", 1, Regex("\"todos\", \"stock_events\", \"stock_reads\", \"stock_held\"").findAll(items).count())
    assertEquals(1, Regex("stock_events").findAll(items).count())
    val ledger = File(main, "android/SqlLedgerStore.kt").readText()
    assertTrue("a payment's id can come back", ledger.substringAfter("override fun deleteTxn(").substringBefore("\n  }\n").contains("run(StockSql.FORGET_MOVED, id)"))
  }
}
