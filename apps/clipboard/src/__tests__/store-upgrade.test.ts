import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

// clips.db from version 1 (the first Clipboard release) to 2 (pinned_at), with filled rows. ClipStore is an Android
// SQLiteOpenHelper, so this runs the statements its onUpgrade runs, read from ClipStore.kt, through SQLite in Node.
// SQLiteOpenHelper runs onUpgrade inside one transaction with the version bump.
const src = readFileSync(join(import.meta.dirname, '..', '..', 'modules', 'clipboard-core', 'android', 'src', 'main', 'java', 'expo', 'modules',
  'clipboardcore', 'android', 'ClipStore.kt'), 'utf8');
const V1 = 'CREATE TABLE clips (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, kind TEXT NOT NULL, ' +
  'text TEXT, mime TEXT, source TEXT, via TEXT NOT NULL, grab_ms INTEGER, pinned INTEGER NOT NULL DEFAULT 0)';
const upgrade = src.slice(src.indexOf('override fun onUpgrade'), src.indexOf('fun capture('));
const STEPS = [...upgrade.matchAll(/db\.execSQL\("([^"]+)"\)/g)].map((m) => m[1]);
const CREATE = [...src.slice(src.indexOf('override fun onCreate'), src.indexOf('override fun onUpgrade')).matchAll(/"([^"]+)"/g)].map((m) => m[1]).join('');

function v1(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  db.exec(V1);
  db.exec(`INSERT INTO clips (id, at, kind, text, mime, source, via, grab_ms, pinned) VALUES
    (1, 1763900000000, 'text', 'PK36SCBL0000001123456702', 'text/plain', 'com.google.android.gm', 'a11y', 40, 1),
    (2, 1763900500000, 'text', 'میرا پتہ: گلبرگ III، لاہور 🏠', 'text/plain', 'com.whatsapp', 'a11y', NULL, 0),
    (3, 1763901000000, 'password', NULL, 'text/plain', 'com.android.chrome', 'a11y', 12, 0),
    (5, 1763902000000, 'image', 'content://media/external/images/5', 'image/png', NULL, 'open', NULL, 1)`);
  db.exec('PRAGMA user_version = 1');
  return db;
}

function onUpgrade(db: DatabaseSync, from: number) {
  db.exec('BEGIN');
  try {
    if (from < 2) for (const sql of STEPS) db.exec(sql);
    db.exec('PRAGMA user_version = 2');
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

const rows = (db: DatabaseSync, sql: string) => db.prepare(sql).all().map((r) => ({ ...(r as Record<string, unknown>) }));

test('the reader finds the version and the v2 step', () => {
  assert.match(src, /SQLiteOpenHelper\(context, "clips\.db", null, 2\)/);
  assert.equal(STEPS.length, 2);
  assert.match(upgrade, /if \(oldVersion < 2\)/);
});

test('version 1 clips upgrade with nothing lost; pinned clips count as pinned when they were saved', () => {
  const db = v1();
  onUpgrade(db, 1);
  assert.deepEqual(rows(db, 'SELECT id, kind, text, pinned, pinned_at FROM clips ORDER BY id'), [
    { id: 1, kind: 'text', text: 'PK36SCBL0000001123456702', pinned: 1, pinned_at: 1763900000000 },
    { id: 2, kind: 'text', text: 'میرا پتہ: گلبرگ III، لاہور 🏠', pinned: 0, pinned_at: null },
    { id: 3, kind: 'password', text: null, pinned: 0, pinned_at: null },
    { id: 5, kind: 'image', text: 'content://media/external/images/5', pinned: 1, pinned_at: 1763902000000 },
  ]);
  // An upgraded table has the columns a fresh one has, in the same order.
  const fresh = new DatabaseSync(':memory:');
  fresh.exec(CREATE);
  const cols = (d: DatabaseSync) => rows(d, 'PRAGMA table_info(clips)').map((c) => [c.name, c.type, c.notnull, c.dflt_value]);
  assert.deepEqual(cols(db), cols(fresh));
  // AUTOINCREMENT carries on past the highest id ever used.
  db.exec("INSERT INTO clips (at, kind, text, via) VALUES (1, 'text', 'x', 'a11y')");
  assert.deepEqual(rows(db, 'SELECT MAX(id) AS id FROM clips'), [{ id: 6 }]);
});

test('a failed upgrade leaves version 1 and every clip', () => {
  const db = v1();
  db.exec('ALTER TABLE clips ADD COLUMN pinned_at INTEGER'); // the ALTER now fails
  assert.throws(() => onUpgrade(db, 1));
  assert.deepEqual(rows(db, 'PRAGMA user_version'), [{ user_version: 1 }]);
  assert.deepEqual(rows(db, 'SELECT COUNT(*) AS n FROM clips'), [{ n: 4 }]);
});
