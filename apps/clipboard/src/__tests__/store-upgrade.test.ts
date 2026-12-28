import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

// clips.db from version 1 (the first Clipboard release) through 2 (pinned_at) and 3 (has_file) to 4 (label), with filled rows.
// ClipStore is an Android SQLiteOpenHelper whose onCreate and onUpgrade run ClipSchema's SQL, so this reads the
// statements from ClipSchema.kt and runs them through SQLite in Node. SQLiteOpenHelper runs onUpgrade inside one
// transaction with the version bump.
const dir = join(import.meta.dirname, '..', '..', 'modules', 'clipboard-core', 'android', 'src', 'main', 'java', 'expo', 'modules', 'clipboardcore');
const src = readFileSync(join(dir, 'core', 'ClipSchema.kt'), 'utf8');
const store = readFileSync(join(dir, 'android', 'ClipStore.kt'), 'utf8');
const V1 = 'CREATE TABLE clips (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, kind TEXT NOT NULL, ' +
  'text TEXT, mime TEXT, source TEXT, via TEXT NOT NULL, grab_ms INTEGER, pinned INTEGER NOT NULL DEFAULT 0)';
const VERSION = Number(/const val VERSION = (\d+)/.exec(src)?.[1]);
const block = (from: number) => {
  const start = src.indexOf(`if (oldVersion < ${from})`);
  return src.slice(start, src.indexOf('\n    }', start));
};
const adds = (text: string) => [...text.matchAll(/add\("([^"]+)"\)/g)].map((m) => m[1]);
const STEPS2 = adds(block(2));
const STEPS3 = adds(block(3)).filter((sql) => !sql.includes('${'));
// The has_file mark for clips whose image file is on the phone, with the ids the Kotlin side would join in.
const FILED = /add\("(UPDATE clips SET has_file.*)"\)/.exec(block(3))?.[1] ?? '';
const filedSql = (ids: number[]) => FILED.replace(/\$\{filed\.joinToString\(","\)\}/, ids.join(','));
const STEPS4 = adds(block(4));
const STEPS = [...STEPS2, ...STEPS3, ...STEPS4];
const CREATE = [...src.slice(src.indexOf('const val CREATE'), src.indexOf('/**', src.indexOf('const val CREATE'))).matchAll(/"([^"]+)"/g)].map((m) => m[1]).join('');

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

function onUpgrade(db: DatabaseSync, from: number, filed: number[] = []) {
  db.exec('BEGIN');
  try {
    if (from < 2) for (const sql of STEPS2) db.exec(sql);
    if (from < 3) {
      for (const sql of STEPS3) db.exec(sql);
      if (filed.length) db.exec(filedSql(filed));
    }
    if (from < 4) for (const sql of STEPS4) db.exec(sql);
    db.exec(`PRAGMA user_version = ${VERSION}`);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

const rows = (db: DatabaseSync, sql: string) => db.prepare(sql).all().map((r) => ({ ...(r as Record<string, unknown>) }));

test('the reader finds the version, the v2, v3 and v4 steps, and ClipStore uses them', () => {
  assert.equal(VERSION, 4);
  assert.match(store, /SQLiteOpenHelper\(context, "clips\.db", null, ClipSchema\.VERSION\)/);
  assert.match(store, /db\.execSQL\(ClipSchema\.CREATE\)/);
  assert.match(store, /ClipSchema\.upgrade\(oldVersion, /);
  assert.equal(STEPS2.length, 2);
  assert.equal(STEPS3.length, 1);
  assert.deepEqual(STEPS4, ['ALTER TABLE clips ADD COLUMN label TEXT']);
  assert.match(FILED, /^UPDATE clips SET has_file = 1 WHERE kind = 'image' AND id IN/);
});

test('version 1 clips upgrade with nothing lost; pinned clips count as pinned when they were saved', () => {
  const db = v1();
  onUpgrade(db, 1);
  assert.deepEqual(rows(db, 'SELECT id, kind, text, pinned, pinned_at, has_file FROM clips ORDER BY id'), [
    { id: 1, kind: 'text', text: 'PK36SCBL0000001123456702', pinned: 1, pinned_at: 1763900000000, has_file: 0 },
    { id: 2, kind: 'text', text: 'میرا پتہ: گلبرگ III، لاہور 🏠', pinned: 0, pinned_at: null, has_file: 0 },
    { id: 3, kind: 'password', text: null, pinned: 0, pinned_at: null, has_file: 0 },
    { id: 5, kind: 'image', text: 'content://media/external/images/5', pinned: 1, pinned_at: 1763902000000, has_file: 0 },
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

// Property: random version 1 stores (every kind, pinned or not, hidden kinds with no text, odd text), upgraded whole or
// stopped after any statement and opened again. SQLiteOpenHelper runs the steps and the version bump in one transaction.
test('random version 1 stores upgrade with every clip kept, and a stop at any step is finished by the next open', () => {
  let s = 22;
  const r = (n: number) => ((s = (Math.imul(s, 1103515245) + 12345) >>> 0) % n);
  const KINDS = ['text', 'password', 'sensitive', 'code', 'image', 'file'];
  const TEXTS = ['482913', 'PK36SCBL0000001123456702', 'میرا پتہ 🏠', "it's", '', 'https://example.com/?a=1'];
  const make = (seed: number) => {
    s = seed;
    const db = new DatabaseSync(':memory:');
    db.exec(V1);
    for (let i = 0; i < r(40); i++) {
      const kind = KINDS[r(KINDS.length)];
      const hidden = kind === 'password' || kind === 'sensitive' || kind === 'code';
      db.prepare('INSERT INTO clips (id, at, kind, text, mime, source, via, grab_ms, pinned) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
        1 + i * 2 + r(2), 1_763_900_000_000 + r(1_000_000), kind, hidden ? null : TEXTS[r(TEXTS.length)], r(2) ? 'text/plain' : null,
        r(3) ? 'com.whatsapp' : null, r(2) ? 'a11y' : 'open', r(2) ? r(100) : null, r(2),
      );
    }
    db.exec('PRAGMA user_version = 1');
    return db;
  };
  const dump = (db: DatabaseSync) => JSON.stringify([rows(db, 'PRAGMA user_version'), rows(db, 'SELECT * FROM clips ORDER BY id'), rows(db, 'SELECT * FROM sqlite_sequence')]);
  for (let seed = 1; seed <= 300; seed++) {
    const before = rows(make(seed), 'SELECT * FROM clips ORDER BY id');
    const clean = make(seed);
    onUpgrade(clean, 1);
    const after = rows(clean, 'SELECT * FROM clips ORDER BY id');
    assert.equal(after.length, before.length, `seed ${seed}`);
    after.forEach((a, i) => {
      const { pinned_at: pinnedAt, has_file: hasFile, label, ...rest } = a;
      assert.deepEqual(rest, before[i], `seed ${seed}: clip ${a.id} changed`);
      assert.equal(hasFile, 0, `seed ${seed}: clip ${a.id} has_file`);
      assert.equal(label, null, `seed ${seed}: clip ${a.id} became a saved text`);
      assert.equal(pinnedAt, a.pinned === 1 ? a.at : null, `seed ${seed}: clip ${a.id} pinned_at`);
    });
    // Stopped after k statements (inside the transaction): nothing changes; the next open ends as the whole one did.
    for (let k = 0; k <= STEPS.length; k++) {
      const db = make(seed);
      const old = dump(db);
      db.exec('BEGIN');
      for (const sql of STEPS.slice(0, k)) db.exec(sql);
      db.exec('ROLLBACK');
      assert.equal(dump(db), old, `seed ${seed}: stopped after ${k}`);
      onUpgrade(db, 1);
      assert.equal(dump(db), dump(clean), `seed ${seed}: reopened after a stop at ${k}`);
    }
  }
});

test('version 2 to 3: only image clips whose file is on the phone are marked as having one', () => {
  const db = v1();
  onUpgrade(db, 1); // to the current version first, then back to a version 2 shape
  db.exec('ALTER TABLE clips DROP COLUMN label');
  db.exec('ALTER TABLE clips DROP COLUMN has_file');
  db.exec('PRAGMA user_version = 2');
  db.exec("INSERT INTO clips (id, at, kind, text, via, pinned) VALUES (7, 1763903000000, 'image', NULL, 'a11y', 0)");
  onUpgrade(db, 2, [5, 1, 99]);
  assert.deepEqual(rows(db, 'SELECT id, has_file FROM clips ORDER BY id'), [
    { id: 1, has_file: 0 }, { id: 2, has_file: 0 }, { id: 3, has_file: 0 }, { id: 5, has_file: 1 }, { id: 7, has_file: 0 },
  ]);
  assert.deepEqual(rows(db, 'PRAGMA user_version'), [{ user_version: 4 }]);
});

// The table on the phone today (Clipboard 13 and 14).
test('version 3 to 4: every clip and pin stays as it was, and none becomes a saved text', () => {
  const db = v1();
  onUpgrade(db, 1);
  db.exec('ALTER TABLE clips DROP COLUMN label');
  db.exec('PRAGMA user_version = 3');
  db.exec('UPDATE clips SET has_file = 1 WHERE id = 5');
  const before = rows(db, 'SELECT * FROM clips ORDER BY id');
  assert.equal(before.length, 4);
  onUpgrade(db, 3);
  assert.deepEqual(rows(db, 'SELECT * FROM clips ORDER BY id'), before.map((r) => ({ ...r, label: null })));
  assert.deepEqual(rows(db, 'PRAGMA user_version'), [{ user_version: 4 }]);
});
