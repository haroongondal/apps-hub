package expo.modules.inflowcore.android

import android.database.Cursor
import expo.modules.inflowcore.core.CategoryRule
import expo.modules.inflowcore.core.Channel
import expo.modules.inflowcore.core.Direction
import expo.modules.inflowcore.core.HeldMoney
import expo.modules.inflowcore.core.JarvisShares
import expo.modules.inflowcore.core.LedgerStore
import expo.modules.inflowcore.core.MoneyTotals
import expo.modules.inflowcore.android.LedgerSql.PUSH_SOURCE
import expo.modules.inflowcore.core.Parsed
import expo.modules.inflowcore.core.Payment
import expo.modules.inflowcore.core.ReceiptLink
import expo.modules.inflowcore.core.Txn
import expo.modules.inflowcore.core.TxnSearch
import net.zetetic.database.sqlcipher.SQLiteDatabase
import net.zetetic.database.sqlcipher.SQLiteStatement

/** Shares the item store's database, so one transaction covers an item and its transaction. No foreign key on item_id: retention deletes items, transactions stay. */
class SqlLedgerStore(private val db: SQLiteDatabase) : LedgerStore {
  override fun near(direction: Direction, amountMinor: Long, currency: String, from: Long, to: Long): List<Txn> =
    txns("t.direction = ? AND t.amount_minor = ? AND t.currency = ? AND t.at BETWEEN ? AND ?", direction.name, amountMinor, currency, from, to)

  override fun byTxId(txId: String, direction: Direction): Txn? = txns("t.tx_id = ? AND t.direction = ? ORDER BY t.id LIMIT 1", txId, direction.name).firstOrNull()

  override fun get(id: Long): Txn? = txns("t.id = ?", id).firstOrNull()

  override fun paired(pairId: Long): List<Txn> = txns("t.pair_id = ?", pairId)


  override fun txnOfItem(itemId: Long): Long? =
    db.rawQuery("SELECT txn_id FROM txn_sources WHERE item_id = ?", itemId).use { if (it.moveToFirst()) it.getLong(0) else null }

  override fun add(p: Parsed, at: Long, own: Boolean, byAi: Boolean): Long =
    db.compileStatement(
      "INSERT INTO txns(direction, amount_minor, currency, account, counterparty, tx_id, at, own, own_set, by_ai) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)",
    ).use { st ->
      st.bind(1, p.direction.name); st.bind(2, p.amountMinor); st.bind(3, p.currency); st.bind(4, p.account)
      st.bind(5, p.counterparty); st.bind(6, p.txId); st.bind(7, at); st.bind(8, if (own) 1L else 0L); st.bind(9, if (byAi) 1L else 0L)
      st.executeInsert()
    }

  override fun addSource(txnId: Long, itemId: Long, channel: Channel, txId: String?, at: Long) {
    run("INSERT OR IGNORE INTO txn_sources(txn_id, item_id, channel, tx_id, at) VALUES (?, ?, ?, ?, ?)", txnId, itemId, channel.name, txId, at)
    run("UPDATE txns SET at = ? WHERE id = ? AND at > ?", at, txnId, at)
  }

  override fun setOwn(id: Long, own: Boolean, ownSet: Boolean, pairId: Long?) {
    run("UPDATE txns SET own = ?, own_set = ?, pair_id = ? WHERE id = ?", if (own) 1L else 0L, if (ownSet) 1L else 0L, pairId, id)
    run(StockSql.FORGET_MOVED, id)   // the owner decided since: Stop on a stock sender leaves it so
  }

  override fun setTxIdIfNull(id: Long, txId: String) {
    run("UPDATE txns SET tx_id = ? WHERE id = ? AND tx_id IS NULL", txId, id)
  }

  // The channel column holds a comma list, which txns() already splits; ',SMS,' is matched whole because 'SMS' is inside 'SMS_NOTIFICATION'.
  override fun addChannel(itemId: Long, channel: Channel) {
    run("UPDATE txn_sources SET channel = channel || ',' || ? WHERE item_id = ? AND instr(',' || channel || ',', ',' || ? || ',') = 0", channel.name, itemId, channel.name)
  }

  override fun accounts(): List<String> =
    db.rawQuery("SELECT DISTINCT account FROM txns").use { c -> buildList { while (c.moveToNext()) add(c.getString(0)) } }

  /** The accounts the AI prompt may list (R44): only those of a transaction with a source that is not a bare push, so WhatsApp or bank-app accounts never leave the phone. */
  fun aiAccounts(): List<String> =
    db.rawQuery(
      "SELECT DISTINCT account FROM txns t WHERE EXISTS (SELECT 1 FROM txn_sources p WHERE p.txn_id = t.id AND NOT ($PUSH_SOURCE))",
    ).use { c -> buildList { while (c.moveToNext()) add(c.getString(0)) } }

  override fun setCounterpartyIfNull(id: Long, counterparty: String) {
    run("UPDATE txns SET counterparty = ? WHERE id = ? AND counterparty IS NULL", counterparty, id)
  }

  override fun setAiDetails(id: Long, category: String, label: String?) {
    run(SET_AI_DETAILS, category, label, id)
  }

  // Clearing also resets the categoriser's tries, so the AI picks the category up again.
  override fun setCategory(id: Long, category: String?, byRule: Boolean, ruleWords: String?) {
    val set = if (category != null) 1L else 0L
    run(SET_CATEGORY, category, set, if (byRule) 1L else 0L, ruleWords, set, id)
  }

  override fun setAsked(id: Long) = run(SET_ASKED, id)

  override fun paidTo(person: String, direction: Direction): List<Txn> = txns(PAID_TO, person, direction.name)

  override fun namedUnder(counterparty: String, direction: Direction): List<Txn> = txns(NAMED_UNDER, counterparty, direction.name)

  override fun sortedByRule(rule: CategoryRule): List<Txn> = sortedByRuleSql(rule).let { txns(it.sql, *it.array) }

  override fun saying(terms: List<String>): Set<Long> =
    sayingSql(terms).let { db.rawQuery(it.sql, *it.array) }.use { c -> buildSet { while (c.moveToNext()) add(c.getLong(0)) } }

  override fun sourceTexts(txnId: Long): List<String> =
    db.rawQuery(SOURCE_TEXTS, txnId).use { c -> buildList { while (c.moveToNext()) add(c.getString(0)) } }

  override fun rules(): List<CategoryRule> = db.rawQuery(RULES).use { c ->
    buildList { while (c.moveToNext()) add(CategoryRule(c.getString(0), c.getString(1), c.getLong(2), Direction.valueOf(c.getString(3)), c.getString(4) == WORDS)) }
  }

  override fun putRule(rule: CategoryRule) = putRuleSql(rule).forEach { run(it.sql, *it.array) }

  override fun removeRule(rule: CategoryRule) = removeRuleSql(rule).forEach { run(it.sql, *it.array) }

  override fun uncategorized(limit: Int): List<Txn> =
    txns("t.category IS NULL AND t.category_set = 0 AND t.category_tries < 3 ORDER BY t.at DESC, t.id DESC LIMIT ?", limit.toLong())

  override fun categoryTried(ids: List<Long>) {
    ids.forEach { run("UPDATE txns SET category_tries = category_tries + 1 WHERE id = ?", it) }
  }

  override fun sourceCount(txnId: Long): Int =
    db.rawQuery("SELECT COUNT(*) FROM txn_sources WHERE txn_id = ?", txnId).use { if (it.moveToFirst()) it.getInt(0) else 0 }

  // A money suggestion about a transaction that is gone (merged or deleted) would point at nothing: it stops waiting.
  override fun deleteTxn(id: Long) {
    run("UPDATE suggestions SET state = 'EXPIRED', updated_at = ? WHERE dedupe_key = ? AND state = 'WAITING'", System.currentTimeMillis(), "money:$id")
    run("DELETE FROM txn_sources WHERE txn_id = ?", id)
    run(SqlReceiptLinkStore.DELETE, id)   // a txns id can come back, so its receipt link goes with it
    run(StockSql.FORGET_MOVED, id)
    run("DELETE FROM txns WHERE id = ?", id)
  }

  override fun heldLike(t: Txn): List<HeldMoney> = db.rawQuery(StockSql.HELD_LIKE, t.direction.name, t.amountMinor, t.currency).use(::heldRows)

  override fun dropHeld(itemId: Long) = run(StockSql.DROP_HELD, itemId)

  override fun all(): List<Txn> = txns("1 = 1 ORDER BY t.at, t.id")

  override fun moveSources(from: Long, to: Long) {
    run("UPDATE txns SET at = MIN(at, COALESCE((SELECT MIN(at) FROM txn_sources WHERE txn_id = ?), at)) WHERE id = ?", from, to)
    run("UPDATE txn_sources SET txn_id = ? WHERE txn_id = ?", to, from)
  }

  // The waiting suggestion's title was made from the old name (SuggestionTitle): it shows the new one.
  override fun setCounterparty(id: Long, counterparty: String) {
    run(
      "UPDATE suggestions SET title = replace(title, (SELECT counterparty FROM txns WHERE id = ?), ?) WHERE dedupe_key = ? AND state = 'WAITING'",
      id, counterparty, "money:$id",
    )
    run("UPDATE txns SET counterparty = ? WHERE id = ?", counterparty, id)
  }

  override fun receiptLink(txnId: Long): ReceiptLink? =
    db.rawQuery(SqlReceiptLinkStore.GET, txnId).use { c -> if (c.moveToFirst()) ReceiptLink(c.getLong(0), c.getString(1), c.getLong(2)) else null }

  override fun putReceiptLink(link: ReceiptLink) = run(SqlReceiptLinkStore.PUT, link.txnId, link.nexusItem, link.linkedAt)

  override fun clearByAi(id: Long) {
    run("UPDATE txns SET by_ai = 0 WHERE id = ?", id)
  }

  override fun setOwnerLabel(id: Long, label: String?) {
    run("UPDATE txns SET label = ? WHERE id = ?", label, id)
  }

  // A tombstone per source item (ids are never reused: items is AUTOINCREMENT). The backfill query and Ledger skip these items.
  override fun blockSources(txnId: Long) {
    run("INSERT OR IGNORE INTO tombstones(hash, at) SELECT '$BLOCKED_PREFIX' || item_id, ? FROM txn_sources WHERE txn_id = ?", System.currentTimeMillis(), txnId)
  }

  override fun outHistory(category: String, currency: String, from: Long, excludeId: Long): List<Long> =
    db.rawQuery(OUT_HISTORY_SQL, category, currency, from, excludeId).use { c -> buildList { while (c.moveToNext()) add(c.getLong(0)) } }

  override fun knownCounterparties(excludeId: Long): Set<String> =
    db.rawQuery(COUNTERPARTIES_SQL, excludeId, excludeId).use { c -> buildSet { while (c.moveToNext()) add(c.getString(0)) } }

  /** F18: every named money-out payment since `from` (own transfers left out), oldest first, for Recurring.detect. Read on the phone only. */
  fun repeatHistory(from: Long): List<Payment> =
    db.rawQuery(REPEAT_HISTORY_SQL, from).use { c -> buildList { while (c.moveToNext()) add(Payment(c.getString(0), c.getLong(1), c.getString(2), c.getLong(3))) } }

  override fun sourceBlocked(itemId: Long): Boolean =
    db.rawQuery("SELECT 1 FROM tombstones WHERE hash = ?", "$BLOCKED_PREFIX$itemId").use { it.moveToFirst() }

  /** Ask AI (R35, LedgerSql.askTxns): non-own transactions in the range, of any age, none with a source kept from the AI or a push source. */
  fun askTxns(from: Long, to: Long, limit: Int): List<Txn> = LedgerSql.askTxns(from, to, limit).let { txnsSql(it.sql, *it.array) }

  override fun between(from: Long, to: Long): List<Txn> = txns("t.at >= ? AND t.at < ? ORDER BY t.at, t.id", from, to)

  fun nexusDebits(sinceId: Long, from: Long, limit: Int): List<Txn> = LedgerSql.nexusDebits(sinceId, from, limit).let { txnsSql(it.sql, *it.array) }

  /** Jarvis's totals: the Money tab's own payments, and which of them Ask AI may send. */
  fun jarvisMoney(from: Long, to: Long): List<Array<Any?>> {
    val sendable = LedgerSql.sendableIds(from, to).let { q -> db.rawQuery(q.sql, *q.array).use { c -> buildSet { while (c.moveToNext()) add(c.getLong(0)) } } }
    return JarvisShares.moneyRows(between(from, to), sendable)
  }

  override fun undecided(): List<Txn> = txns("t.own_set = 0 AND t.pair_id IS NULL")

  /** The Money tab's numbers for `from <= at < to`, added up by MoneyTotals (Ask AI's totals come from the same rows and the same function). */
  fun money(from: Long, to: Long): Map<String, Any> = MoneyTotals.of(between(from, to)).let { m ->
    mapOf(
      "accounts" to m.accounts.map { mapOf("account" to it.account, "currency" to it.currency, "moneyIn" to it.moneyIn, "moneyOut" to it.moneyOut, "count" to it.count) },
      "categories" to m.categories.map { mapOf("category" to it.category, "currency" to it.currency, "total" to it.total, "count" to it.count) },
      "parties" to m.parties.map { mapOf("name" to it.name, "own" to it.own, "currency" to it.currency, "moneyIn" to it.moneyIn, "moneyOut" to it.moneyOut, "count" to it.count) },
      "unsorted" to m.unsorted.map { mapOf("currency" to it.currency, "total" to it.moneyOut, "count" to it.count) },
    )
  }

  /** All-time totals with one person or shop (null name = Unknown), or of own transfers when own. */
  fun partyTotals(name: String?, own: Boolean): List<Map<String, Any>> {
    val (clause, args) = partyClause(name, own)
    return db.rawQuery(
      "SELECT t.currency, SUM(CASE t.direction WHEN 'IN' THEN t.amount_minor ELSE 0 END), " +
        "SUM(CASE t.direction WHEN 'OUT' THEN t.amount_minor ELSE 0 END), COUNT(*) FROM txns t WHERE $clause GROUP BY t.currency ORDER BY t.currency",
      *args,
    ).use { c ->
      buildList {
        while (c.moveToNext()) add(mapOf("currency" to c.getString(0), "moneyIn" to c.getLong(1), "moneyOut" to c.getLong(2), "count" to c.getInt(3)))
      }
    }
  }

  fun listPartyTxns(name: String?, own: Boolean, before: Long?, limit: Int, beforeId: Long?): List<Map<String, Any?>> {
    val (clause, args) = partyClause(name, own)
    return pageTxns(clause, args.toList(), before, limit, beforeId)
  }

  /** The payments behind one "Where it went" row (null = not sorted yet), newest first, paged like listTxns. */
  fun listCategoryTxns(category: String?, currency: String, from: Long, to: Long, before: Long?, limit: Int, beforeId: Long?): List<Map<String, Any?>> =
    categoryClause(category, currency, from, to).let { pageTxns(it.sql, it.args, before, limit, beforeId) }

  private fun partyClause(name: String?, own: Boolean): Pair<String, Array<Any?>> =
    if (own) "t.own = 1" to emptyArray() else PARTY_CLAUSE to arrayOf(name ?: "")

  /** Newest first; paging matches SqlItemStore.list. */
  fun listTxns(account: String?, before: Long?, limit: Int, beforeId: Long?): List<Map<String, Any?>> =
    if (account != null) pageTxns("t.account = ?", listOf(account), before, limit, beforeId) else pageTxns("1 = 1", emptyList(), before, limit, beforeId)

  /**
   * P17: Money > All's search box, every month. Reads newest first in pages and keeps the rows TxnSearch matches, so Urdu and Arabic
   * names fold the same way as message search. Paged like listTxns on the last row shown; no words lists everything.
   */
  fun searchTxns(query: String, before: Long?, limit: Int, beforeId: Long?): List<Map<String, Any?>> {
    val terms = TxnSearch.terms(query)
    if (terms.isEmpty()) return listTxns(null, before, limit, beforeId)
    val out = mutableListOf<Map<String, Any?>>()
    var b = before
    var bId = beforeId
    while (out.size < limit) {
      val page = pageTxns("1 = 1", emptyList(), b, SEARCH_PAGE, bId)
      page.filterTo(out) {
        TxnSearch.matches(terms, it["label"] as String?, it["counterparty"] as String?, it["account"] as String, it["category"] as String?, it["amount"] as Long, it["currency"] as String)
      }
      if (page.size < SEARCH_PAGE) break
      b = page.last()["at"] as Long
      bId = page.last()["id"] as Long
    }
    return out.take(limit)
  }

  private fun pageTxns(clause: String, clauseArgs: List<Any?>, before: Long?, limit: Int, beforeId: Long?): List<Map<String, Any?>> {
    val where = mutableListOf(clause)
    val args = clauseArgs.toMutableList()
    if (before != null) {
      if (beforeId != null) {
        where += "(t.at < ? OR (t.at = ? AND t.id < ?))"
        args += before; args += before; args += beforeId
      } else {
        where += "t.at < ?"; args += before
      }
    }
    args += limit.toLong()
    return db.rawQuery(
      "SELECT t.id, t.direction, t.amount_minor, t.currency, t.account, t.counterparty, t.tx_id, t.at, t.own, t.pair_id, " +
        "(SELECT group_concat(item_id) FROM txn_sources s WHERE s.txn_id = t.id), t.category, t.label, t.by_ai, t.category_set, t.by_rule " +
        "FROM txns t WHERE ${where.joinToString(" AND ")} ORDER BY t.at DESC, t.id DESC LIMIT ?",
      *args.toTypedArray(),
    ).use { c ->
      buildList {
        while (c.moveToNext()) {
          add(
            mapOf(
              "id" to c.getLong(0), "direction" to c.getString(1).lowercase(), "amount" to c.getLong(2), "currency" to c.getString(3),
              "account" to c.getString(4), "counterparty" to c.str(5), "txId" to c.str(6), "at" to c.getLong(7),
              "own" to (c.getInt(8) != 0), "paired" to !c.isNull(9),
              "itemIds" to (c.str(10)?.split(',')?.map { it.toLong() } ?: emptyList()),
              "category" to c.str(11), "label" to c.str(12), "byAi" to (c.getInt(13) != 0), "categorySet" to (c.getInt(14) != 0), "byRule" to (c.getInt(15) != 0),
            ),
          )
        }
      }
    }
  }

  private fun txns(where: String, vararg args: Any?): List<Txn> = txnsSql(LedgerSql.txns(where), *args)

  private fun txnsSql(sql: String, vararg args: Any?): List<Txn> =
    db.rawQuery(sql, *args).use { c ->
      buildList {
        while (c.moveToNext()) {
          add(
            Txn(
              c.getLong(0), Direction.valueOf(c.getString(1)), c.getLong(2), c.getString(3), c.getString(4), c.str(5), c.str(6), c.getLong(7),
              c.getInt(8) != 0, c.getInt(9) != 0, if (c.isNull(10)) null else c.getLong(10),
              c.str(11)?.split(',')?.map { Channel.valueOf(it) }?.toSet() ?: emptySet(),
              c.str(12), c.str(13), c.getInt(14) != 0, c.getInt(15) != 0, c.getInt(16) != 0, c.getInt(17) != 0, c.str(18),
              c.str(19)?.split(',')?.map { it.toLong() }?.toSet() ?: emptySet(),
            ),
          )
        }
      }
    }

  private fun run(sql: String, vararg args: Any?) {
    db.compileStatement(sql).use { st ->
      args.forEachIndexed { i, a -> st.bind(i + 1, a) }
      st.executeUpdateDelete()
    }
  }

  private fun SQLiteStatement.bind(i: Int, a: Any?) {
    when (a) {
      null -> bindNull(i)
      is Long -> bindLong(i, a)
      else -> bindString(i, a.toString())
    }
  }

  private fun Cursor.str(i: Int): String? = if (isNull(i)) null else getString(i)

  internal companion object {
    /** What MoneyTotals counts in a category's row: money out in [from, to), own transfers left out. */
    fun categoryClause(category: String?, currency: String, from: Long, to: Long): Bound = Bound(
      "t.own = 0 AND t.direction = 'OUT' AND t.currency = ? AND t.at >= ? AND t.at < ? AND " + if (category == null) "t.category IS NULL" else "t.category = ?",
      listOfNotNull(currency, from, to, category),
    )

    /** Tombstone key prefix for an item whose transaction the owner deleted; SqlBackfillStore.unparsedSql checks it too. */
    const val BLOCKED_PREFIX = "txnsrc:"
    private const val SEARCH_PAGE = 500
    // Autopilot's money rule: the owner's own money-out amounts of one category and currency since a time (own transfers left out), and every name seen on another transaction.
    const val OUT_HISTORY_SQL = "SELECT amount_minor FROM txns WHERE category = ? AND currency = ? AND direction = 'OUT' AND own = 0 AND at >= ? AND id <> ?"
    // F18's history: the shown name (PARTY), money out only, own transfers left out, nameless ones skipped.
    const val REPEAT_HISTORY_SQL = "SELECT COALESCE(label, counterparty), amount_minor, currency, at FROM txns " +
      "WHERE direction = 'OUT' AND own = 0 AND at >= ? AND trim(COALESCE(label, counterparty, '')) <> '' ORDER BY at, id"
    const val COUNTERPARTIES_SQL = "SELECT counterparty FROM txns WHERE counterparty IS NOT NULL AND id <> ? UNION SELECT label FROM txns WHERE label IS NOT NULL AND id <> ?"
    // The name a person or shop is shown under (MoneyTotals.partyKey is the same key): the AI's clean name, else the bank's text, matched by its lower() (shortcut: lower() folds ASCII only, which covers the names seen so far).
    const val PARTY_KEY_T = "lower(COALESCE(t.label, t.counterparty, ''))"
    const val PARTY_CLAUSE = "t.own = 0 AND $PARTY_KEY_T = lower(?)"
    // The owner's rules (WhatFor): the same row's payments, one way.
    const val PAID_TO = "$PARTY_CLAUSE AND t.direction = ? ORDER BY t.at, t.id"
    const val SET_CATEGORY = "UPDATE txns SET category = ?, category_set = ?, by_rule = ?, rule_words = ?, category_tries = CASE WHEN ? = 0 THEN 0 ELSE category_tries END WHERE id = ?"
    const val SET_AI_DETAILS = "UPDATE txns SET category = CASE WHEN category_set = 1 THEN category ELSE ? END, label = CASE WHEN by_rule = 1 AND rule_words IS NULL THEN label ELSE COALESCE(?, label) END WHERE id = ?"
    const val NAMED_UNDER = "t.own = 0 AND t.label IS NOT NULL AND lower(t.counterparty) = lower(?) AND t.direction = ? ORDER BY t.at, t.id"
    const val WORDS = "words"
    const val RULES = "SELECT pattern, category, since, direction, kind FROM category_rules ORDER BY since DESC, pattern, direction"
    private const val PUT_RULE = "INSERT OR REPLACE INTO category_rules(kind, pattern, direction, category, since) VALUES (?, ?, ?, ?, ?)"
    private const val REMOVE_RULE = "DELETE FROM category_rules WHERE kind = ? AND pattern = ? AND direction = ?"
    // person_rules holds the same people for a build from before v15 put back on this file, which reads nothing else.
    private const val PUT_PERSON = "INSERT OR REPLACE INTO person_rules(person, category, since) VALUES (?, ?, ?)"
    private const val REMOVE_PERSON = "DELETE FROM person_rules WHERE person = ?"
    const val SOURCE_TEXTS = "SELECT i.search FROM txn_sources s JOIN items i ON i.id = s.item_id WHERE s.txn_id = ?"

    private fun ruleKey(rule: CategoryRule) = listOf(if (rule.words) WORDS else "name", rule.match, rule.direction.name)
    private fun isPerson(rule: CategoryRule) = !rule.words && rule.direction == Direction.OUT

    fun putRuleSql(rule: CategoryRule) = listOfNotNull(
      Bound(PUT_RULE, ruleKey(rule) + rule.category + rule.since), Bound(PUT_PERSON, listOf(rule.match, rule.category, rule.since)).takeIf { isPerson(rule) },
    )

    fun removeRuleSql(rule: CategoryRule) = listOfNotNull(Bound(REMOVE_RULE, ruleKey(rule)), Bound(REMOVE_PERSON, listOf(rule.match)).takeIf { isPerson(rule) })

    fun sortedByRuleSql(rule: CategoryRule) = Bound(
      "t.by_rule = 1 AND t.direction = ? AND ${if (rule.words) "t.rule_words = ?" else "t.rule_words IS NULL AND $PARTY_KEY_T = lower(?)"} ORDER BY t.at, t.id",
      listOf(rule.direction.name, rule.match),
    )

    fun sayingSql(terms: List<String>) =
      Bound("SELECT DISTINCT s.txn_id FROM txn_sources s JOIN items i ON i.id = s.item_id WHERE ${terms.joinToString(" AND ") { ItemSql.ASK_WORD }}", terms)
    const val SET_ASKED = "UPDATE txns SET asked = 1 WHERE id = ?"
  }
}
