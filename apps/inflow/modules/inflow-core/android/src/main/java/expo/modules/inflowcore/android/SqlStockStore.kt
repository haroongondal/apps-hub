package expo.modules.inflowcore.android

import android.database.Cursor
import expo.modules.inflowcore.core.AiBatch
import expo.modules.inflowcore.core.AiMoney
import expo.modules.inflowcore.core.Channel
import expo.modules.inflowcore.core.Direction
import expo.modules.inflowcore.core.Email
import expo.modules.inflowcore.core.HeldMoney
import expo.modules.inflowcore.core.StockMessage
import expo.modules.inflowcore.core.StockReading
import expo.modules.inflowcore.core.StockStore
import expo.modules.inflowcore.core.Stocks

/** The stock tables' statements. Pure text: StockSqlTest runs them on SQLite. */
object StockSql {
  const val MARK = "INSERT OR IGNORE INTO stock_senders(sender_key, since) VALUES (?, ?)"
  const val UNMARK = "DELETE FROM stock_senders WHERE sender_key = ?"
  const val MARKED = "SELECT 1 FROM stock_senders WHERE sender_key = ?"
  const val ADD = "INSERT INTO stock_events(item_id, kind, name, quantity, price, amount_minor, currency) VALUES (?, ?, ?, ?, ?, ?, ?)"
  /** Arguments: the item, then 1 when something in it was not sure enough to save. */
  const val READ = "INSERT INTO stock_reads(item_id, done, unsure) VALUES (?, 1, ?) ON CONFLICT(item_id) DO UPDATE SET done = 1, unsure = excluded.unsure"
  const val FAILED = "INSERT INTO stock_reads(item_id, tries) VALUES (?, 1) ON CONFLICT(item_id) DO UPDATE SET tries = tries + 1"
  private const val MAX_TRIES = 2

  /** What may be read: a whole SMS or email (not Gmail's notification of one) of a marked sender, by the same never-send filter as everything else, saved since AI first went on. */
  fun unread(since: Long, limit: Int) = Bound(
    "SELECT i.id, COALESCE(n.name, i.sender), i.title, COALESCE(i.email_text, i.text), i.posted_at FROM items i LEFT JOIN sender_names n ON n.sender_key = i.sender_key " +
      "WHERE i.sender_key IN (SELECT sender_key FROM stock_senders) AND (i.sms_hash IS NOT NULL OR i.email_hash IS NOT NULL) AND i.posted_at >= ? AND ${ItemSql.NEVER_SEND_FILTER} " +
      "AND NOT EXISTS (SELECT 1 FROM stock_reads r WHERE r.item_id = i.id AND (r.done = 1 OR r.tries >= $MAX_TRIES)) ORDER BY i.posted_at DESC, i.id DESC LIMIT ?",
    listOf(since, limit.toLong()),
  )

  /** The payments only the AI made, only from this sender's messages, that count in the totals and that the owner has not decided on. The sender twice. */
  const val PAYMENTS = "SELECT t.id FROM txns t WHERE t.by_ai = 1 AND t.own = 0 AND t.own_set = 0 AND t.pair_id IS NULL " +
    "AND EXISTS (SELECT 1 FROM txn_sources s JOIN items i ON i.id = s.item_id WHERE s.txn_id = t.id AND i.sender_key = ?) " +
    "AND NOT EXISTS (SELECT 1 FROM txn_sources s LEFT JOIN items i ON i.id = s.item_id WHERE s.txn_id = t.id AND i.sender_key IS NOT ?) ORDER BY t.id"
  const val TAKE_OUT = "UPDATE txns SET own = 1, own_set = 1 WHERE id = ?"
  const val TAKEN = "INSERT OR REPLACE INTO stock_moved(txn_id, sender_key) VALUES (?, ?)"
  private const val STILL_OUT = "own = 1 AND id IN (SELECT txn_id FROM stock_moved WHERE sender_key = ?)"
  const val TAKEN_COUNT = "SELECT COUNT(*) FROM txns WHERE $STILL_OUT"
  /** One the owner put back by hand meanwhile stays as they left it. */
  const val PUT_BACK = "UPDATE txns SET own = 0, own_set = 0 WHERE $STILL_OUT"
  const val FORGET_MOVED = "DELETE FROM stock_moved WHERE txn_id = ?"
  const val FORGET_TAKEN = "DELETE FROM stock_moved WHERE sender_key = ?"

  private const val THEIRS = "item_id IN (SELECT id FROM items WHERE sender_key = ?)"
  const val FORGET_EVENTS = "DELETE FROM stock_events WHERE $THEIRS"
  const val FORGET_READS = "DELETE FROM stock_reads WHERE $THEIRS"
  const val EVENT_COUNT = "SELECT COUNT(*) FROM stock_events WHERE $THEIRS"

  /** Keeps an AiMoney aside, only while the item's sender is marked. The values, then the item again. */
  const val HOLD = "INSERT OR REPLACE INTO stock_held(item_id, direction, own, amount_minor, currency, account, counterparty, category) SELECT ?, ?, ?, ?, ?, ?, ?, ? " +
    "WHERE EXISTS (SELECT 1 FROM items i JOIN stock_senders s ON s.sender_key = i.sender_key WHERE i.id = ?)"
  // The last column is the item's Channel, as SqlItemStore.channelOf says it for an SMS or an email.
  private const val HELD_ROWS = "SELECT h.item_id, h.direction, h.own, h.amount_minor, h.currency, h.account, h.counterparty, h.category, i.posted_at, " +
    "CASE WHEN i.pkg = '${Email.GMAIL}' THEN CASE WHEN i.email_hash IS NOT NULL OR i.email_text IS NOT NULL THEN 'EMAIL' ELSE 'EMAIL_NOTIFICATION' END " +
    "WHEN i.sms_hash IS NOT NULL THEN 'SMS' ELSE 'SMS_NOTIFICATION' END FROM stock_held h JOIN items i ON i.id = h.item_id "
  const val HELD = HELD_ROWS + "WHERE i.sender_key = ? ORDER BY i.posted_at, i.id"
  const val HELD_LIKE = HELD_ROWS + "WHERE h.direction = ? AND h.amount_minor = ? AND h.currency = ? ORDER BY i.posted_at, i.id"
  const val DROP_HELD = "DELETE FROM stock_held WHERE item_id = ?"
  const val HELD_COUNT = "SELECT COUNT(*) FROM stock_held WHERE $THEIRS"
  const val FORGET_HELD = "DELETE FROM stock_held WHERE $THEIRS"

  private const val FROM_ITEMS = "JOIN items i ON i.id = e.item_id LEFT JOIN sender_names n ON n.sender_key = i.sender_key"
  /** [from, to) by the message's own time, newest first; the entries of one message in its order. */
  const val EVENTS = "SELECT e.id, e.item_id, e.kind, e.name, e.quantity, e.price, e.amount_minor, e.currency, i.posted_at, COALESCE(n.name, i.sender) " +
    "FROM stock_events e $FROM_ITEMS WHERE i.posted_at >= ? AND i.posted_at < ? ORDER BY i.posted_at DESC, e.item_id DESC, e.id"
  const val UNSURE = "SELECT e.item_id, i.posted_at, COALESCE(n.name, i.sender) FROM stock_reads e $FROM_ITEMS " +
    "WHERE i.posted_at >= ? AND i.posted_at < ? AND (e.unsure = 1 OR (e.done = 0 AND e.tries >= $MAX_TRIES)) ORDER BY i.posted_at DESC, e.item_id DESC"
  const val SENDERS = "SELECT s.sender_key, COALESCE((SELECT n.name FROM sender_names n WHERE n.sender_key = s.sender_key), " +
    "(SELECT i.sender FROM items i WHERE i.sender_key = s.sender_key ORDER BY i.posted_at DESC LIMIT 1), s.sender_key) FROM stock_senders s ORDER BY 2"
}

/** The rows of StockSql.HELD and HELD_LIKE. */
internal fun heldRows(c: Cursor): List<HeldMoney> = buildList {
  fun text(i: Int) = if (c.isNull(i)) null else c.getString(i)
  while (c.moveToNext()) {
    val money = AiMoney(Direction.valueOf(c.getString(1)), c.getInt(2) != 0, c.getLong(3), c.getString(4), text(5), text(6), c.getString(7))
    add(HeldMoney(c.getLong(0), money, Channel.valueOf(c.getString(9)), c.getLong(8)))
  }
}

/** Money > Stocks on the phone. Nothing here is shared, exported or put in a request of its own: only StockRun's messages go out, to read them. */
class SqlStockStore(private val store: SqlItemStore) : StockStore {
  override fun unread(limit: Int): List<StockMessage> {
    val q = StockSql.unread(store.enabledSince() ?: return emptyList(), limit)
    return store.query(q.sql, *q.array).use { c ->
      buildList { while (c.moveToNext()) add(StockMessage(c.getLong(0), if (c.isNull(1)) null else c.getString(1), if (c.isNull(2)) null else c.getString(2), c.getString(3), c.getLong(4))) }
    }
  }

  override fun save(itemId: Long, reading: StockReading) {
    // Deleted, or its sender unmarked, while the AI read it.
    if (store.query("SELECT 1 FROM items i JOIN stock_senders s ON s.sender_key = i.sender_key WHERE i.id = ?", itemId).use { !it.moveToFirst() }) return
    for (e in reading.events) store.run(StockSql.ADD, itemId, e.kind.name, e.name, e.quantity?.toPlainString(), e.price?.toPlainString(), e.amountMinor, e.currency)
    store.run(StockSql.READ, itemId, if (reading.unsure) 1L else 0L)
  }

  override fun failed(itemIds: List<Long>) = itemIds.forEach { store.run(StockSql.FAILED, it) }

  private fun count(sql: String, vararg args: Any?): Int = store.query(sql, *args).use { if (it.moveToFirst()) it.getInt(0) else 0 }

  private fun payments(key: String): List<Long> = store.query(StockSql.PAYMENTS, key, key).use { c -> buildList { while (c.moveToNext()) add(c.getLong(0)) } }

  /** For a message's sheet: null when it is no SMS or email, or has no sender. */
  fun sender(itemId: Long): Map<String, Any?>? {
    val row = store.query("SELECT i.sender_key, i.sms_hash IS NOT NULL OR i.email_hash IS NOT NULL FROM items i WHERE i.id = ? AND i.sender_key IS NOT NULL AND ${ItemSql.SMS_OR_EMAIL}", itemId)
      .use { if (it.moveToFirst()) it.getString(0) to (it.getInt(1) != 0) else null } ?: return null
    return about(row.first) + mapOf("whole" to row.second, "maxChars" to Stocks.MAX_TEXT, "usualChars" to AiBatch.MAX_ITEM_CHARS)
  }

  private fun about(key: String): Map<String, Any?> = mapOf(
    "key" to key, "marked" to (count(StockSql.MARKED, key) > 0), "payments" to payments(key).size, "entries" to count(StockSql.EVENT_COUNT, key), "taken" to count(StockSql.TAKEN_COUNT, key),
    "held" to count(StockSql.HELD_COUNT, key),
  )

  /** [told]: how many payments the owner was shown and wants out of the totals; null leaves them in. When it is no longer the number nothing changes and the new one comes back. */
  fun mark(key: String, told: Int?, now: Long): Int? = store.inTransaction<Int?> {
    val out = if (told == null) emptyList() else payments(key)
    if (told != null && out.size != told) return@inTransaction out.size
    store.run(StockSql.MARK, key, now)
    for (id in out) {
      store.run(StockSql.TAKE_OUT, id)
      store.run(StockSql.TAKEN, id, key)
    }
    null
  }

  /**
   * What was read for stocks goes, the payments taken out go back, and [count] gets the money the AI named in the messages since, as its run would have
   * given it to the ledger. Only the kept readings: no message goes to the AI again, and its summary and to-dos are not touched.
   */
  fun unmark(key: String, count: (HeldMoney) -> Unit) = store.inTransaction {
    val held = store.query(StockSql.HELD, key).use(::heldRows)
    for (sql in listOf(StockSql.PUT_BACK, StockSql.FORGET_TAKEN, StockSql.FORGET_EVENTS, StockSql.FORGET_READS, StockSql.FORGET_HELD, StockSql.UNMARK)) store.run(sql, key)
    held.forEach { count(it) }
  }

  fun month(from: Long, to: Long): Map<String, Any> = mapOf(
    "events" to store.query(StockSql.EVENTS, from, to).use { c ->
      fun text(i: Int) = if (c.isNull(i)) null else c.getString(i)
      buildList {
        while (c.moveToNext()) {
          add(
            mapOf(
              "id" to c.getLong(0), "itemId" to c.getLong(1), "kind" to c.getString(2).lowercase(), "name" to text(3), "quantity" to text(4), "price" to text(5),
              "amount" to if (c.isNull(6)) null else c.getLong(6), "currency" to c.getString(7), "at" to c.getLong(8), "sender" to text(9),
            ),
          )
        }
      }
    },
    "unsure" to store.query(StockSql.UNSURE, from, to).use { c -> buildList { while (c.moveToNext()) add(mapOf("itemId" to c.getLong(0), "at" to c.getLong(1), "sender" to if (c.isNull(2)) null else c.getString(2))) } },
    "senders" to store.query(StockSql.SENDERS).use { c -> buildList { while (c.moveToNext()) add(c.getString(0) to c.getString(1)) } }.map { (key, name) -> about(key) + ("name" to name) },
  )
}
