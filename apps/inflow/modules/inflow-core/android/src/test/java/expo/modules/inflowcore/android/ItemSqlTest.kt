package expo.modules.inflowcore.android

import expo.modules.inflowcore.core.AUTOPILOT_META
import expo.modules.inflowcore.core.AutopilotSettings
import expo.modules.inflowcore.core.Email
import expo.modules.inflowcore.core.NexusShares
import expo.modules.inflowcore.core.OtpSweep
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The SQL that decides what leaves Inflow, run against real SQLite (SqliteDb) over the real schema: the AI queue and its "posted after AI was
 * first turned on" bind, the OTP, blocked-app, blocked-sender and not-recorded filters, Strongroom and Inflow kept out, Ask AI's items and
 * transactions, and the link provider's reads (Nexus's ask_items, ask_ids and debits, the one item a Deputy reply may read, the payee name).
 */
class ItemSqlTest {
  private val db = SqliteDb.open()

  @After fun close() = db.close()

  private val smsApp = "com.google.android.apps.messaging"
  private val gmail = Email.GMAIL
  private val whatsapp = "com.whatsapp"

  private fun item(
    id: Long, pkg: String = smsApp, text: String = "m$id", at: Long = id * 1000, sms: Boolean = true, email: Boolean = false, otpUntil: Long? = null,
    senderKey: String? = null, conv: String? = null, sender: String = "Ali", emailText: String? = null,
  ) = db.exec(
    "INSERT INTO items(id, hash, pkg, app_label, sender, sender_key, conversation_key, text, posted_at, captured_at, search, otp_expires_at, sms_hash, email_hash, email_text) " +
      "VALUES (?, ?, ?, 'App', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    id, "h$id", pkg, sender, senderKey, conv, text, at, at, text.lowercase(), otpUntil, if (sms) "s$id" else null, if (email) "e$id" else null, emailText,
  )

  private fun queue(vararg ids: Long, fast: Boolean = false) = ids.forEach { db.exec("INSERT INTO ai_queue(item_id, at, fast) VALUES (?, ?, ?)", it, it, if (fast) 1L else 0L) }
  private fun queuedIds(since: Long?, picked: List<String> = emptyList(), fastOnly: Boolean = false): List<Long>? =
    ItemSql.queued(since, picked, 100, fastOnly)?.let { db.ids(it.sql, *it.array) }
  private fun queueRows() = db.ids("SELECT item_id FROM ai_queue ORDER BY item_id")
  private fun prune(since: Long?, picked: List<String> = emptyList()) = ItemSql.queuePrune(since, picked)?.let { db.run(it.sql, *it.array) }
  private fun count(since: Long?, picked: List<String> = emptyList()) = ItemSql.queuedCount(since, picked)?.let { db.rows(it.sql, *it.array).single().single()!!.toInt() }

  // --- The queue and the first-turned-on time (R44: only items saved after AI was first turned on are ever sent) ---

  @Test fun beforeAiWasEverTurnedOnThereIsNothingToRunAtAll() {
    assertNull(ItemSql.queuePrune(null, emptyList()))
    assertNull(ItemSql.queued(null, listOf("$whatsapp|k"), 10, false))
    assertNull(ItemSql.queuedCount(null, emptyList()))
    assertNull(ItemSql.nexusAskItems(0, null, NexusShares.PAGE))
    assertNull(ItemSql.nexusAskIds(0, null, NexusShares.PAGE))
  }

  @Test fun anItemSavedBeforeAiWasFirstTurnedOnIsNeverSentCountedOrKeptInTheQueue() {
    item(1, at = 999)
    item(2, at = 1000)
    item(3, at = 1001)
    queue(1, 2, 3)
    assertEquals(listOf(2L, 3L), queuedIds(1000))
    assertEquals(2, count(1000))
    assertEquals(1, prune(1000))
    assertEquals(listOf(2L, 3L), queueRows())
    // A later first-on time (AI turned on again after the meta was reset) leaves the older ones out as well.
    assertEquals(listOf(3L), queuedIds(1001))
  }

  @Test fun theFirstOnTimeIsBoundFirstAndThePickedChatsAfterIt() {
    val q = ItemSql.queued(5, listOf("a|1", "b|2"), 7, true)!!
    assertEquals(listOf<Any?>(5L, "a|1", "b|2", 7L), q.args)
    assertEquals(q.sql.count { it == '?' }, q.args.size)
    assertTrue(q.sql.endsWith(" AND q.fast = 1 ORDER BY q.at, q.item_id LIMIT ?"))
    assertEquals(listOf<Any?>(5L, "a|1"), ItemSql.queuePrune(5, listOf("a|1"))!!.args)
    assertEquals(listOf<Any?>(5L, "a|1"), ItemSql.queuedCount(5, listOf("a|1"))!!.args)
  }

  @Test fun anOtpABlockedAppOrSenderAnAppNotRecordedAndStrongroomOrInflowNeverLeaveTheQueue() {
    item(1)
    item(2, otpUntil = 99_999_999)
    item(3, pkg = "com.bank", senderKey = "num:1")
    db.exec("INSERT INTO ai_blocks VALUES ('app:com.bank')")
    item(4, senderKey = "num:9")
    db.exec("INSERT INTO ai_blocks VALUES ('sender:num:9')")
    item(5, pkg = "com.quiet")
    db.exec("INSERT INTO apps VALUES ('com.quiet', 'Quiet', 0, NULL)")
    item(6, pkg = "com.haroon.strongroom")
    item(7, pkg = "com.haroon.inflow", sms = false, email = true)
    item(8, pkg = "com.recorded")
    db.exec("INSERT INTO apps VALUES ('com.recorded', 'Rec', 1, NULL)")
    item(9, senderKey = "num:2")
    db.exec("INSERT INTO ai_blocks VALUES ('sender:num:3')")
    queue(1, 2, 3, 4, 5, 6, 7, 8, 9)
    assertEquals(listOf(1L, 8L, 9L), queuedIds(0))
    assertEquals(3, count(0))
    assertEquals(6, prune(0))
    assertEquals(listOf(1L, 8L, 9L), queueRows())
    // Unblocking later does not bring a pruned row back.
    db.exec("DELETE FROM ai_blocks")
    assertEquals(listOf(1L, 8L, 9L), queuedIds(0))
  }

  @Test fun onlySmsAndEmailOrAPickedChatAreQueuedAndThePickedChatIsMarked() {
    item(1, pkg = whatsapp, sms = false, conv = "k1")
    item(2, pkg = whatsapp, sms = false, conv = "k2")
    item(3, pkg = whatsapp, sms = false, conv = null)
    item(4, pkg = gmail, sms = false)
    item(5, pkg = "com.random", sms = false, email = true)
    item(6, pkg = "com.haroon.strongroom", sms = false, conv = "k6")
    queue(1, 2, 3, 4, 5, 6)
    val picked = listOf("$whatsapp|k1", "com.haroon.strongroom|k6")
    assertEquals(listOf(1L, 4L, 5L), queuedIds(0, picked))
    val q = ItemSql.queued(0, picked, 10, false)!!
    assertEquals(listOf("1", "0", "0"), db.rows(q.sql, *q.array).map { it[10] })
    assertEquals(listOf(4L, 5L), queuedIds(0))
  }

  @Test fun theFastPathReadsOnlyRowsMarkedFastAndTheLimitHolds() {
    (1L..5L).forEach { item(it) }
    queue(1, 2, 3)
    queue(4, 5, fast = true)
    assertEquals(listOf(4L, 5L), queuedIds(0, fastOnly = true))
    val q = ItemSql.queued(0, emptyList(), 2, false)!!
    assertEquals(listOf(1L, 2L), db.ids(q.sql, *q.array))
  }

  @Test fun theQueueReadsTheOwnersNameTheEmailTextAndWhetherTheOwnerWroteIt() {
    item(1, senderKey = "num:1", sender = "You")
    db.exec("INSERT INTO sender_names VALUES ('num:1', 'You', 'Me')")
    item(2, pkg = gmail, sms = false, email = true, text = "subject", emailText = "full email")
    queue(1, 2)
    val q = ItemSql.queued(0, emptyList(), 10, false)!!
    val rows = db.rows(q.sql, *q.array)
    assertEquals(listOf("1", "App", "Me", null, "m1", "1000", null, "1", null, smsApp, "0"), rows[0])
    assertEquals("full email", rows[1][4])
    assertEquals("0", rows[1][7])
  }

  // --- The provider's one-item read for a Deputy reply, and the payee name ---

  @Test fun aDeputyReplyReadsOneItemOnlyWhileALiveReplySuggestionNamesItAndItPassesTheQueueFilter() {
    item(1)
    item(2, otpUntil = 99_999_999)
    item(3, pkg = "com.haroon.strongroom")
    item(4)
    item(5, pkg = whatsapp, sms = false, conv = "k5")
    fun suggest(item: Long, kind: String = "REPLY", state: String = "WAITING", expires: Long = 5000) = db.exec(
      "INSERT INTO suggestions(kind, title, item_id, dedupe_key, state, created_at, updated_at, expires_at) VALUES (?, 't', ?, ?, ?, 0, 0, ?)",
      kind, item, "d$item$kind$state", state, expires,
    )
    listOf(1L, 2L, 3L, 5L).forEach { suggest(it) }
    suggest(4, kind = "BILL")
    suggest(4, state = "DONE")
    suggest(4, state = "STARTED", expires = 1000)
    fun read(id: Long, now: Long = 1000, picked: List<String> = emptyList()) = ItemSql.autopilotItem(id, now, picked).let { db.rows(it.sql, *it.array) }
    assertEquals(listOf("1", "App", smsApp, "Ali", null, "m1", "1000"), read(1).single())
    assertEquals(emptyList<Any>(), read(1, now = 5000))
    assertEquals(emptyList<Any>(), read(2))
    assertEquals(emptyList<Any>(), read(3, picked = emptyList()))
    assertEquals(emptyList<Any>(), read(4))
    assertEquals(emptyList<Any>(), read(5))
    assertEquals(1, read(5, picked = listOf("$whatsapp|k5")).size)
    // Strongroom stays out even when picked and sent as SMS.
    assertEquals(emptyList<Any>(), read(3, picked = listOf("com.haroon.strongroom|null")))
  }

  @Test fun thePayeeIsTheSendersNameOnlyAndNeverFromStrongroomOrInflow() {
    item(1, senderKey = "num:1", sender = "BANK")
    db.exec("INSERT INTO sender_names VALUES ('num:1', 'BANK', 'Electric co')")
    item(2, pkg = "com.haroon.strongroom")
    item(3, pkg = "com.haroon.inflow")
    fun payee(id: Long) = ItemSql.billPayee(id).let { db.rows(it.sql, *it.array) }
    assertEquals(listOf(listOf<String?>("Electric co")), payee(1))
    assertEquals(emptyList<Any>(), payee(2))
    assertEquals(emptyList<Any>(), payee(3))
    assertEquals(emptyList<Any>(), payee(9))
  }

  // --- Ask AI ---

  private fun ask(from: Long, to: Long, since: Long, pkgs: List<String> = emptyList(), limit: Int = 50, words: List<String> = emptyList(), sender: List<String> = emptyList()) =
    ItemSql.askItems(from, to, pkgs, since, limit, words, sender).let { db.rows(it.sql, *it.array).map { r -> r[4] } }

  @Test fun askAiReadsOnlyNeverSendItemsInTheRangeAfterTheFirstOnTimeNewestFirst() {
    item(1, at = 1000)
    item(2, at = 2000)
    item(3, at = 3000, otpUntil = 99_999_999)
    item(4, at = 4000, pkg = whatsapp, sms = false, conv = "k4")
    item(5, at = 5000, senderKey = "num:5")
    db.exec("INSERT INTO ai_blocks VALUES ('sender:num:5')")
    item(6, at = 6000, pkg = gmail, sms = false, text = "subject", emailText = "body")
    item(7, at = 7000)
    db.exec("INSERT INTO meta VALUES (?, ?)", AUTOPILOT_META, AutopilotSettings(pickedChats = setOf("$whatsapp|k4")).toJson())
    assertEquals(listOf("body", "m2"), ask(1500, 6500, 1500))
    assertEquals(listOf("m7", "body", "m2"), ask(0, 9999, 2000))
    assertEquals(listOf("m7", "body", "m2", "m1"), ask(0, 9999, 0))
    assertEquals(listOf("body"), ask(0, 9999, 0, pkgs = listOf(gmail)))
    assertEquals(listOf("m7", "body"), ask(0, 9999, 0, limit = 2))
    assertEquals(listOf("m2"), ask(0, 9999, 0, words = listOf("%m2%")))
    assertEquals(listOf("m7", "body", "m2", "m1"), ask(0, 9999, 0, sender = listOf("%ali%")))
    assertEquals(emptyList<String?>(), ask(0, 9999, 0, sender = listOf("%bob%")))
  }

  // --- Ask AI's transactions and the never-send tombstone ---

  private fun txn(id: Long, at: Long, own: Int = 0, direction: String = "OUT") =
    db.exec("INSERT INTO txns(id, direction, amount_minor, currency, account, at, own) VALUES (?, ?, 100, 'PKR', 'Bank 1234', ?, ?)", id, direction, at, own.toLong())
  private fun source(txn: Long, item: Long, channel: String = "SMS") = db.exec("INSERT INTO txn_sources(txn_id, item_id, channel, at) VALUES (?, ?, ?, 0)", txn, item, channel)
  private fun askTxns(from: Long = 0, to: Long = 99_999, limit: Int = 50) = LedgerSql.askTxns(from, to, limit).let { db.ids(it.sql, *it.array) }

  @Test fun askAiTransactionsLeaveOutOwnOnesAndAnyWithAKeptOutOrPushSource() {
    item(1)
    txn(1, 100); source(1, 1)
    item(2, otpUntil = 99_999_999)
    txn(2, 200); source(2, 2)
    item(3, senderKey = "num:3")
    db.exec("INSERT INTO ai_blocks VALUES ('sender:num:3')")
    txn(3, 300); source(3, 3)
    txn(4, 400, own = 1)
    item(5, pkg = whatsapp, sms = false)
    txn(5, 500); source(5, 5, "NOTIFICATION")
    item(6)
    txn(6, 600); source(6, 6, "SMS,NOTIFICATION")
    txn(7, 700) // no source left (its item was deleted): still sent unless a tombstone says otherwise
    db.exec("INSERT INTO tombstones VALUES ('${ItemSql.NEVER_SENT_PREFIX}' || 8, 0)")
    txn(8, 800); source(8, 8)
    item(9, pkg = "com.quiet")
    db.exec("INSERT INTO apps VALUES ('com.quiet', 'Quiet', 0, NULL)")
    txn(9, 900); source(9, 9)
    assertEquals(listOf(7L, 1L), askTxns())
    assertEquals(listOf(7L), askTxns(limit = 1))
    assertEquals(listOf(1L), askTxns(0, 650))
  }

  // An earlier answer of the chat goes to the AI again only while every message and payment it was made from may still go.
  @Test fun whatAnAnswerWasMadeFromIsCheckedAgainWithTheSameFilters() {
    fun items(ids: Set<Long>, since: Long = 0) = ItemSql.sendableCount(ids, since).let { db.ids(it.sql, *it.array).single() }
    fun txns(ids: Set<Long>) = LedgerSql.sendableCount(ids).let { db.ids(it.sql, *it.array).single() }
    item(1); item(2, senderKey = "num:2"); item(3)
    txn(1, 100); source(1, 1)
    txn(2, 200); source(2, 2)
    txn(3, 300); source(3, 3)
    assertEquals(3L to 3L, items(setOf(1, 2, 3)) to txns(setOf(1, 2, 3)))
    assertEquals("nothing used is nothing kept back", 0L to 0L, items(emptySet()) to txns(emptySet()))
    db.exec("INSERT INTO ai_blocks VALUES ('sender:num:2')")
    assertEquals(2L to 2L, items(setOf(1, 2, 3)) to txns(setOf(1, 2, 3)))
    db.exec("UPDATE items SET otp_expires_at = 99999999 WHERE id = 3")
    assertEquals(1L to 1L, items(setOf(1, 2, 3)) to txns(setOf(1, 2, 3)))
    db.exec("UPDATE txns SET own = 1 WHERE id = 1")
    db.exec("DELETE FROM items WHERE id = 1")
    assertEquals(0L to 0L, items(setOf(1)) to txns(setOf(1)))
    // A payment is followed by the messages it was read from: its own id comes back once the newest one is deleted.
    db.exec("DELETE FROM ai_blocks")
    assertEquals(1L, txns(setOf(2)))
    db.exec("DELETE FROM txn_sources WHERE txn_id = 3"); db.exec("DELETE FROM txns WHERE id = 3")
    item(9); txn(3, 900); source(3, 9)
    assertEquals("another payment under the same id is not the one the answer was made from", 0L, txns(setOf(3)))
    assertEquals(1L, txns(setOf(9)))
    item(4, at = 50)
    assertEquals(0L, items(setOf(4), since = 60))
  }

  @Test fun deletingAKeptOutSourceLeavesATombstoneSoItsTransactionStaysOutOfAskAi() {
    item(1, senderKey = "num:1")
    db.exec("INSERT INTO ai_blocks VALUES ('sender:num:1')")
    txn(1, 100); source(1, 1)
    item(2)
    txn(2, 200); source(2, 2)
    item(3, otpUntil = 99_999_999)
    item(4, pkg = "com.other")
    db.exec("INSERT INTO ai_blocks VALUES ('app:com.other')")
    assertEquals(1, db.run(ItemSql.keepNeverSent("pkg = ?"), 5L, smsApp))
    assertEquals(0, db.run(ItemSql.keepNeverSent("pkg = ?"), 5L, "com.other")) // kept out, but no transaction: nothing to keep
    db.exec("DELETE FROM items")
    db.exec("DELETE FROM ai_blocks")
    assertEquals(listOf(listOf<String?>("${ItemSql.NEVER_SENT_PREFIX}1", "5")), db.rows("SELECT hash, at FROM tombstones"))
    assertEquals(listOf(2L), askTxns())
  }

  // --- Home's Important ---

  @Test fun importantDropsAnOldBalanceTextAPastBillAndWhatIsDoneButKeepsSecurityAlertsAndWhatStillMatters() {
    val day = 86_400_000L
    val now = 100 * day
    fun high(id: Long, kind: String, daysAgo: Long, text: String = "m$id") {
      item(id, at = now - daysAgo * day, text = text)
      db.exec("INSERT INTO ai_results(item_id, kind, summary, importance, at) VALUES (?, ?, 's', 'high', 0)", id, kind)
    }
    fun todo(item: Long, due: Long?, done: Long = 0) = db.exec("INSERT INTO todos(item_id, text, due_at, done) VALUES (?, 't', ?, ?)", item, due, done)
    fun suggested(item: Long, due: Long) = db.exec("INSERT INTO suggestions(kind, title, item_id, due_at, dedupe_key, state, created_at, updated_at, expires_at) VALUES ('BILL', 't', ?, ?, ?, 'WAITING', 0, 0, 0)", item, due, "k$item")
    high(1, "account_alert", 5, "Your account balance is low: PKR 120")
    high(2, "account_alert", 1, "Your account balance is low: PKR 90")
    high(3, "message", 5)
    high(4, "bill", 5); suggested(4, now - 1)
    high(5, "bill", 5); suggested(5, now + day)
    high(6, "reminder", 5); todo(6, now - 1)
    high(7, "reminder", 5); todo(7, now - 1); todo(7, now + 1)
    high(8, "reminder", 5); todo(8, null, done = 1)
    high(9, "reminder", 5); todo(9, null)
    // Security alerts stay until the owner marks them done: not by age, not by a to-do's or suggestion's date, not by a balance in the same text.
    high(10, "account_alert", 30, "New login to your account from a new device")
    high(11, "account_alert", 5, "Card reported stolen and blocked. Available balance PKR 500"); todo(11, now - 1); suggested(11, now - 1)
    high(12, "account_alert", 5, "New sign-in on Example Phone")
    db.exec("INSERT INTO tombstones VALUES ('${ItemSql.HANDLED_PREFIX}' || 12, 0)")
    high(13, "account_alert", 5, "Unusual activity: was this you?"); todo(13, now - 1, done = 1)
    high(14, "message", 5); db.exec("INSERT INTO tombstones VALUES ('${ItemSql.HANDLED_PREFIX}' || 14, 0)")
    high(15, "account_alert", 5, "Your package has expired")   // neither a balance nor security: a week, like the rest
    high(16, "account_alert", 9, "Your package has expired")
    assertEquals(listOf(2L, 3L, 5L, 7L, 9L, 10L, 11L, 15L), db.ids("SELECT i.id FROM items i LEFT JOIN ai_results r ON r.item_id = i.id WHERE ${ItemSql.STILL_IMPORTANT} ORDER BY i.id", now - 7 * day, now - 2 * day, now, now))
    // SqlItemStore.HOME_IMPORTANT_SQL and HOME_ALERTS_SQL carry it (HomeImportantTest).
  }

  // --- Nexus's shares ---

  @Test fun nexusAskItemsAndIdsTakeTheFirstOnTimeAndPageById() {
    item(1, at = 100)
    item(2, at = 200, otpUntil = 99_999_999)
    item(3, at = 300)
    item(4, at = 400, pkg = "com.haroon.inflow")
    item(5, at = 500)
    val ids = ItemSql.nexusAskIds(0, 200, NexusShares.PAGE)!!
    assertEquals(listOf(3L, 5L), db.ids(ids.sql, *ids.array))
    val page = ItemSql.nexusAskItems(3, 0, 1)!!
    assertEquals(listOf(listOf<String?>("5", "App", "Ali", "m5", "500")), db.rows(page.sql, *page.array))
  }

  @Test fun nexusDebitsAreMoneyOutNotOwnSinceTheTimeAndOnlyTheNewestMaxCanBePaged() {
    txn(1, 100)
    txn(2, 200, direction = "IN")
    txn(3, 300, own = 1)
    txn(4, 50)
    txn(5, 400)
    fun debits(sinceId: Long, from: Long, limit: Int = 50) = LedgerSql.nexusDebits(sinceId, from, limit).let { db.ids(it.sql, *it.array) }
    assertEquals(listOf(1L, 5L), debits(0, 100))
    assertEquals(listOf(5L), debits(1, 100))
    assertEquals(listOf(1L), debits(0, 0, limit = 1).take(1).also { assertEquals(1, it.size) })
    db.exec("WITH RECURSIVE n(x) AS (SELECT 10 UNION ALL SELECT x + 1 FROM n WHERE x < ${10 + NexusShares.MAX_DEBITS}) INSERT INTO txns(id, direction, amount_minor, currency, account, at) SELECT x, 'OUT', 1, 'PKR', 'a', 1000 FROM n")
    val all = debits(0, 0, 10_000)
    assertEquals(NexusShares.MAX_DEBITS, all.size)
    assertEquals(11L, all.first())
  }

  // --- OTPs ---

  @Test fun theOtpSweepsReadOnlyUnmarkedItemsThatHoldADigitOrACodeWord() {
    item(1, text = "رقم ٤٥٦")
    item(2, text = "plain 456")
    item(3, text = "Your OTP is 1234")
    item(4, text = "۱۲۳", otpUntil = 5)
    item(5, pkg = gmail, sms = false, email = true, text = "subject", emailText = "Your Passcode")
    val digits = ItemSql.otpSweepCandidates()
    assertEquals(OtpSweep.DIGITS.size, digits.args.size)
    assertEquals(listOf(1L), db.ids(digits.sql, *digits.array))
    val stated = ItemSql.otpStatedCandidates()
    assertEquals(listOf(listOf<String?>("3", smsApp, "Your OTP is 1234"), listOf<String?>("5", gmail, "Your Passcode")), db.rows(stated.sql, *stated.array))
  }

  @Test fun anOtpIsExpiredOnlyOnceItsTimeIsUp() {
    item(1, otpUntil = 100)
    item(2, otpUntil = 101)
    item(3)
    assertEquals(listOf(1L), db.ids("SELECT id FROM items WHERE ${ItemSql.EXPIRED_OTP}", 100L))
    assertEquals(listOf(1L, 2L), db.ids("SELECT id FROM items WHERE ${ItemSql.EXPIRED_OTP} ORDER BY id", 101L))
  }
}
