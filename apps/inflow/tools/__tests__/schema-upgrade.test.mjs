import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

// Inflow's archive (SQLCipher) upgraded from each older schema version to the current one with filled data. The Kotlin store
// needs Android (SQLCipher), so this reads the exact statement lists from InflowSchema.kt and runs them, in the order
// ensureSchema runs them, through SQLite in Node (SQLCipher is SQLite plus encryption). The v5 WhatsApp repair is Kotlin
// logic (LegacyRepair, covered by LegacyRepairTest) and is not run here.
const core = join(import.meta.dirname, '..', '..', 'modules', 'inflow-core', 'android', 'src', 'main', 'java', 'expo', 'modules', 'inflowcore');
const store = readFileSync(join(core, 'android', 'SqlItemStore.kt'), 'utf8');
const migration = readFileSync(join(core, 'android', 'InflowMigration.kt'), 'utf8');
const schemaFile = readFileSync(join(core, 'android', 'InflowSchema.kt'), 'utf8');
const categories = readFileSync(join(core, 'core', 'Categories.kt'), 'utf8');

/** Kotlin string literals from `from` up to the closing bracket, joined where `+` concatenates them. */
function kotlinStrings(src, from) {
  const out = [];
  let cur = null;
  let depth = 1;
  for (let i = from; i < src.length; i++) {
    const c = src[i];
    if (c === '"') {
      let s = '';
      for (i++; src[i] !== '"'; i++) {
        if (src[i] === '\\') {
          const n = src[++i];
          if (n === 'u') {
            s += String.fromCharCode(parseInt(src.slice(i + 1, i + 5), 16));
            i += 4;
          } else s += { n: '\n', t: '\t' }[n] ?? n;
        } else if (src[i] === '$') throw new Error('a string template in a schema list: extend the reader');
        else s += src[i];
      }
      cur = (cur ?? '') + s;
    } else if (c === ',' && depth === 1) {
      if (cur !== null) out.push(cur);
      cur = null;
    } else if (c === '(') depth++;
    else if (c === ')' && --depth === 0) {
      if (cur !== null) out.push(cur);
      return out;
    } else if (c === '/' && src[i + 1] === '/') i = src.indexOf('\n', i);
  }
  throw new Error('unclosed list');
}

const list = (src, name) => {
  const m = new RegExp(`val ${name}(?::[^=]+)? = (?:listOf|mapOf)\\(`).exec(src);
  assert.ok(m, `${name} not found`);
  return kotlinStrings(src, m.index + m[0].length);
};

const VERSION = Number(/const val SCHEMA_VERSION = (\d+)/.exec(migration)[1]);
const SCHEMA = Object.fromEntries(Array.from({ length: VERSION }, (_, i) => [i + 1, list(schemaFile, `SCHEMA_V${i + 1}`)]));
const IN = list(categories, 'IN');
const RENAMED = list(categories, 'RENAMED'); // each entry is the pair joined; RENAMED_PAIRS splits them
const RENAMED_PAIRS = [...categories.matchAll(/"([^"]+)" to "([^"]+)"/g)].map((m) => [m[1], m[2]]);
const V6_RENAME = /internal const val V6_RENAME = "([^"]+)"/.exec(migration)[1];
const V6_CLEAR_IN = /internal val V6_CLEAR_IN = "([^"]+)\$\{Categories\.IN\.joinToString \{ "\?" \}\}\)"/.exec(migration)[1] + `${IN.map(() => '?').join(', ')})`;

test('the reader sees every schema list and ensureSchema runs each once, in order, inside one transaction', () => {
  assert.equal(VERSION, 16);
  assert.equal(RENAMED.length, 3);
  for (let v = 1; v <= VERSION; v++) assert.ok(SCHEMA[v].length > 0, `SCHEMA_V${v}`);
  const body = migration.slice(migration.indexOf('fun upgrade('));
  const steps = [...body.matchAll(/if \(db\.version < (\d+)\)[^\n]*\n?\s*(?:\{\s*)?InflowSchema\.SCHEMA_V(\d+)\.forEach \{ db\.exec\(it\) \}/g)].map((m) => [Number(m[1]), Number(m[2])]);
  assert.deepEqual(steps, Array.from({ length: VERSION }, (_, i) => [i + 1, i + 1]));
  assert.ok(body.indexOf('db.version = SCHEMA_VERSION') > body.indexOf('SCHEMA_V16.forEach'));
  assert.match(body, /if \(db\.version < 6\) \{\s*InflowSchema\.SCHEMA_V6\.forEach \{ db\.exec\(it\) \}\s*migrateCategories\(db\)/);
  // ensureSchema holds the one transaction around the whole upgrade.
  const ensure = store.slice(store.indexOf('private fun ensureSchema'));
  const tx = ensure.indexOf('db.beginTransaction()');
  assert.ok(tx > 0 && tx < ensure.indexOf('InflowMigration.upgrade(') && ensure.indexOf('db.setTransactionSuccessful()') > ensure.indexOf('InflowMigration.upgrade('));
});

/** What ensureSchema does to a database at `from`: every later list in one transaction, the v6 renames after SCHEMA_V6. */
function ensureSchema(db) {
  const from = db.prepare('PRAGMA user_version').get().user_version;
  if (from >= VERSION) return;
  db.exec('BEGIN');
  try {
    for (let v = from + 1; v <= VERSION; v++) {
      for (const sql of SCHEMA[v]) db.exec(sql);
      if (v === 6) {
        for (const [old, now] of RENAMED_PAIRS) db.prepare(V6_RENAME).run(now, old);
        db.prepare(V6_CLEAR_IN).run(...IN);
      }
    }
    db.exec(`PRAGMA user_version = ${VERSION}`);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

// Rows a phone at each version holds, written with that version's columns only.
const FILL = {
  1: [
    "INSERT INTO items(id, hash, pkg, app_label, sender, sender_key, conversation, conversation_key, title, text, posted_at, captured_at, otp_expires_at, search) VALUES " +
      "(3, 'h3', 'com.google.android.apps.messaging', 'Messages', 'MEEZAN', 'num:8079', NULL, 'num:8079', 'MEEZAN', 'PKR 1,250.00 debited from A/C **1234 at FOODPANDA', 1764000000000, 1764000000100, NULL, 'meezan pkr 1250 debited foodpanda'), " +
      "(5, 'h5', 'com.whatsapp', 'WhatsApp', 'امی', 'wa:ammi', 'امی', 'wa:ammi', 'امی', 'کھانا کھا لیا؟ 🍲', 1764000100000, 1764000100100, NULL, 'کھانا کھا لیا'), " +
      "(8, 'h8', 'com.google.android.apps.messaging', 'Messages', 'HBL', 'num:4250', NULL, 'num:4250', 'HBL', 'Your OTP is 482913', 1764000200000, 1764000200100, 1764000800000, 'your otp is 482913')",
    "INSERT INTO apps(pkg, label, record, keep_days) VALUES ('com.whatsapp', 'WhatsApp', 1, NULL), ('com.instagram.android', 'Instagram', 0, 30)",
    "INSERT INTO sender_names(sender_key, sender, name) VALUES ('num:8079', 'MEEZAN', 'Meezan Bank')",
    "INSERT INTO tombstones(hash, at) VALUES ('gone', 1763000000000)",
    "INSERT INTO meta(k, v) VALUES ('aiSince', '1763900000000')",
  ],
  2: [
    "UPDATE items SET sms_hash = 'sms-3' WHERE id = 3",
    "INSERT INTO txns(id, direction, amount_minor, currency, account, counterparty, tx_id, at, own, own_set) VALUES " +
      "(1, 'OUT', 125000, 'PKR', 'Meezan 1234', 'FOODPANDA', NULL, 1764000000000, 0, 0), (2, 'IN', 5000000, 'PKR', 'Meezan 1234', 'Employer', 'TX9', 1764100000000, 0, 0)",
    "INSERT INTO txn_sources(txn_id, item_id, channel, tx_id, at) VALUES (1, 3, 'sms', NULL, 1764000000000)",
  ],
  3: [
    "UPDATE items SET email_hash = 'e-5', email_text = 'Long email body' WHERE id = 5",
    "INSERT INTO gmail_senders(query, uid_validity, last_uid) VALUES ('from:bank@meezan.com', 7, 120)",
  ],
  4: [
    "INSERT INTO ai_results(item_id, kind, summary, importance, tags, at) VALUES (3, 'transaction', 'Paid Foodpanda 1,250', 'normal', 'money', 1764000300000)",
    "INSERT INTO ai_queue(item_id, at, tries) VALUES (5, 1764000100000, 2)",
    "INSERT INTO ai_blocks(block_key) VALUES ('app:com.instagram.android')",
    "INSERT INTO ai_keys(base_url, api_key) VALUES ('https://generativelanguage.googleapis.com', 'old-key')",
    "INSERT INTO todos(item_id, text, due_at, done) VALUES (5, 'Call Ammi back', 1764200000000, 0), (0, 'Pay rent', NULL, 1)",
    "UPDATE txns SET category = 'Food', label = 'Dinner', by_ai = 1 WHERE id = 1",
    "UPDATE txns SET category = 'Food' WHERE id = 2",
  ],
  5: [
    "INSERT INTO chat_map(tag, name) VALUES ('chat:1', 'Family')",
    "INSERT INTO media(item_id, kind, mime, size, file, sha, at) VALUES (5, 'image', 'image/jpeg', 2048, 'm1.bin', 'abc', 1764000100000)",
  ],
  6: [
    "UPDATE txns SET category_set = 1 WHERE id = 1",
    "INSERT INTO reports(kind, period_start, period_end, partial, created_at, status, headline, json) VALUES ('weekly', 1763337600000, 1763942400000, 0, 1763942500000, 'done', 'Spent less on food', '{}')",
  ],
  7: ["INSERT INTO sender_promo(sender_key, promo) VALUES ('num:4250', 1)"],
  8: [
    "UPDATE ai_queue SET fast = 1 WHERE item_id = 5",
    "INSERT INTO suggestions(kind, title, item_id, due_at, dedupe_key, state, created_at, updated_at, expires_at) VALUES ('REPLY', 'Reply to Ammi', 5, NULL, 'reply:5', 'WAITING', 1764000100000, 1764000100000, 1764604900000)",
  ],
  9: ["INSERT INTO health_daily(day, steps, sleep_minutes, hr_avg, hr_low, updated_at) VALUES ('2026-11-30', 8123, 412, 71, 55, 1764500000000)"],
  10: [
    "INSERT INTO medicines(name, dose, times, days, start_day, created_at) VALUES ('Panadol', '500 mg', '08:00,20:00', '1,2,3,4,5,6,7', '2026-11-01', 1764000000000)",
    "INSERT INTO dose_log(medicine_id, due_at, status, marked_at) VALUES (1, 1764475200000, 'taken', 1764475300000)",
    "INSERT INTO journal(at, mood, tags, note, created_at) VALUES (1764475200000, 4, 'sleep', 'نیند اچھی آئی', 1764475200000)",
  ],
  11: ["INSERT INTO receipt_links(txn_id, nexus_item, linked_at) VALUES (1, 'r0000000000000rr', 1764500000000)"],
  12: [],
  13: [],
  14: ["INSERT INTO person_rules(person, category, since) VALUES ('example person', 'Family', 1764500000000)", 'UPDATE txns SET asked = 1, by_rule = 1 WHERE id = 1'],
  15: [
    "INSERT INTO category_rules(kind, pattern, direction, category, since) VALUES ('name', 'example person', 'OUT', 'Family', 1764500000000), ('words', 'example fuel', 'OUT', 'Fuel', 1764600000000)",
    "UPDATE txns SET category_set = 1, by_rule = 1, rule_words = 'example fuel' WHERE id = 1",
  ],
  16: [
    "INSERT INTO stock_senders(sender_key, since) VALUES ('com.google.android.gm:example broker', 1764700000000)",
    "INSERT INTO stock_events(item_id, kind, name, quantity, price, amount_minor, currency) VALUES (3, 'BUY', 'EXTX', '1500', '12.435', NULL, 'PKR')",
    "INSERT INTO stock_reads(item_id, tries, done, unsure) VALUES (3, 0, 1, 0)",
    "INSERT INTO stock_moved(txn_id, sender_key) VALUES (2, 'com.google.android.gm:example broker')",
    "INSERT INTO stock_held(item_id, direction, own, amount_minor, currency, account, counterparty, category) VALUES (3, 'OUT', 0, 50000, 'PKR', NULL, 'Example Shop', 'Shopping')",
  ],
};

// The meta key the v12 step writes must be the one SearchRefold reads.
const REFOLD_KEY = /const val CURSOR_KEY = "(\w+)"/.exec(readFileSync(join(core, 'core', 'SearchRefold.kt'), 'utf8'))[1];
test('the v12 step starts the search refold under the key SearchRefold reads', () => {
  assert.equal(REFOLD_KEY, 'searchRefoldCursor');
  assert.deepEqual(SCHEMA[12], [`INSERT OR REPLACE INTO meta(k, v) VALUES ('${REFOLD_KEY}', '0')`]);
});

// Phone check 2026-12-17: Recent chats showed two chats dated 58916 and 58877, their apps' MessagingStyle times in microseconds.
test('the v13 step gives chat items timed in microseconds their time back and leaves the rest alone', () => {
  const db = oldDb(12);
  const add = (id, posted, captured) =>
    db.exec(`INSERT INTO items(id, hash, pkg, app_label, text, posted_at, captured_at, search) VALUES (${id}, 'u${id}', 'p', 'P', 't', ${posted}, ${captured}, 't')`);
  add(20, 1797000000000000, 1797000000500); // microseconds: the year 58916
  add(21, 1796990000000000, 1797000000500); // microseconds, a little before capture
  add(22, 9e18, 1797000000500); // neither unit: the capture time stands in
  add(23, 1797000000000 + 3600000, 1797000000500); // an hour ahead of capture: kept
  ensureSchema(db);
  assert.deepEqual(rows(db, 'SELECT id, posted_at FROM items WHERE id >= 20 ORDER BY id'), [
    { id: 20, posted_at: 1797000000000 },
    { id: 21, posted_at: 1796990000000 },
    { id: 22, posted_at: 1797000000500 },
    { id: 23, posted_at: 1797003600000 },
  ]);
  assert.deepEqual(rows(db, 'SELECT id, posted_at FROM items WHERE id < 20 ORDER BY id').map((r) => r.posted_at), [1764000000000, 1764000100000, 1764000200000]);
});

function oldDb(version) {
  const db = new DatabaseSync(':memory:');
  for (let v = 1; v <= version; v++) {
    for (const sql of SCHEMA[v]) db.exec(sql);
    if (v === 6) for (const [old, now] of RENAMED_PAIRS) db.prepare(V6_RENAME).run(now, old);
  }
  db.exec(`PRAGMA user_version = ${version}`);
  for (let v = 1; v <= version; v++) for (const sql of FILL[v]) db.exec(sql);
  return db;
}

const rows = (db, sql) => db.prepare(sql).all().map((r) => ({ ...r }));
const one = (db, sql) => ({ ...db.prepare(sql).get() });

for (let from = 1; from <= VERSION; from++) {
  test(`an archive at schema ${from} opens at ${VERSION} with nothing lost and every new column at its default`, () => {
    const db = oldDb(from);
    ensureSchema(db);
    assert.equal(one(db, 'PRAGMA user_version').user_version, VERSION);
    // Items keep their ids, text (Urdu and emoji too) and OTP expiry, whatever the version.
    assert.deepEqual(rows(db, 'SELECT id, hash, sender, text, otp_expires_at, deleted_by_sender FROM items ORDER BY id'), [
      { id: 3, hash: 'h3', sender: 'MEEZAN', text: 'PKR 1,250.00 debited from A/C **1234 at FOODPANDA', otp_expires_at: null, deleted_by_sender: 0 },
      { id: 5, hash: 'h5', sender: 'امی', text: 'کھانا کھا لیا؟ 🍲', otp_expires_at: null, deleted_by_sender: 0 },
      { id: 8, hash: 'h8', sender: 'HBL', text: 'Your OTP is 482913', otp_expires_at: 1764000800000, deleted_by_sender: 0 },
    ]);
    assert.deepEqual(rows(db, 'SELECT pkg, record, keep_days FROM apps ORDER BY pkg').length, 2);
    assert.equal(one(db, "SELECT name FROM sender_names WHERE sender_key = 'num:8079'").name, 'Meezan Bank');
    assert.equal(one(db, "SELECT v FROM meta WHERE k = 'aiSince'").v, '1763900000000');
    assert.equal(one(db, 'SELECT COUNT(*) AS n FROM tombstones').n, 1);
    // The v2 rebuild keeps AUTOINCREMENT from now on: a deleted item's id never comes back.
    db.exec('DELETE FROM items WHERE id = 8');
    db.exec("INSERT INTO items(hash, pkg, app_label, text, posted_at, captured_at, search) VALUES ('h9', 'p', 'P', 't', 1, 1, 't')");
    assert.equal(one(db, "SELECT id FROM items WHERE hash = 'h9'").id, 9);

    if (from >= 2) {
      assert.deepEqual(rows(db, 'SELECT id, direction, amount_minor, own, own_set, pair_id FROM txns ORDER BY id'), [
        { id: 1, direction: 'OUT', amount_minor: 125000, own: 0, own_set: 0, pair_id: null },
        { id: 2, direction: 'IN', amount_minor: 5000000, own: 0, own_set: 0, pair_id: null },
      ]);
      assert.equal(one(db, 'SELECT item_id FROM txn_sources WHERE txn_id = 1').item_id, 3);
      // Defaults of the columns added after the payment was saved.
      const t1 = one(db, 'SELECT category, label, by_ai, category_set, category_tries FROM txns WHERE id = 1');
      if (from < 4) assert.deepEqual(t1, { category: null, label: null, by_ai: 0, category_set: 0, category_tries: 0 });
      else if (from < 6) assert.deepEqual(t1, { category: 'Food & dining', label: 'Dinner', by_ai: 1, category_set: 0, category_tries: 0 });
      else assert.deepEqual(t1, { category: 'Food', label: 'Dinner', by_ai: 1, category_set: 1, category_tries: 0 });
      // v6 clears a money-in name that is not a money-in category (only when the v6 step runs on it).
      assert.equal(one(db, 'SELECT category FROM txns WHERE id = 2').category, from >= 4 && from < 6 ? null : from >= 6 ? 'Food' : null);
    }
    if (from >= 3) assert.deepEqual(one(db, 'SELECT email_hash, email_text FROM items WHERE id = 5'), { email_hash: 'e-5', email_text: 'Long email body' });
    else assert.deepEqual(one(db, 'SELECT email_hash, email_text, sms_hash FROM items WHERE id = 5'), { email_hash: null, email_text: null, sms_hash: null });
    if (from >= 4) {
      assert.deepEqual(one(db, 'SELECT tries, fast FROM ai_queue WHERE item_id = 5'), { tries: 2, fast: from >= 8 ? 1 : 0 });
      assert.equal(one(db, 'SELECT COUNT(*) AS n FROM todos').n, 2);
      assert.equal(one(db, 'SELECT COUNT(*) AS n FROM ai_keys').n, 1, 'old keys stay until the first successful hub chat');
    }
    if (from >= 5) assert.equal(one(db, 'SELECT COUNT(*) AS n FROM media').n, 1);
    if (from >= 8) assert.equal(one(db, "SELECT state FROM suggestions WHERE dedupe_key = 'reply:5'").state, 'WAITING');
    if (from >= 10) assert.equal(one(db, 'SELECT note FROM journal').note, 'نیند اچھی آئی');
    if (from >= 11) assert.equal(one(db, 'SELECT nexus_item FROM receipt_links WHERE txn_id = 1').nexus_item, 'r0000000000000rr');
    // v14: no payment was asked about or sorted by a remembered person before there was such a thing.
    assert.deepEqual(rows(db, 'SELECT DISTINCT asked, by_rule FROM txns ORDER BY id'), from < 2 ? [] : from < 14 ? [{ asked: 0, by_rule: 0 }] : [{ asked: 1, by_rule: 1 }, { asked: 0, by_rule: 0 }]);
    // v15: the remembered person is a rule for payments to that name, and stays in the old table, which an older build put back on the file reads.
    if (from >= 14) assert.deepEqual(one(db, "SELECT pattern, direction, category, since FROM category_rules WHERE kind = 'name'"), { pattern: 'example person', direction: 'OUT', category: 'Family', since: 1764500000000 });
    assert.equal(one(db, 'SELECT COUNT(*) AS n FROM category_rules').n, from < 14 ? 0 : from === 14 ? 1 : 2);
    assert.equal(one(db, 'SELECT COUNT(*) AS n FROM person_rules').n, from < 14 ? 0 : 1);
    if (from >= 2) assert.equal(one(db, 'SELECT rule_words FROM txns WHERE id = 1').rule_words, from < 15 ? null : 'example fuel');
    // v12: the saved search text waits to be folded again from the first item (SearchRefold, in the background); the text itself is unchanged here.
    assert.equal(one(db, `SELECT v FROM meta WHERE k = '${REFOLD_KEY}'`).v, '0');
    assert.equal(one(db, 'SELECT search FROM items WHERE id = 5').search, 'کھانا کھا لیا');
    // Tables a version did not have are there and empty.
    for (const [v, table] of [[7, 'sender_promo'], [8, 'suggestions'], [9, 'health_daily'], [10, 'medicines'], [11, 'receipt_links'], [14, 'person_rules'], [14, 'category_rules'], [16, 'stock_senders'], [16, 'stock_events'], [16, 'stock_reads'], [16, 'stock_moved'], [16, 'stock_held']]) {
      if (from < v) assert.equal(one(db, `SELECT COUNT(*) AS n FROM ${table}`).n, 0, table);
    }
  });
}

test('the v6 renames run once: a second start leaves a category the owner picked afterwards alone', () => {
  const db = oldDb(5);
  ensureSchema(db);
  db.exec("UPDATE txns SET category = 'Food', category_set = 1 WHERE id = 1"); // not a current name, but the owner's
  ensureSchema(db);
  assert.equal(one(db, 'SELECT category FROM txns WHERE id = 1').category, 'Food');
});

test('a step that fails rolls every step back: the old version and all rows stay', () => {
  const db = oldDb(3);
  db.exec('CREATE TABLE todos(x)'); // a later step's CREATE TABLE now fails
  assert.throws(() => ensureSchema(db));
  assert.equal(one(db, 'PRAGMA user_version').user_version, 3);
  assert.equal(one(db, 'SELECT COUNT(*) AS n FROM items').n, 3);
  assert.equal(one(db, 'SELECT COUNT(*) AS n FROM txns').n, 2);
  assert.equal(db.prepare("SELECT name FROM sqlite_master WHERE name = 'ai_results'").get(), undefined);
});

test('SqlItemStore closes the file and keeps it on a failed upgrade or a corrupt page', () => {
  const body = store.slice(store.indexOf('private fun ensureSchema'));
  assert.match(body, /\} finally \{\s*db\.endTransaction\(\)\s*\}\s*\} catch \(e: Exception\) \{\s*db\.close\(\)\s*throw e/);
  assert.match(store, /onCorruption\(db: SQLiteDatabase, e: SQLiteException\) \{\}/);
  assert.match(store, /The history file is kept, not deleted/);
});
