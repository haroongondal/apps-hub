package expo.modules.inflowcore.android

import expo.modules.inflowcore.core.AiChannels
import expo.modules.inflowcore.core.AutopilotAccess
import expo.modules.inflowcore.core.NexusShares
import expo.modules.inflowcore.core.OtpSweep

/** A statement and its arguments in bind order. */
class Bound(val sql: String, val args: List<Any?>) {
  val array: Array<Any?> get() = args.toTypedArray()
}

/**
 * The archive's schema and the SQL that decides what may leave Inflow (the AI queue, Ask AI, the link provider's shares), with the
 * order its values are bound in. Pure text, no Android: SqlItemStore and SqlLedgerStore run it on the phone, and the JVM tests run the
 * same text against SQLite (ItemSqlTest, ItemSqlPropertyTest).
 */
object ItemSql {
  // What may be sent to the AI (R29 and the global constraint): the app records, and neither the app nor the sender is blocked.
  const val SENDABLE = "COALESCE((SELECT a.record FROM apps a WHERE a.pkg = i.pkg), 1) = 1 " +
    "AND NOT EXISTS (SELECT 1 FROM ai_blocks b WHERE b.block_key = 'app:' || i.pkg) " +
    "AND (i.sender_key IS NULL OR NOT EXISTS (SELECT 1 FROM ai_blocks b WHERE b.block_key = 'sender:' || i.sender_key))"
  // R44: only SMS and email go to the AI. sms_hash/email_hash cover the default SMS app and Gmail whatever the package; the package list is AiChannels.PKGS.
  val SMS_OR_EMAIL_TERMS = "i.sms_hash IS NOT NULL OR i.email_hash IS NOT NULL OR i.pkg IN (${AiChannels.SQL_LIST})"
  val SMS_OR_EMAIL = "($SMS_OR_EMAIL_TERMS)"
  const val NEVER_SENT_PREFIX = "nosend:"
  val NEVER_SEND_FILTER = "i.otp_expires_at IS NULL AND $SMS_OR_EMAIL AND $SENDABLE"
  // Ask AI's words (in the normalised search text) and sender (the saved name or the sender as it arrived), one ? each.
  const val ASK_WORD = "i.search LIKE ? ESCAPE '\\'"
  const val ASK_SENDER = "(COALESCE(n.name, '') || ' ' || COALESCE(i.sender, '')) LIKE ? ESCAPE '\\'"
  /** Tombstone key prefix of an Important item the owner marked done. */
  const val HANDLED_PREFIX = "handled:"

  private const val ITEM_WORDS = "(COALESCE(i.title, '') || ' ' || COALESCE(i.email_text, i.text))"
  private fun like(x: String, words: List<String>) = words.joinToString(" OR ", "(", ")") { "$x LIKE '%$it%'" }

  /**
   * A new login, a stolen card and the like. The AI's one-sentence summary may use any of these words; the message itself only the plain ones,
   * because banks end ordinary texts with "never share your password" and "beware of fraud".
   */
  val SECURITY_ALERT = "(r.kind = 'account_alert' AND (" +
    like("r.summary", listOf("login", "log-in", "logged in", "sign-in", "signed in", "new device", "password", "security", "suspicious", "unusual", "unauthori", "fraud", "stolen", "lost card", "blocked", "locked", "hacked", "compromised")) +
    " OR " + like(ITEM_WORDS, listOf("new login", "new log-in", "new sign-in", "new device", "unusual activity", "suspicious", "unauthori", "stolen", "was this you", "password was changed", "password has been changed")) + "))"
  private val BALANCE = like("(COALESCE(r.summary, '') || ' ' || $ITEM_WORDS)", listOf("balance", "بیلنس"))

  /** Neither marked done nor finished as a to-do. */
  const val NOT_DONE = "NOT EXISTS (SELECT 1 FROM tombstones h WHERE h.hash = '$HANDLED_PREFIX' || i.id) " +
    "AND (NOT EXISTS (SELECT 1 FROM todos d WHERE d.item_id = i.id) OR EXISTS (SELECT 1 FROM todos d WHERE d.item_id = i.id AND d.done = 0))"

  /**
   * Home's Important leaves out what is out of date (`r` is the item's AI result). What the owner marked done, or finished as a to-do, goes. A
   * security alert goes only that way. The rest stays a week at most: a balance, a payment or a parcel two days, and nothing whose to-dos, bill or
   * event are past. The ?s: a week ago, two days ago, then now twice.
   */
  val STILL_IMPORTANT = "$NOT_DONE AND ($SECURITY_ALERT OR (i.posted_at >= ? " +
    "AND (NOT (r.kind IN ('money', 'delivery') OR (r.kind = 'account_alert' AND $BALANCE)) OR i.posted_at >= ?) " +
    "AND (NOT EXISTS (SELECT 1 FROM todos d WHERE d.item_id = i.id) OR EXISTS (SELECT 1 FROM todos d WHERE d.item_id = i.id AND d.done = 0 AND (d.due_at IS NULL OR d.due_at >= ?))) " +
    "AND NOT EXISTS (SELECT 1 FROM suggestions s WHERE s.item_id = i.id AND s.due_at < ?)))"
  // Nexus's ask_items and ask_ids: Ask AI's filter (never the picked-chat exception), posted after the first AI key, never Strongroom or Inflow, paged by id (two ?: since-id, first-key time).
  val NEXUS_ASK_WHERE = "i.id > ? AND i.posted_at >= ? AND i.pkg NOT IN (${AutopilotAccess.SQL_LIST}) AND $NEVER_SEND_FILTER"
  val NEXUS_ASK_ITEMS_SQL = "SELECT i.id, i.app_label, COALESCE(n.name, i.sender), substr(COALESCE(i.email_text, i.text), 1, ${NexusShares.MAX_TEXT}), i.posted_at " +
    "FROM items i LEFT JOIN sender_names n ON n.sender_key = i.sender_key WHERE $NEXUS_ASK_WHERE ORDER BY i.id LIMIT ?"
  val NEXUS_ASK_IDS_SQL = "SELECT i.id FROM items i WHERE $NEXUS_ASK_WHERE ORDER BY i.id LIMIT ?"

  // R44's one exception: NEVER_SEND_FILTER with the owner's picked conversations ("pkg|conversationKey") also eligible, bound as parameters (one ? each, after the posted_at one). Only the queue uses it.
  fun queueFilter(picked: Int): String {
    val pickedChat = if (picked == 0) "0" else "(i.pkg || '|' || i.conversation_key) IN (${List(picked) { "?" }.joinToString(",")})"
    // NEVER_SHARE (Strongroom, Inflow) never reaches the AI or Deputy, picked or not; constants, so no bind order changes.
    return "i.otp_expires_at IS NULL AND ($SMS_OR_EMAIL_TERMS OR $pickedChat) AND i.pkg NOT IN (${AutopilotAccess.SQL_LIST}) AND $SENDABLE"
  }

  private fun queueFrom(filter: String) = "FROM ai_queue q JOIN items i ON i.id = q.item_id LEFT JOIN sender_names n ON n.sender_key = i.sender_key " +
    "WHERE i.posted_at >= ? AND $filter"

  // The send-time filter (also behind queuedCount): the item still exists, is no OTP, is SMS or email (R44), was posted after AI was first turned on
  // (`since`, null while it never was: then nothing is pruned, read or counted), its app records, and neither app nor sender is blocked.
  // A row that fails it is deleted first, so an item blocked or left out at send time can never go out later (unblocking does not bring it back).
  fun queuePrune(since: Long?, picked: List<String>): Bound? = since?.let {
    Bound("DELETE FROM ai_queue WHERE item_id NOT IN (SELECT i.id FROM items i WHERE i.posted_at >= ? AND ${queueFilter(picked.size)})", listOf(it) + picked)
  }

  // Columns: id, app label, name, title, text, posted_at, conversation, from the owner, conversation key, package, not SMS or email (a picked chat).
  fun queued(since: Long?, picked: List<String>, limit: Int, fastOnly: Boolean): Bound? = since?.let {
    Bound(
      "SELECT i.id, i.app_label, COALESCE(n.name, i.sender), i.title, COALESCE(i.email_text, i.text), i.posted_at, i.conversation, lower(i.sender) = 'you', i.conversation_key, i.pkg, NOT $SMS_OR_EMAIL " +
        "${queueFrom(queueFilter(picked.size))}${if (fastOnly) " AND q.fast = 1" else ""} ORDER BY q.at, q.item_id LIMIT ?",
      listOf(it) + picked + limit.toLong(),
    )
  }

  fun queuedCount(since: Long?, picked: List<String>): Bound? = since?.let {
    Bound("SELECT COUNT(*) ${queueFrom(queueFilter(picked.size))}", listOf(it) + picked)
  }

  // The provider's one item read: the send queue's filter (which also leaves out NEVER_SHARE), and only while a live REPLY suggestion names the item, so full text never leaves in bulk. Every value is bound.
  fun autopilotItem(id: Long, now: Long, picked: List<String>) = Bound(
    "SELECT i.id, i.app_label, i.pkg, COALESCE(n.name, i.sender), i.conversation, COALESCE(i.email_text, i.text), i.posted_at " +
      "FROM items i LEFT JOIN sender_names n ON n.sender_key = i.sender_key " +
      "WHERE i.id = ? AND ${queueFilter(picked.size)} " +
      "AND EXISTS (SELECT 1 FROM suggestions s WHERE s.item_id = i.id AND s.kind = 'REPLY' AND s.state IN ('WAITING','STARTED') AND s.expires_at > ?)",
    listOf<Any?>(id) + picked + now,
  )

  // Pay with Deputy: the sender's name only, never the message text, and nothing from an app on the never-share list.
  fun billPayee(itemId: Long): Bound {
    val never = AutopilotAccess.NEVER_SHARE.toList()
    return Bound(
      "SELECT COALESCE(n.name, i.sender) FROM items i LEFT JOIN sender_names n ON n.sender_key = i.sender_key WHERE i.id = ? AND i.pkg NOT IN (${never.joinToString(",") { "?" }})",
      listOf<Any?>(itemId) + never,
    )
  }

  /**
   * Ask AI: the newest `limit` items in the range that pass the never-send filter and were posted after the first key. `pkgs` empty = every app.
   * [words] and [sender] are LIKE patterns (Ask.wordTerms, Ask.senderTerms), each ANDed on, so they only narrow; they apply before the limit.
   * Columns: app label, name, posted_at, summary, text, id.
   */
  fun askItems(from: Long, to: Long, pkgs: List<String>, since: Long, limit: Int, words: List<String> = emptyList(), sender: List<String> = emptyList()): Bound {
    val where = StringBuilder("i.posted_at BETWEEN ? AND ? AND i.posted_at >= ? AND $NEVER_SEND_FILTER")
    val args = mutableListOf<Any?>(from, to, since)
    if (pkgs.isNotEmpty()) {
      where.append(" AND i.pkg IN (${pkgs.joinToString(",") { "?" }})")
      args.addAll(pkgs)
    }
    for (term in words) {
      where.append(" AND $ASK_WORD")
      args += term
    }
    for (term in sender) {
      where.append(" AND $ASK_SENDER")
      args += term
    }
    args += limit.toLong()
    return Bound(
      "SELECT i.app_label, COALESCE(n.name, i.sender), i.posted_at, r.summary, COALESCE(i.email_text, i.text), i.id " +
        "FROM items i LEFT JOIN sender_names n ON n.sender_key = i.sender_key LEFT JOIN ai_results r ON r.item_id = i.id " +
        "WHERE $where ORDER BY i.posted_at DESC, i.id DESC LIMIT ?",
      args,
    )
  }

  /** How many of these messages Ask AI may still send: askItems' own filter, so one that is gone, a code or kept back since does not count. */
  fun sendableCount(ids: Set<Long>, since: Long) =
    Bound("SELECT COUNT(*) FROM items i WHERE i.id IN (${ids.joinToString(",") { "?" }}) AND i.posted_at >= ? AND $NEVER_SEND_FILTER", ids.toList() + since)

  // Like Ask AI: nothing saved before the first AI key, and nothing at all before there is one (`since` null).
  fun nexusAskItems(sinceId: Long, since: Long?, limit: Int): Bound? = since?.let { Bound(NEXUS_ASK_ITEMS_SQL, listOf(sinceId, it, limit.toLong())) }

  fun nexusAskIds(sinceId: Long, since: Long?, limit: Int): Bound? = since?.let { Bound(NEXUS_ASK_IDS_SQL, listOf(sinceId, it, limit.toLong())) }

  /** OtpSweep's candidates: not yet marked, text holding an Urdu or Arabic digit (one bound instr per digit). Columns: id, pkg, text. */
  fun otpSweepCandidates() = Bound(
    "SELECT id, pkg, text FROM items WHERE otp_expires_at IS NULL AND (${OtpSweep.DIGITS.joinToString(" OR ") { "instr(text, ?) > 0" }})",
    OtpSweep.DIGITS.toList(),
  )

  /** OtpSweep's second sweep: not yet marked, the text (an email's full text when it has one) holding a code word (one bound instr each). */
  fun otpStatedCandidates() = Bound(
    "SELECT id, pkg, COALESCE(email_text, text) FROM items WHERE otp_expires_at IS NULL AND (${OtpSweep.STATED_WORDS.joinToString(" OR ") { "instr(lower(COALESCE(email_text, text)), ?) > 0" }})",
    OtpSweep.STATED_WORDS.toList(),
  )

  /** An OTP whose time is up (one ?: now). */
  const val EXPIRED_OTP = "otp_expires_at IS NOT NULL AND otp_expires_at <= ?"

  // A transaction's never-send decision is read through its source item, which a deletion removes. Before the item goes, a tombstone is left
  // for each source the owner kept from the AI (OTP, blocked app, sender or recording), so Ask AI still withholds the transaction.
  // Keyed by item id: items is AUTOINCREMENT, so the id is never reused. Arguments: the time, then the deletion's own.
  fun keepNeverSent(where: String) =
    "INSERT OR IGNORE INTO tombstones(hash, at) SELECT '$NEVER_SENT_PREFIX' || i.id, ? FROM items i " +
      "WHERE i.id IN (SELECT id FROM items WHERE $where) AND i.id IN (SELECT item_id FROM txn_sources) AND NOT ($NEVER_SEND_FILTER)"
}

/** The ledger's SQL that decides what may leave Inflow (Ask AI's transactions, Nexus's debits), with its bind order. Pure text, like ItemSql. */
object LedgerSql {
  // Columns: id, direction, amount, currency, account, counterparty, tx id, at, own, own set, pair id, channels, category, label, by AI, category set, asked, by rule, the rule's words, source items.
  fun txns(where: String) =
    "SELECT t.id, t.direction, t.amount_minor, t.currency, t.account, t.counterparty, t.tx_id, t.at, t.own, t.own_set, t.pair_id, " +
      "(SELECT group_concat(channel) FROM txn_sources s WHERE s.txn_id = t.id), t.category, t.label, t.by_ai, t.category_set, t.asked, t.by_rule, t.rule_words, " +
      "(SELECT group_concat(item_id) FROM txn_sources s WHERE s.txn_id = t.id) FROM txns t WHERE $where"

  // The channel column is a comma list; ',NOTIFICATION,' is a source that was a bare push (WhatsApp, a bank app), whatever became of its item.
  const val PUSH_SOURCE = "instr(',' || p.channel || ',', ',NOTIFICATION,') > 0"

  /**
   * Ask AI (R35): the newest `limit` non-own transactions in the range, of any age (not only since the first key). One with a
   * source that is an OTP, or belongs to an app, sender or recording the owner kept from the AI, is left out. R44 also reads the source's
   * stored channel, which outlives a deleted item: a transaction with a push (NOTIFICATION) source is never sent, even once that item is gone.
   * This is about ledger rows and totals only: the bank's own SMS or email about such a payment is a message like any other and may go (askItems).
   */
  private val ASK_TXN = "t.own = 0 AND NOT EXISTS (SELECT 1 FROM txn_sources s JOIN items i ON i.id = s.item_id " +
    "WHERE s.txn_id = t.id AND NOT (${ItemSql.NEVER_SEND_FILTER})) AND NOT EXISTS (SELECT 1 FROM txn_sources p WHERE p.txn_id = t.id AND $PUSH_SOURCE) " +
    "AND NOT EXISTS (SELECT 1 FROM txn_sources k JOIN tombstones n ON n.hash = '${ItemSql.NEVER_SENT_PREFIX}' || k.item_id WHERE k.txn_id = t.id)"
  val ASK_TXNS_WHERE = "$ASK_TXN AND t.at BETWEEN ? AND ? ORDER BY t.at DESC, t.id DESC LIMIT ?"

  /** Jarvis's flag: which payments of the range Ask AI may send, by the same rule. */
  fun sendableIds(from: Long, to: Long) = Bound("SELECT t.id FROM txns t WHERE $ASK_TXN AND t.at >= ? AND t.at < ?", listOf(from, to))

  fun askTxns(from: Long, to: Long, limit: Int) = Bound(txns(ASK_TXNS_WHERE), listOf(from, to, limit.toLong()))

  /** How many of these messages are still behind a transaction Ask AI may send. By message, because a deleted transaction's id can come back. */
  fun sendableCount(items: Set<Long>) =
    Bound("SELECT COUNT(*) FROM txn_sources b JOIN txns t ON t.id = b.txn_id WHERE b.item_id IN (${items.joinToString(",") { "?" }}) AND $ASK_TXN", items.toList())

  // Nexus's debits: money out, own transfers left out, since a time; only the newest MAX_DEBITS by id can ever be paged through.
  val NEXUS_DEBITS_WHERE = "t.id > ? AND t.id IN (SELECT id FROM txns WHERE direction = 'OUT' AND own = 0 AND at >= ? ORDER BY id DESC LIMIT ${NexusShares.MAX_DEBITS}) ORDER BY t.id LIMIT ?"

  fun nexusDebits(sinceId: Long, from: Long, limit: Int) = Bound(txns(NEXUS_DEBITS_WHERE), listOf(sinceId, from, limit.toLong()))
}
