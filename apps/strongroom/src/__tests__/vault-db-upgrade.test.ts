import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

// strongroom.db from version 1 (before sync) to 2, with a filled vault. SqliteRecordStore is an Android SQLiteOpenHelper, so
// this runs Schema.upgrade(1), read from SqliteRecordStore.kt, through SQLite in Node, the way SQLiteOpenHelper does: inside
// one transaction with the version bump. The records are sealed bytes; the upgrade never opens them.
const src = readFileSync(join(import.meta.dirname, '..', '..', 'modules', 'strongroom-vault', 'android', 'src', 'main', 'java', 'expo', 'modules',
  'strongroomvault', 'android', 'SqliteRecordStore.kt'), 'utf8');
const schema = src.slice(src.indexOf('internal object Schema'), src.indexOf('/** The vault on disk'));
const strings = (text: string) => [...text.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
const CREATE = strings(schema.slice(schema.indexOf('val CREATE'), schema.indexOf('fun upgrade')));
const ALTERS = strings(schema.slice(schema.indexOf('fun upgrade')));
const UPGRADE_1 = [...ALTERS, ...CREATE.slice(2)]; // `+ CREATE.drop(2)`

const sealed = (n: number) => Uint8Array.from({ length: 48 }, (_, i) => (i * 7 + n) & 0xff);
const rows = (db: DatabaseSync, sql: string) => db.prepare(sql).all().map((r) => ({ ...(r as Record<string, unknown>) }));

function v1(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  for (const sql of CREATE.slice(0, 2)) db.exec(sql.replace(', rev INTEGER NOT NULL DEFAULT 0, dirty INTEGER NOT NULL DEFAULT 0', ''));
  db.prepare("INSERT INTO header(k, v) VALUES ('vault', ?)").run('{"version":1,"kdf":{"name":"argon2id"},"salt":"c2FsdA=="}');
  for (let i = 0; i < 3; i++) db.prepare('INSERT INTO records(id, sealed) VALUES (?, ?)').run(`r${i}`, sealed(i));
  db.exec('PRAGMA user_version = 1');
  return db;
}

function onUpgrade(db: DatabaseSync) {
  db.exec('BEGIN');
  try {
    for (const sql of UPGRADE_1) db.exec(sql);
    db.exec('PRAGMA user_version = 2');
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

test('the reader sees the version-1 records table and the steps Schema.upgrade(1) returns', () => {
  assert.match(schema, /const val VERSION = 2/);
  assert.match(schema, /if \(from >= 2\) emptyList\(\) else listOf\(/);
  assert.match(schema, /\) \+ CREATE\.drop\(2\)/);
  assert.equal(CREATE.length, 5);
  assert.equal(ALTERS.length, 3);
  assert.match(src, /override fun onUpgrade\(db: SQLiteDatabase, oldVersion: Int, newVersion: Int\) = Schema\.upgrade\(oldVersion\)\.forEach\(db::execSQL\)/);
});

test('a version 1 vault keeps its header and every sealed record, each marked to upload on the first sync', () => {
  const db = v1();
  onUpgrade(db);
  assert.deepEqual(rows(db, "SELECT v FROM header WHERE k = 'vault'"), [{ v: '{"version":1,"kdf":{"name":"argon2id"},"salt":"c2FsdA=="}' }]);
  const recs = rows(db, 'SELECT id, sealed, rev, dirty FROM records ORDER BY id');
  assert.deepEqual(recs.map((r) => [r.id, r.rev, r.dirty]), [['r0', 0, 1], ['r1', 0, 1], ['r2', 0, 1]]);
  recs.forEach((r, i) => assert.deepEqual(new Uint8Array(r.sealed as Uint8Array), sealed(i)));
  for (const t of ['meta', 'quarantine', 'pending']) assert.deepEqual(rows(db, `SELECT COUNT(*) AS n FROM ${t}`), [{ n: 0 }], t);
  // Same tables and columns as a fresh install.
  const fresh = new DatabaseSync(':memory:');
  for (const sql of CREATE) fresh.exec(sql);
  const shape = (d: DatabaseSync) => rows(d, "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
    .map((t) => [t.name, rows(d, `PRAGMA table_info(${t.name})`).map((c) => [c.name, c.type, c.notnull, c.dflt_value, c.pk])]);
  assert.deepEqual(shape(db), shape(fresh));
});

test('a failed upgrade keeps version 1 and every record', () => {
  const db = v1();
  db.exec('CREATE TABLE pending(x)'); // the last step now fails
  assert.throws(() => onUpgrade(db));
  assert.deepEqual(rows(db, 'PRAGMA user_version'), [{ user_version: 1 }]);
  assert.deepEqual(rows(db, 'SELECT COUNT(*) AS n FROM records'), [{ n: 3 }]);
  assert.deepEqual(rows(db, 'PRAGMA table_info(records)').map((c) => c.name), ['id', 'sealed']);
});

// Property: random version 1 vaults (0 to 60 sealed records of random sizes, the header and other header rows), upgraded whole
// or stopped after any statement and opened again. Every record keeps its exact bytes and is marked to upload; nothing else moves.
test('random version 1 vaults keep every sealed record, and a stop at any step is finished by the next open', () => {
  let s = 22;
  const r = (n: number) => ((s = (Math.imul(s, 1103515245) + 12345) >>> 0) % n);
  const make = (seed: number) => {
    s = seed;
    const db = new DatabaseSync(':memory:');
    for (const sql of CREATE.slice(0, 2)) db.exec(sql.replace(', rev INTEGER NOT NULL DEFAULT 0, dirty INTEGER NOT NULL DEFAULT 0', ''));
    db.prepare("INSERT INTO header(k, v) VALUES ('vault', ?)").run(`{"version":1,"kdf":{"name":"argon2id","memoryKiB":${19456 + r(4)}},"salt":"c2FsdA=="}`);
    if (r(2)) db.prepare("INSERT INTO header(k, v) VALUES ('expiry_share', ?)").run(r(2) ? 'on' : null);
    for (let i = 0; i < r(61); i++) {
      db.prepare('INSERT INTO records(id, sealed) VALUES (?, ?)').run(`${r(1e9).toString(36)}-${i}`, Uint8Array.from({ length: 28 + r(400) }, () => r(256)));
    }
    db.exec('PRAGMA user_version = 1');
    return db;
  };
  const hex = (b: unknown) => Buffer.from(b as Uint8Array).toString('hex');
  const dump = (db: DatabaseSync) => JSON.stringify([
    rows(db, 'PRAGMA user_version'),
    rows(db, "SELECT name, sql FROM sqlite_master ORDER BY name"),
    rows(db, 'SELECT * FROM header ORDER BY k'),
    rows(db, 'SELECT * FROM records ORDER BY id').map((x) => ({ ...x, sealed: hex(x.sealed) })),
  ]);
  for (let seed = 1; seed <= 300; seed++) {
    const old = make(seed);
    const before = rows(old, 'SELECT id, sealed FROM records ORDER BY id').map((x) => [x.id, hex(x.sealed)]);
    const header = rows(old, 'SELECT * FROM header ORDER BY k');
    const clean = make(seed);
    onUpgrade(clean);
    const after = rows(clean, 'SELECT id, sealed, rev, dirty FROM records ORDER BY id');
    assert.deepEqual(after.map((x) => [x.id, hex(x.sealed)]), before, `seed ${seed}: records`);
    assert.ok(after.every((x) => x.rev === 0 && x.dirty === 1), `seed ${seed}: a record not marked to upload`);
    assert.deepEqual(rows(clean, 'SELECT * FROM header ORDER BY k'), header, `seed ${seed}: header`);
    for (let k = 0; k <= UPGRADE_1.length; k++) {
      const db = make(seed);
      const was = dump(db);
      db.exec('BEGIN');
      for (const sql of UPGRADE_1.slice(0, k)) db.exec(sql);
      db.exec('ROLLBACK');
      assert.equal(dump(db), was, `seed ${seed}: stopped after ${k}`);
      onUpgrade(db);
      assert.equal(dump(db), dump(clean), `seed ${seed}: reopened after a stop at ${k}`);
    }
  }
});
