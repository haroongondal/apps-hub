import test from 'node:test';
import assert from 'node:assert/strict';

import { Library } from '../library.ts';
import { migrate } from '../migrate.ts';
import { refoldSearch } from '../refold.ts';
import { LIBRARY_STEPS } from '../schema.ts';
import { serialPort, type SqlPort } from '../sql.ts';
import { nodeRawSql } from './node-sql.ts';

// The fold before 2026-12-02, which a version 7 library indexed with.
const oldFold = (t: string) =>
  t.normalize('NFKC').replace(/[\u{064B}-\u{065F}\u{0670}\u{0640}\u{200C}\u{200D}]/gu, '').replace(/\u{064A}/gu, '\u{06CC}').replace(/\u{0643}/gu, '\u{06A9}');

const MADRASA_AR = '\u{0645}\u{062F}\u{0631}\u{0633}\u{0629}'; // مدرسة
const MADRASA_UR = '\u{0645}\u{062F}\u{0631}\u{0633}\u{06C1}'; // مدرسہ
const YEAR_UR = '\u{06F2}\u{06F0}\u{06F2}\u{06F5}'; // ۲۰۲۵

const oldId = (i: number) => `old${i}`.padStart(16, '0');
let n = 0;
const deps = { now: () => 1_000, newId: () => (++n).toString(36).padStart(16, '0') };

/** A library at version 7 whose rows were indexed with the old fold, as a phone has it before this release. */
async function version7(rows: { title: string; body: string }[]): Promise<SqlPort> {
  const db = serialPort(nodeRawSql());
  await db.exec('PRAGMA foreign_keys = ON');
  await migrate(db, 'library', LIBRARY_STEPS.slice(0, 7));
  for (const [i, r] of rows.entries()) {
    const id = oldId(i);
    await db.run("INSERT INTO items (id, kind, title, created_at, updated_at) VALUES (?, 'scan', ?, 1, 1)", [id, r.title]);
    const rid = (await db.first('SELECT rid FROM items WHERE id = ?', [id]))!.rid;
    await db.run('INSERT INTO items_fts (rowid, title, body) VALUES (?, ?, ?)', [rid, oldFold(r.title), oldFold(r.body)]);
  }
  await db.run("INSERT INTO tags (id, name) VALUES ('t1', 'keep')");
  await db.run("INSERT INTO item_tags (item_id, tag_id) SELECT id, 't1' FROM items");
  return db;
}
const ids = (hits: readonly { id: string }[]) => hits.map((h) => h.id).sort();
const pending = async (db: SqlPort) => (await db.first('SELECT COUNT(*) AS n FROM fts_refold'))!.n;

test('step 8 lists every row, loses nothing, and leaves foreign keys whole', async () => {
  const db = await version7([
    { title: MADRASA_AR, body: `report ${YEAR_UR}` },
    { title: 'Plain', body: 'park\u{00AD}ing' },
  ]);
  const lib = await Library.open(db, deps);
  assert.deepEqual(await db.first("SELECT version FROM schema_tracks WHERE track = 'library'"), { version: LIBRARY_STEPS.length });
  assert.equal(await pending(db), 2);
  assert.deepEqual(await db.all('PRAGMA foreign_key_check'), []);
  assert.equal((await db.first('SELECT COUNT(*) AS n FROM item_tags'))!.n, 2);
  // before the refold, the new query fold misses the old rows
  assert.deepEqual(await lib.search(MADRASA_UR), []);
  assert.deepEqual(await lib.search('2025'), []);
  assert.equal(await refoldSearch(db), 2);
  assert.equal(await pending(db), 0);
  assert.deepEqual(ids(await lib.search(MADRASA_UR)), [oldId(0)]);
  assert.deepEqual(ids(await lib.search('2025')), [oldId(0)]);
  assert.deepEqual(ids(await lib.search('parking')), [oldId(1)]);
  assert.equal((await lib.getItem(oldId(0)))!.title, MADRASA_AR, 'the shown title is never touched');
  assert.equal(await refoldSearch(db), 0, 'once only');
});

test('a fresh library lists nothing to refold', async () => {
  const db = serialPort(nodeRawSql());
  await db.exec('PRAGMA foreign_keys = ON');
  await Library.open(db, deps);
  assert.equal(await pending(db), 0);
  assert.equal(await refoldSearch(db), 0);
});

test('a refold stopped part way keeps what it did and the next run finishes the rest', async () => {
  const db = await version7(Array.from({ length: 5 }, (_, i) => ({ title: `T${i}`, body: `${MADRASA_AR} ${i}` })));
  const lib = await Library.open(db, deps);
  let batches = 0;
  const dying: SqlPort = {
    ...db,
    transaction: (fn) => (++batches === 2 ? Promise.reject(new Error('killed')) : db.transaction(fn)),
  };
  await assert.rejects(refoldSearch(dying, 2), /killed/);
  assert.equal(await pending(db), 3);
  assert.equal(await refoldSearch(db, 2), 3);
  assert.equal((await lib.search(MADRASA_UR)).length, 5);
});

test('rows deleted or rewritten while waiting are handled: a delete strikes it off, a newer body is kept', async () => {
  const db = await version7([
    { title: 'A', body: MADRASA_AR },
    { title: 'B', body: MADRASA_AR },
  ]);
  const lib = await Library.open(db, deps);
  await lib.deleteItem(oldId(0));
  await lib.setBody(oldId(1), `new text ${YEAR_UR}`);
  assert.equal(await pending(db), 1);
  await refoldSearch(db);
  assert.equal(await lib.getBody(oldId(1)), 'new text 2025');
  assert.deepEqual(await lib.search(MADRASA_UR), []);
});

test('a body at the index cut stays whole: folding never makes it longer', async () => {
  const long = `${'\u{0647}\u{0627} '.repeat(40_000)}${YEAR_UR}`;
  const db = await version7([{ title: 'Long', body: long }]);
  const lib = await Library.open(db, deps);
  const before = await lib.getBody(oldId(0));
  await refoldSearch(db);
  const after = await lib.getBody(oldId(0));
  assert.equal(after.length, before.length);
  assert.ok(after.endsWith('2025'));
});
