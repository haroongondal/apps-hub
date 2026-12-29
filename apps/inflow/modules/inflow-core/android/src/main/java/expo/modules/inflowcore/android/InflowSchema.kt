package expo.modules.inflowcore.android

/**
 * The archive's schema, one list per version; SqlItemStore.ensureSchema runs each once, in order. Pure text, no Android, so the JVM
 * tests build the real tables in SQLite (ItemSqlTest, ItemSqlPropertyTest) and the Node test reads the lists (apps/inflow/tools/__tests__/schema-upgrade.test.mjs).
 */
object InflowSchema {
  /** Every schema list, in the order ensureSchema runs them on a new file (the v6 category rename has nothing to do on an empty one). */
  val ALL_SCHEMA get() = listOf(SCHEMA_V1, SCHEMA_V2, SCHEMA_V3, SCHEMA_V4, SCHEMA_V5, SCHEMA_V6, SCHEMA_V7, SCHEMA_V8, SCHEMA_V9, SCHEMA_V10, SCHEMA_V11, SCHEMA_V12, SCHEMA_V13, SCHEMA_V14, SCHEMA_V15, SCHEMA_V16).flatten()

  internal val SCHEMA_V1 = listOf(
    "CREATE TABLE IF NOT EXISTS items(id INTEGER PRIMARY KEY, hash TEXT NOT NULL UNIQUE, pkg TEXT NOT NULL, app_label TEXT NOT NULL, " +
      "sender TEXT, sender_key TEXT, conversation TEXT, conversation_key TEXT, title TEXT, text TEXT NOT NULL, " +
      "posted_at INTEGER NOT NULL, captured_at INTEGER NOT NULL, otp_expires_at INTEGER, " +
      "deleted_by_sender INTEGER NOT NULL DEFAULT 0, search TEXT NOT NULL)",
    "CREATE INDEX IF NOT EXISTS items_posted ON items(posted_at DESC)",
    "CREATE INDEX IF NOT EXISTS items_pkg ON items(pkg, posted_at DESC)",
    "CREATE INDEX IF NOT EXISTS items_conv ON items(conversation_key, posted_at DESC)",
    "CREATE INDEX IF NOT EXISTS items_otp ON items(otp_expires_at) WHERE otp_expires_at IS NOT NULL",
    "CREATE TABLE IF NOT EXISTS apps(pkg TEXT PRIMARY KEY, label TEXT NOT NULL, record INTEGER NOT NULL, keep_days INTEGER)",
    "CREATE TABLE IF NOT EXISTS sender_names(sender_key TEXT PRIMARY KEY, sender TEXT NOT NULL, name TEXT NOT NULL)",
    "CREATE TABLE IF NOT EXISTS tombstones(hash TEXT PRIMARY KEY, at INTEGER NOT NULL)",
    "CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v TEXT NOT NULL)",
  )

  // Not idempotent: ensureSchema runs it once, in the same transaction as the version bump.
  // items is rebuilt with AUTOINCREMENT (ids kept) because txn_sources.item_id has no foreign key: a deleted item's id must never come back.
  internal val SCHEMA_V2 = listOf(
    "CREATE TABLE items_new(id INTEGER PRIMARY KEY AUTOINCREMENT, hash TEXT NOT NULL UNIQUE, pkg TEXT NOT NULL, app_label TEXT NOT NULL, " +
      "sender TEXT, sender_key TEXT, conversation TEXT, conversation_key TEXT, title TEXT, text TEXT NOT NULL, " +
      "posted_at INTEGER NOT NULL, captured_at INTEGER NOT NULL, otp_expires_at INTEGER, " +
      "deleted_by_sender INTEGER NOT NULL DEFAULT 0, search TEXT NOT NULL, sms_hash TEXT)",
    "INSERT INTO items_new(id, hash, pkg, app_label, sender, sender_key, conversation, conversation_key, title, text, posted_at, " +
      "captured_at, otp_expires_at, deleted_by_sender, search) SELECT id, hash, pkg, app_label, sender, sender_key, conversation, " +
      "conversation_key, title, text, posted_at, captured_at, otp_expires_at, deleted_by_sender, search FROM items",
    "DROP TABLE items",
    "ALTER TABLE items_new RENAME TO items",
    "CREATE INDEX items_posted ON items(posted_at DESC)",
    "CREATE INDEX items_pkg ON items(pkg, posted_at DESC)",
    "CREATE INDEX items_conv ON items(conversation_key, posted_at DESC)",
    "CREATE INDEX items_otp ON items(otp_expires_at) WHERE otp_expires_at IS NOT NULL",
    "CREATE UNIQUE INDEX items_sms ON items(sms_hash) WHERE sms_hash IS NOT NULL",
    "CREATE TABLE txns(id INTEGER PRIMARY KEY, direction TEXT NOT NULL, amount_minor INTEGER NOT NULL, currency TEXT NOT NULL, " +
      "account TEXT NOT NULL, counterparty TEXT, tx_id TEXT, at INTEGER NOT NULL, " +
      "own INTEGER NOT NULL DEFAULT 0, own_set INTEGER NOT NULL DEFAULT 0, pair_id INTEGER)",
    "CREATE INDEX txns_at ON txns(at DESC, id DESC)",
    "CREATE INDEX txns_match ON txns(amount_minor, at)",
    "CREATE INDEX txns_txid ON txns(tx_id) WHERE tx_id IS NOT NULL",
    "CREATE TABLE txn_sources(txn_id INTEGER NOT NULL, item_id INTEGER NOT NULL UNIQUE, channel TEXT NOT NULL, tx_id TEXT, at INTEGER NOT NULL)",
    "CREATE INDEX txn_sources_txn ON txn_sources(txn_id)",
  )

  // Not idempotent, like v2: ensureSchema runs it once. email_hash/email_text hold a Gmail message and the notification it merged with.
  internal val SCHEMA_V3 = listOf(
    "ALTER TABLE items ADD COLUMN email_hash TEXT",
    "ALTER TABLE items ADD COLUMN email_text TEXT",
    "CREATE UNIQUE INDEX items_email ON items(email_hash) WHERE email_hash IS NOT NULL",
    "CREATE TABLE gmail_senders(query TEXT PRIMARY KEY, uid_validity INTEGER, last_uid INTEGER NOT NULL DEFAULT 0)",
  )

  // Not idempotent, like v2 and v3. ai_keys held the owner's API keys in this SQLCipher file (R23); nothing writes it since AI hub became Inflow's only AI, and AiSwitch deletes its rows after the first successful hub call.
  internal val SCHEMA_V4 = listOf(
    "CREATE TABLE ai_results(item_id INTEGER PRIMARY KEY, kind TEXT NOT NULL, summary TEXT NOT NULL, importance TEXT NOT NULL, tags TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL)",
    "CREATE TABLE ai_queue(item_id INTEGER PRIMARY KEY, at INTEGER NOT NULL, tries INTEGER NOT NULL DEFAULT 0)",
    "CREATE TABLE ai_blocks(block_key TEXT PRIMARY KEY)",
    "CREATE TABLE ai_keys(id INTEGER PRIMARY KEY AUTOINCREMENT, base_url TEXT NOT NULL, api_key TEXT NOT NULL)",
    "CREATE TABLE ai_spend(day TEXT PRIMARY KEY, usd REAL NOT NULL)",
    "CREATE TABLE todos(id INTEGER PRIMARY KEY AUTOINCREMENT, item_id INTEGER NOT NULL, text TEXT NOT NULL, due_at INTEGER, done INTEGER NOT NULL DEFAULT 0)",
    "CREATE INDEX todos_due ON todos(done, due_at)",
    "ALTER TABLE txns ADD COLUMN category TEXT",
    "ALTER TABLE txns ADD COLUMN label TEXT",
    "ALTER TABLE txns ADD COLUMN by_ai INTEGER NOT NULL DEFAULT 0",
  )

  // Not idempotent, like the others. chat_map: chat id -> contact name (R36). media: one row per stored file (the same bytes under two items are two files), its bytes live encrypted in filesDir/media (K4).
  internal val SCHEMA_V5 = listOf(
    "CREATE TABLE chat_map(tag TEXT PRIMARY KEY, name TEXT NOT NULL)",
    "CREATE TABLE media(id INTEGER PRIMARY KEY AUTOINCREMENT, item_id INTEGER NOT NULL, kind TEXT NOT NULL, mime TEXT NOT NULL, " +
      "size INTEGER NOT NULL, file TEXT NOT NULL, sha TEXT NOT NULL, at INTEGER NOT NULL, UNIQUE(item_id, sha))",
    "CREATE INDEX media_item ON media(item_id)",
  )

  // Not idempotent, like the others. category_set: the owner chose the category (no AI path changes it). category_tries: how often the categoriser has tried this txn.
  // reports: one row per period (a "so far" week is partial); json is the validated report, headline the notification line.
  internal val SCHEMA_V6 = listOf(
    "ALTER TABLE txns ADD COLUMN category_set INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE txns ADD COLUMN category_tries INTEGER NOT NULL DEFAULT 0",
    "CREATE TABLE reports(id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, period_start INTEGER NOT NULL, period_end INTEGER NOT NULL, " +
      "partial INTEGER NOT NULL, created_at INTEGER NOT NULL, status TEXT NOT NULL, message TEXT, tries INTEGER NOT NULL DEFAULT 0, headline TEXT, json TEXT)",
    "CREATE UNIQUE INDEX reports_period ON reports(kind, period_start, partial)",
  )

  // Not idempotent, like the others. sender_promo: the owner's choice per sender key (1 = Move to Promotions, 0 = Keep in my list); it wins over the AI-based rule.
  // items_sender serves the bank-name lookup of a short-code sender (an SMS notification merged by setSmsHash can have no conversation_key).
  internal val SCHEMA_V7 = listOf(
    "CREATE TABLE sender_promo(sender_key TEXT PRIMARY KEY, promo INTEGER NOT NULL)",
    "CREATE INDEX items_sender ON items(sender_key)",
  )

  // Not idempotent, like the others. ai_queue.fast: Autopilot's fast path marks a row it wants sent soon (queued(fastOnly) reads it).
  // suggestions: what Autopilot offers the owner. kind and state are enum names; no foreign key on item_id (retention deletes items, a suggestion outlives them until it expires).
  internal val SCHEMA_V8 = listOf(
    "ALTER TABLE ai_queue ADD COLUMN fast INTEGER NOT NULL DEFAULT 0",
    "CREATE TABLE suggestions(id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, title TEXT NOT NULL, item_id INTEGER NOT NULL, due_at INTEGER, " +
      "dedupe_key TEXT NOT NULL, state TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, expires_at INTEGER NOT NULL)",
    "CREATE INDEX suggestions_state ON suggestions(state)",
  )

  // Not idempotent, like the others. health_daily: one row per local day of Health Connect numbers (NULL = no data for that metric), never raw samples; no other query reads it.
  internal val SCHEMA_V9 = listOf(
    "CREATE TABLE health_daily(day TEXT PRIMARY KEY, steps INTEGER, sleep_minutes INTEGER, hr_avg INTEGER, hr_low INTEGER, updated_at INTEGER NOT NULL)",
  )

  // Not idempotent, like the others. Medicines (times "HH:MM,...", days ISO weekdays "1,...,7"), their dose log (taken, skipped, missed) and the journal; no other query reads them.
  internal val SCHEMA_V10 = listOf(
    "CREATE TABLE medicines(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, dose TEXT NOT NULL, times TEXT NOT NULL, days TEXT NOT NULL, " +
      "start_day TEXT NOT NULL, end_day TEXT, active INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL)",
    "CREATE TABLE dose_log(medicine_id INTEGER NOT NULL, due_at INTEGER NOT NULL, status TEXT NOT NULL, marked_at INTEGER NOT NULL, PRIMARY KEY(medicine_id, due_at))",
    "CREATE TABLE journal(id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, mood INTEGER NOT NULL, tags TEXT NOT NULL, note TEXT NOT NULL, created_at INTEGER NOT NULL)",
    "CREATE INDEX journal_at ON journal(at)",
  )

  // Not idempotent, like the others. receipt_links: the Nexus receipt the owner linked to a payment (LINK_RECEIPT), one per transaction; only Nexus's opaque item id is kept.
  // No foreign key, like txn_sources: SqlLedgerStore.deleteTxn deletes a transaction's link with it, because a txns id can come back (no AUTOINCREMENT).
  internal val SCHEMA_V11 = listOf(
    "CREATE TABLE receipt_links(txn_id INTEGER PRIMARY KEY, nexus_item TEXT NOT NULL, linked_at INTEGER NOT NULL)",
  )

  // Not a table change: SearchText folds more since 2026-12-02 (heh and yeh forms, native digits, soft hyphen), so every saved search
  // text is folded again, in the background and resumable (SearchRefold, started from StoreHolder.backfill), from the first item.
  // The key is SearchRefold.CURSOR_KEY (schema-upgrade.test.mjs checks they agree).
  internal val SCHEMA_V12 = listOf(
    "INSERT OR REPLACE INTO meta(k, v) VALUES ('searchRefoldCursor', '0')",
  )

  // Not a table change: chat items some apps timed in microseconds (Recent chats showed the year 58916, 2026-12-17) get their time back,
  // by NotificationParser.messageTime's rule with the capture time standing in for the post time (86400000 = MAX_AHEAD_MS).
  internal val SCHEMA_V13 = listOf(
    "UPDATE items SET posted_at = CASE WHEN posted_at / 1000 <= captured_at + 86400000 THEN posted_at / 1000 ELSE captured_at END " +
      "WHERE posted_at > captured_at + 86400000",
  )

  // Not idempotent, like the others. "What was this for?" on Money (WhatFor). person_rules: the category the owner asked Inflow to keep using for one
  // person (MoneyTotals.partyKey), and since when. txns.asked: answered or put away, never asked again. txns.by_rule: the category came from person_rules.
  // Who the owner pays, and for what: only SqlLedgerStore reads the table, so it is in no export, share, widget or AI request (WhatForSqlTest).
  internal val SCHEMA_V14 = listOf(
    "CREATE TABLE person_rules(person TEXT PRIMARY KEY, category TEXT NOT NULL, since INTEGER NOT NULL)",
    "ALTER TABLE txns ADD COLUMN asked INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE txns ADD COLUMN by_rule INTEGER NOT NULL DEFAULT 0",
  )

  // Not idempotent, like the others. category_rules: "always this category" for a name (kind 'name', pattern MoneyTotals.partyKey) or for words in
  // the message (kind 'words', pattern WhatFor.phrase), money out and in apart. person_rules is copied into it and kept in step
  // (SqlLedgerStore.putRuleSql), because a build from before v15 put back on this file reads it for every new payment. txns.rule_words: the words of the rule that sorted the payment.
  // As private as person_rules was: only SqlLedgerStore reads it (WhatForSqlTest).
  internal val SCHEMA_V15 = listOf(
    "CREATE TABLE category_rules(kind TEXT NOT NULL, pattern TEXT NOT NULL, direction TEXT NOT NULL, category TEXT NOT NULL, since INTEGER NOT NULL, PRIMARY KEY(kind, pattern, direction))",
    "INSERT INTO category_rules(kind, pattern, direction, category, since) SELECT 'name', person, 'OUT', category, since FROM person_rules",
    "ALTER TABLE txns ADD COLUMN rule_words TEXT",
  )

  // Not idempotent, like the others. Money > Stocks. stock_senders: the senders the owner said write about their stocks. stock_events: what their messages
  // say was traded or paid, quantity and price as plain decimals. stock_reads: which messages were read (done), failed (tries) or held something not sure
  // enough to save (unsure). stock_moved: the AI's payments that left the totals when the owner marked the sender, so they can go back.
  // stock_held: what the AI read as money in their messages since (AiMoney), out of the ledger; it is counted when the owner stops.
  // No foreign keys, like txn_sources: an item's rows go with it (SqlItemStore.forgetAi), a payment's with it (SqlLedgerStore.deleteTxn).
  // In no export, report, share, widget or Ask request (StockSqlTest).
  internal val SCHEMA_V16 = listOf(
    "CREATE TABLE stock_senders(sender_key TEXT PRIMARY KEY, since INTEGER NOT NULL)",
    "CREATE TABLE stock_events(id INTEGER PRIMARY KEY AUTOINCREMENT, item_id INTEGER NOT NULL, kind TEXT NOT NULL, name TEXT, quantity TEXT, price TEXT, amount_minor INTEGER, currency TEXT NOT NULL)",
    "CREATE INDEX stock_events_item ON stock_events(item_id)",
    "CREATE TABLE stock_reads(item_id INTEGER PRIMARY KEY, tries INTEGER NOT NULL DEFAULT 0, done INTEGER NOT NULL DEFAULT 0, unsure INTEGER NOT NULL DEFAULT 0)",
    "CREATE TABLE stock_moved(txn_id INTEGER PRIMARY KEY, sender_key TEXT NOT NULL)",
    "CREATE TABLE stock_held(item_id INTEGER PRIMARY KEY, direction TEXT NOT NULL, own INTEGER NOT NULL, amount_minor INTEGER NOT NULL, currency TEXT NOT NULL, account TEXT, counterparty TEXT, category TEXT NOT NULL)",
  )
}
