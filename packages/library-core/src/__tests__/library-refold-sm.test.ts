import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Library } from '../library.ts';
import { migrate } from '../migrate.ts';
import { normalizeForSearch } from '../normalize.ts';
import { refoldSearch } from '../refold.ts';
import { LIBRARY_STEPS } from '../schema.ts';
import { serialPort, type RawSql, type SqlPort } from '../sql.ts';
import { tidyOnce } from '../tidy.ts';
import { nodeRawSql } from './node-sql.ts';

// Seeded state-machine test of library step 8's refold and the one VACUUM (tidyOnce), as the app runs them: both started
// without waiting at every open, while the owner adds, renames, rewrites, tags and deletes items, and the app is killed at
// any statement (mid-batch, mid-VACUUM). After every step: foreign keys and the file are whole, every item has exactly one
// search row, a refolded row matches the current fold of its text, nothing on the list is lost, VACUUM never runs inside
// a transaction and runs once per install.

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// The fold before 2026-12-02, which a version 7 library indexed with (as library-refold.test.ts).
const oldFold = (t: string) =>
  t.normalize('NFKC').replace(/[\u{064B}-\u{065F}\u{0670}\u{0640}\u{200C}\u{200D}]/gu, '').replace(/\u{064A}/gu, '\u{06CC}').replace(/\u{0643}/gu, '\u{06A9}');

// Letters, marks, joiners, digits and compatibility forms the folds treat differently.
const PIECES = [
  '\u{0645}', '\u{062F}', '\u{0631}', '\u{0633}', '\u{0629}', '\u{06C1}', '\u{0647}', '\u{06BE}', '\u{064A}', '\u{0649}', '\u{06CC}',
  '\u{0643}', '\u{06A9}', '\u{064E}', '\u{0650}', '\u{0651}', '\u{0654}', '\u{0670}', '\u{0640}', '\u{200C}', '\u{200D}', '\u{00AD}',
  '\u{06F2}', '\u{0662}', '\u{06D5}', '\u{06C0}', '\u{06C2}', '\u{0626}', '\u{FEF5}', '\u{FB50}', '\u{2460}', '\u{FF21}', 'e\u{0301}',
  'e', 'a', ' ', '-', 'fi', '\u{FB01}', '\u{1F600}',
];

class Killed extends Error {}

const piece = (rnd: () => number, n: number) => Array.from({ length: n }, () => PIECES[Math.floor(rnd() * PIECES.length)]).join('');

test('folding is idempotent and folding old-folded text gives the new fold of the source', () => {
  const rnd = mulberry32(17);
  for (let i = 0; i < 20_000; i++) {
    const x = piece(rnd, 1 + Math.floor(rnd() * 12));
    const f = normalizeForSearch(x);
    assert.equal(normalizeForSearch(f), f, `not idempotent: ${JSON.stringify(x)}`);
    assert.equal(normalizeForSearch(oldFold(x)), f, `old fold differs: ${JSON.stringify(x)}`);
  }
});

interface Model {
  title: string;
  body: string;
  old: boolean; // indexed under the old fold, and the body not rewritten since
  token: string;
}

async function run(seed: number) {
  const rnd = mulberry32(seed);
  const int = (n: number) => Math.floor(rnd() * n);
  const dir = mkdtempSync(join(tmpdir(), 'library-refold-sm-'));
  const path = join(dir, 'library.db');
  const trace: string[] = [];
  const fail = (what: string): never => assert.fail(`seed ${seed}: ${what}\n  ${trace.slice(-12).join('\n  ')}`);

  let budget = Number.POSITIVE_INFINITY; // statements until the kill
  let inTx = false;
  let killed = false;
  let vacuums = 0;
  let marked = false; // the tidy marker file
  let raw = null as (RawSql & { close(): void }) | null;

  const connect = (): SqlPort => {
    const r = nodeRawSql(path);
    raw = r;
    let dead = false;
    const guard = <A extends unknown[], R>(f: (...a: A) => R) => (...a: A): R => {
      if (dead || raw !== r) throw new Killed('killed');
      if (--budget <= 0) {
        dead = true;
        killed = true;
        inTx = false;
        r.close(); // an open transaction is rolled back, as when the process dies
        throw new Killed('killed');
      }
      return f(...a);
    };
    return serialPort({
      run: guard(r.run),
      all: guard(r.all),
      first: guard(r.first),
      exec: guard((sql: string) => {
        const s = sql.trim().toUpperCase();
        if (s === 'VACUUM') {
          if (inTx) fail('VACUUM inside a transaction');
          vacuums++;
        }
        r.exec(sql);
        if (s.startsWith('BEGIN')) inTx = true;
        if (s === 'COMMIT' || s === 'ROLLBACK') inTx = false;
      }),
    });
  };

  // A version 7 library, as a phone has it before this release.
  const model = new Map<string, Model>();
  let n = 0;
  const newId = () => (++n).toString(36).padStart(16, '0');
  {
    const db = connect();
    await db.exec('PRAGMA journal_mode = WAL');
    await db.exec('PRAGMA foreign_keys = ON');
    await migrate(db, 'library', LIBRARY_STEPS.slice(0, 7));
    const rows = 5 + int(30);
    for (let i = 0; i < rows; i++) {
      const id = newId();
      const token = `zq${seed}x${i}`;
      const title = `${token} ${piece(rnd, int(6))}`.trim();
      const body = `${token} ${piece(rnd, int(20))}`;
      await db.run("INSERT INTO items (id, kind, title, created_at, updated_at) VALUES (?, 'scan', ?, 1, 1)", [id, title]);
      const rid = (await db.first('SELECT rid FROM items WHERE id = ?', [id]))!.rid;
      await db.run('INSERT INTO items_fts (rowid, title, body) VALUES (?, ?, ?)', [rid, oldFold(title), oldFold(body)]);
      model.set(id, { title, body, old: true, token });
    }
    raw!.close();
  }

  let db!: SqlPort;
  let lib!: Library;
  let pending: Promise<unknown>[] = [];
  // Steps the kill cut off: their transaction may or may not have committed, so the model takes what the file says.
  let unsure: (() => Promise<void>)[] = [];
  const done = (f: () => Promise<void>) => {
    unsure = unsure.filter((g) => g !== f);
  };
  let t = 1_000;
  const open = async () => {
    db = connect();
    await db.exec('PRAGMA journal_mode = WAL');
    await db.exec('PRAGMA foreign_keys = ON');
    lib = await Library.open(db, { now: () => ++t, newId });
    // openLibrary: tidy and refold start without waiting
    pending.push(
      tidyOnce(db, { isDone: () => marked, markDone: () => void (marked = true), freeBytes: () => (int(4) === 0 ? 10 : 1e12) }),
      refoldSearch(db, 1 + int(8)),
    );
  };

  const settle = async () => {
    const results = await Promise.allSettled(pending);
    pending = [];
    for (const r of results) if (r.status === 'rejected' && !(r.reason instanceof Killed)) fail(`unexpected error: ${r.reason}`);
    budget = Number.POSITIVE_INFINITY; // a kill armed for this stretch that nothing reached is called off
    if (killed) {
      killed = false;
      trace.push('restart');
      const cut = unsure;
      unsure = [];
      await open();
      await settle();
      for (const f of cut) await f();
    }
    unsure = [];
  };

  const check = async () => {
    assert.deepEqual(await db.all('PRAGMA foreign_key_check'), [], `seed ${seed}: foreign keys`);
    assert.equal((await db.first('PRAGMA integrity_check'))!.integrity_check, 'ok', `seed ${seed}: integrity`);
    const items = await db.all('SELECT i.id, i.rid, i.title, f.title AS ft, f.body AS fb, r.rid AS listed FROM items i LEFT JOIN items_fts f ON f.rowid = i.rid LEFT JOIN fts_refold r ON r.rid = i.rid');
    if ((await db.first('SELECT COUNT(*) AS n FROM items_fts'))!.n !== items.length) fail('search rows and items differ in number');
    if ((await db.first('SELECT COUNT(*) AS n FROM fts_refold WHERE rid NOT IN (SELECT rid FROM items)'))!.n !== 0) fail('a deleted item is still listed');
    if (items.length !== model.size) fail(`${items.length} items, the model has ${model.size}: ${[...model.keys()].filter((k) => !items.some((r) => r.id === k))}`);
    for (const row of items) {
      const m = model.get(String(row.id)) ?? fail(`unknown item ${row.id}`);
      if (typeof row.fb !== 'string') fail(`${row.id} has no search row`);
      if (row.listed === null) {
        if (row.ft !== normalizeForSearch(m.title)) fail(`${row.id}'s title is folded as ${JSON.stringify(row.ft)}`);
        if (row.fb !== normalizeForSearch(m.body)) fail(`${row.id}'s body is folded as ${JSON.stringify(row.fb)}, not ${JSON.stringify(normalizeForSearch(m.body))}`);
      } else if (!m.old) {
        if (row.fb !== normalizeForSearch(m.body)) fail(`listed ${row.id} lost its newer body`);
      } else if (row.fb !== oldFold(m.body) && row.fb !== normalizeForSearch(m.body)) fail(`listed ${row.id}'s body changed to ${JSON.stringify(row.fb)}`);
    }
    // A VACUUM is marked done only after it ran; a kill between the two runs one more at the next open, which is harmless.
    if (marked && vacuums === 0) fail('marked tidied without a VACUUM');
  };

  try {
    await open();
    for (let i = 0; i < 60; i++) {
      const ids = [...model.keys()];
      const id = ids[int(Math.max(1, ids.length))];
      const wait = int(3) !== 0;
      let job: (() => Promise<unknown>) | null = null;
      const k = int(10);
      switch (k) {
        case 0: {
          const token = `zq${seed}n${i}`;
          const title = `${token} ${piece(rnd, int(5))}`.trim();
          const body = `${token} ${piece(rnd, int(15))}`;
          const nid = newId();
          job = async () => {
            const u = async () => {
              if (await db.first('SELECT 1 AS x FROM items WHERE id = ?', [nid])) model.set(nid, { title, body, old: false, token });
            };
            unsure.push(u);
            await lib.createItem({ id: nid, kind: 'note', title, body });
            done(u);
            model.set(nid, { title, body, old: false, token });
          };
          break;
        }
        case 1:
          if (id) {
            const m = model.get(id)!;
            const title = `${m.token} ${piece(rnd, int(5))}`.trim();
            job = async () => {
              const u = async () => {
                if ((await db.first('SELECT title FROM items WHERE id = ?', [id]))?.title === title) m.title = title;
              };
              unsure.push(u);
              await lib.updateItem(id, { title });
              done(u);
              m.title = title;
            };
          }
          break;
        case 2:
          if (id) {
            const m = model.get(id)!;
            const body = `${m.token} ${piece(rnd, int(15))}`;
            job = async () => {
              const u = async () => {
                if ((await lib.getBody(id).catch(() => null)) === normalizeForSearch(body)) {
                  m.body = body;
                  m.old = false;
                }
              };
              unsure.push(u);
              await lib.setBody(id, body);
              done(u);
              m.body = body;
              m.old = false;
            };
          }
          break;
        case 3:
          if (id) job = async () => {
            const u = async () => {
              if (!(await db.first('SELECT 1 AS x FROM items WHERE id = ?', [id]))) model.delete(id);
            };
            unsure.push(u);
            await lib.deleteItem(id);
            done(u);
            model.delete(id);
          };
          break;
        case 4:
          if (id) job = () => lib.setItemTags(id, ['keep', `t${int(3)}`].slice(0, 1 + int(2)));
          break;
        case 5: // killed at a random statement from now
          budget = 1 + int(25);
          trace.push(`kill in ${budget}`);
          break;
        case 6:
          pending.push(refoldSearch(db, 1 + int(8)));
          break;
        default:
          trace.push('settle');
          await settle();
          await check();
      }
      if (job) {
        trace.push(`step ${i} (${['create', 'title', 'body', 'delete', 'tags'][Math.min(4, k)]}) on ${id}${wait ? '' : ', not waited for'}`);
        const p = job().catch((err: unknown) => {
          // Two steps on one item that run together: the later one may find it deleted.
          if (!(err instanceof Killed) && (err as { code?: string }).code !== 'not_found') throw err;
        });
        if (wait) await p;
        else pending.push(p);
      }
    }
    await settle();
    // To the end: refold finishes, every row is on the new fold, and every item is found by its token.
    await refoldSearch(db);
    await check();
    if ((await db.first('SELECT COUNT(*) AS n FROM fts_refold'))!.n !== 0) fail('the refold list is not empty at the end');
    for (const [mid, m] of model) {
      const hits = await lib.search(m.token);
      if (!hits.some((h) => h.id === mid)) fail(`${mid} is not found by ${m.token}`);
    }
  } finally {
    try {
      raw?.close();
    } catch {
      // already closed by a kill
    }
    rmSync(dir, { recursive: true, force: true });
  }
}

test('refold and the one VACUUM survive kills and the owner writing at the same time', async () => {
  for (let seed = 1; seed <= 80; seed++) await run(seed);
});
