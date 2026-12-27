package expo.modules.inflowcore.android

import expo.modules.inflowcore.core.Ask
import expo.modules.inflowcore.core.AskItem
import expo.modules.inflowcore.core.AskMoney
import expo.modules.inflowcore.core.AskPlan
import expo.modules.inflowcore.core.Channel
import expo.modules.inflowcore.core.Direction
import expo.modules.inflowcore.core.MoneySummary
import expo.modules.inflowcore.core.MoneyTotals
import expo.modules.inflowcore.core.Txn
import java.time.LocalDateTime
import java.time.ZoneId

/**
 * December 2026 in Karachi, all made up, in real SQLite: 70 plain payments, own transfers, a refund, dollars, payments on both edges of the
 * month, one shop in two spellings, unsorted payments, and payments kept from the AI (a bank app's push, a blocked app, a blocked sender,
 * a source deleted after it was kept back).
 */
class MadeUpMonth(private val db: SqliteDb) {
  val zone: ZoneId = ZoneId.of("Asia/Karachi")
  fun at(s: String) = LocalDateTime.parse(s).atZone(zone).toInstant().toEpochMilli()
  val from = at("2026-12-01T00:00")
  val to = at("2027-01-01T00:00")   // exclusive, as the Money tab asks
  val now = at("2026-12-27T17:05")

  /** Names and amounts that no AI request may hold. */
  val keptNames = listOf("Moonlight Bakery", "Hidden Clinic", "Quiet Qasim", "Gone Grocer")
  val keptAmounts = listOf("7777.77", "4321.09", "6543.21", "8765.43")
  private var id = 0L

  init {
    val shops = listOf("Tikka House" to "Food & dining", "Chai Corner" to "Food & dining", "City Mart" to "Groceries", "Fuel Point" to "Fuel", "Ali Raza" to "Sent to people", "Sana Malik" to "Sent to people", "Book Nook" to "Shopping")
    for (i in 1..70) {
      val (name, category) = shops[i % shops.size]
      pay("2026-12-%02dT%02d:15".format(1 + i % 26, 8 + i % 12), 10_000L + i * 1_037, name, category)
    }
    pay("2026-12-03T10:00", 250_000, "Khan Store", "Shopping")
    pay("2026-12-09T10:00", 125_050, "KHAN STORE", "Shopping")
    pay("2026-12-11T10:00", 99_900, "Khan Store Clifton", "Shopping")
    pay("2026-12-12T10:00", 40_000, "Khan Store", "Refund", direction = "IN")
    pay("2026-12-02T09:00", 15_000_000, "Example Employer", "Salary", direction = "IN")
    pay("2026-12-04T10:00", 2_500, "Tikka House", "Food & dining", currency = "USD")
    pay("2026-12-05T10:00", 1_250, "Streaming Example", "Entertainment", currency = "USD")
    pay("2026-12-06T10:00", 5_000_000, "Own Name", "Other", own = true)
    pay("2026-12-06T10:01", 5_000_000, "Own Name", "Other income", direction = "IN", own = true, account = "Bank 2222")
    pay("2026-12-07T10:00", 61_000, "New Shop", null)
    pay("2026-12-08T10:00", 62_000, null, null)
    // The edges, to the millisecond: the first and last of these four are other months.
    pay("2026-11-30T23:59:59.999", 900_001, "Tikka House", "Food & dining")
    pay("2026-12-01T00:00", 11_100, "Tikka House", "Food & dining")
    pay("2026-12-31T23:59:59.999", 22_200, "Tikka House", "Food & dining")
    pay("2027-01-01T00:00", 900_002, "Tikka House", "Food & dining")
    // Kept from the AI. The Money tab counts every one of them.
    pay("2026-12-26T12:00", 777_777, keptNames[0], "Food & dining", channel = "NOTIFICATION", pkg = "com.bank.push", sms = false)
    db.exec("INSERT INTO ai_blocks VALUES ('app:com.kept.back')")
    pay("2026-12-26T13:00", 432_109, keptNames[1], "Food & dining", pkg = "com.kept.back")
    db.exec("INSERT INTO ai_blocks VALUES ('sender:num:7')")
    pay("2026-12-26T14:00", 654_321, keptNames[2], "Sent to people", senderKey = "num:7")
    pay("2026-12-26T15:00", 876_543, keptNames[3], "Groceries", item = false)
    db.exec("INSERT INTO tombstones VALUES ('${ItemSql.NEVER_SENT_PREFIX}' || $id, 0)")
  }

  fun pay(
    at: String, minor: Long, name: String?, category: String?, direction: String = "OUT", currency: String = "PKR", own: Boolean = false, account: String = "Bank 1111",
    channel: String = "SMS", pkg: String = "com.google.android.apps.messaging", senderKey: String? = null, sms: Boolean = true, item: Boolean = true,
  ) {
    id++
    val t = at(at)
    if (item) {
      db.exec(
        "INSERT INTO items(id, hash, pkg, app_label, sender, sender_key, text, posted_at, captured_at, search, sms_hash) VALUES (?, ?, ?, 'App', 'Bank', ?, ?, ?, ?, '', ?)",
        id, "h$id", pkg, senderKey, "${AskMoney.money(currency, minor)} paid to $name", t, t, if (sms) "s$id" else null,
      )
    }
    db.exec(
      "INSERT INTO txns(id, direction, amount_minor, currency, account, counterparty, at, own, category) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      id, direction, minor, currency, account, name, t, if (own) 1L else 0L, category,
    )
    db.exec("INSERT INTO txn_sources(txn_id, item_id, channel, at) VALUES (?, ?, ?, ?)", id, id, channel, t)
  }

  /** The bank's app told the last payment too, as a push. */
  fun alsoPushed() {
    db.exec(
      "INSERT INTO items(id, hash, pkg, app_label, sender, text, posted_at, captured_at, search) SELECT id + 10000, 'p' || id, 'com.bank.push', 'Bank app', 'Bank app', 'Push: ' || text, posted_at, captured_at, '' FROM items WHERE id = ?", id,
    )
    db.exec("INSERT INTO txn_sources(txn_id, item_id, channel, at) VALUES (?, ?, 'NOTIFICATION', 0)", id, id + 10_000)
  }

  /** A plain bank SMS that is no payment. */
  fun sms(at: String, text: String) {
    val t = at(at)
    db.exec("INSERT INTO items(id, hash, pkg, app_label, sender, text, posted_at, captured_at, search, sms_hash) VALUES (?, ?, 'com.google.android.apps.messaging', 'App', 'Bank', ?, ?, ?, '', ?)", 20_000 + t / 1000, "sms$t", text, t, t, "sms$t")
  }

  /** SqlItemStore.askItems over the same SQL text: the real message rows behind the never-send filter. */
  fun messages(plan: AskPlan): List<AskItem> = ItemSql.askItems(plan.from, plan.to, emptyList(), 0, Ask.MAX_ITEMS, Ask.wordTerms(plan), Ask.senderTerms(plan)).let { q ->
    db.rows(q.sql, *q.array).map { AskItem(it[0]!!, it[1], it[2]!!.toLong(), it[3], it[4]!!) }
  }

  private fun txns(sql: String, vararg args: Any?): List<Txn> = db.rows(sql, *args).map { r ->
    Txn(
      r[0]!!.toLong(), Direction.valueOf(r[1]!!), r[2]!!.toLong(), r[3]!!, r[4]!!, r[5], r[6], r[7]!!.toLong(), r[8] == "1", r[9] == "1", r[10]?.toLong(),
      r[11]?.split(',')?.map { Channel.valueOf(it) }?.toSet() ?: emptySet(), r[12], r[13], r[14] == "1", r[15] == "1",
    )
  }

  /** SqlLedgerStore.between and .askTxns, over the same SQL text. */
  fun between(from: Long, to: Long) = txns(LedgerSql.txns("t.at >= ? AND t.at < ? ORDER BY t.at, t.id"), from, to)
  fun askTxns(from: Long, to: Long, limit: Int) = LedgerSql.askTxns(from, to, limit).let { txns(it.sql, *it.array) }

  /** What the Money tab shows for the month: SqlLedgerStore.money is this call. */
  fun moneyTab(): MoneySummary = MoneyTotals.of(between(from, to))
}
