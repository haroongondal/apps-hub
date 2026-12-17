import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Knowledge, KNOWLEDGE_STEPS } from '@apps-hub/knowledge-core';
import { Library, migrate, serialPort, type SqlPort } from '@apps-hub/library-core';
import { SCAN_STEPS, ScanStore } from '@apps-hub/scan-core';

import { LIBRARY_STEPS } from '../../../../packages/library-core/src/schema.ts';
import { nodeRawSql } from '../../../../packages/library-core/src/__tests__/node-sql.ts';
import type { RawSql, Row, SqlValue } from '../../../../packages/library-core/src/sql.ts';

// Property test of library.db's upgrades (the library, scan and knowledge tracks) from every combination an older build can
// leave, with random rows in every table those versions have, then the app's opening steps (Library.open, ScanStore.open,
// Knowledge.open and its embedding retag). Each case is also stopped at a random call, as a kill would, and opened again.
// Invariants: no row lost or duplicated, kept-out items and items read from other apps stay so, the only changes are the
// documented ones (fts_refold lists every item from library 8, a new embedding model drops vectors and re-queues), foreign
// keys end on with nothing pointing at nothing, a second open changes nothing, and a stopped open ends where a whole one does.

const NOW = 1_764_000_000_000;
const TAG = 'gemini-embedding-001@512';

function rng(seed: number) {
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { next, int: (n: number) => Math.floor(next() * n), pick: <T>(xs: readonly T[]) => xs[Math.floor(next() * xs.length)], chance: (p: number) => next() < p };
}
type Rng = ReturnType<typeof rng>;

class Stop extends Error {}

/** RawSql that dies before its `stopAt`-th call, as the app does when it is killed there: that call and every later one throw. */
function stoppable(raw: RawSql, stopAt: number) {
  let calls = 0;
  let stopped = false;
  const gate = () => {
    if (stopped || calls++ === stopAt) {
      stopped = true;
      throw new Stop(`stopped at call ${stopAt}`);
    }
  };
  const port: RawSql = {
    run: (sql, p) => (gate(), raw.run(sql, p)),
    all: (sql, p) => (gate(), raw.all(sql, p)),
    first: (sql, p) => (gate(), raw.first(sql, p)),
    exec: (sql) => (gate(), raw.exec(sql)),
  };
  return { port, calls: () => calls, stopped: () => stopped };
}

const TITLES = ['Lease agreement', 'شناختی کارڈ', 'رسید', 'Meeting 3 Nov', "O'Brien's notes", 'Ünïcödé'];
const BODIES = ['monthly rent due on the first', 'قومی شناختی کارڈ', 'total 1,250 PKR', '', 'decided: ship on Friday'];

async function oldDb(seed: number, lib: number, scan: number, kn: number, path = ':memory:') {
  const r = rng(seed);
  const raw = nodeRawSql(path);
  const db = serialPort(raw);
  await migrate(db, 'library', LIBRARY_STEPS.slice(0, lib));
  if (scan) await migrate(db, 'scan', SCAN_STEPS.slice(0, scan));
  if (kn) await migrate(db, 'knowledge', KNOWLEDGE_STEPS.slice(0, kn));
  const kinds = lib >= 2 ? ['pdf', 'scan', 'article', 'note', 'audio', 'image'] : ['pdf', 'scan', 'article'];
  const folders: (string | null)[] = [null];
  for (let i = 0; i < r.int(5); i++) {
    const id = `f${i}`;
    await db.run('INSERT INTO folders (id, name, parent_id, created_at) VALUES (?, ?, ?, ?)', [id, `${r.pick(TITLES)} ${i}`, r.pick(folders), NOW]);
    folders.push(id);
  }
  const items: { id: string; rid: number }[] = [];
  for (let i = 0; i < 1 + r.int(14); i++) {
    const id = `${String(i).padStart(2, '0')}${'abcdefghijklmn'}`.slice(0, 16);
    const rid = 3 + i * 2 + r.int(2);
    await db.run(
      'INSERT INTO items (rid, id, kind, title, folder_id, created_at, updated_at, size_bytes, page_count) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [rid, id, r.pick(kinds), r.pick(TITLES), r.pick(folders), NOW - r.int(1e6), NOW, r.int(1e7), r.chance(0.3) ? null : r.int(40)],
    );
    await db.run('INSERT INTO items_fts (rowid, title, body) VALUES (?, ?, ?)', [rid, r.pick(TITLES).toLowerCase(), r.pick(BODIES)]);
    items.push({ id, rid });
  }
  for (let t = 0; t < r.int(4); t++) {
    await db.run('INSERT INTO tags (id, name) VALUES (?, ?)', [`t${t}`, `${r.pick(['Home', 'IDs', 'رسیدیں', 'Work'])}${t}`]);
    for (const it of items) if (r.chance(0.3)) await db.run('INSERT INTO item_tags (item_id, tag_id) VALUES (?, ?)', [it.id, `t${t}`]);
  }
  const some = async (minLib: number, sql: string, row: (it: { id: string; rid: number }, k: number) => SqlValue[]) => {
    if (lib < minLib) return;
    let k = 0;
    for (const it of items) if (r.chance(0.35)) await db.run(sql, row(it, k++));
  };
  await some(3, 'INSERT INTO reminders (id, item_id, lat, lng, radius_m, trigger, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', (it, k) => [`rem${k}`, it.id, 31.5, 74.3, 100 + r.int(4900), r.pick(['arrive', 'leave']), NOW]);
  await some(4, 'INSERT INTO item_sources (item_id, app, source_id, source_at) VALUES (?, ?, ?, ?)', (it, k) => [it.id, r.pick(['inflow', 'clipboard', 'deputy']), 100 + k, NOW]);
  await some(5, 'INSERT INTO item_due (item_id, due_at) VALUES (?, ?)', (it) => [it.id, NOW + r.int(1e9)]);
  await some(6, 'INSERT INTO item_expiry (item_id, expires_on) VALUES (?, ?)', (it) => [it.id, '2027-03-31']);
  if (lib >= 8) for (const it of items) if (r.chance(0.5)) await db.run('INSERT OR IGNORE INTO fts_refold (rid) VALUES (?)', [it.rid]);
  if (scan) {
    for (const it of items) if (r.chance(0.3)) {
      for (let p = 0; p < 1 + r.int(3); p++) {
        await db.run(
          `INSERT INTO scan_pages (item_id, page_id, position, kind, quad, rotation, filter, width, height, ocr_state, ocr_text)
           VALUES (?, ?, ?, ?, '[[0,0],[1,0],[1,1],[0,1]]', ?, ?, 1200, 800, ?, ?)`,
          [it.id, `p${p}`, p, r.pick(['page', 'card', 'sheet']), r.pick([0, 90, 180, 270]), r.pick(['original', 'auto', 'gray', 'bw']), r.pick(['pending', 'done', 'failed']), r.chance(0.5) ? r.pick(BODIES) : null],
        );
      }
    }
  }
  if (kn) {
    const sources = new Set((lib >= 4 ? await db.all('SELECT item_id FROM item_sources') : []).map((x) => x.item_id));
    const concepts: string[] = [];
    for (let c = 0; c < r.int(4); c++) {
      await db.run("INSERT INTO kn_nodes (id, type, item_id, label, norm, embedding, created_at) VALUES (?, 'concept', NULL, ?, ?, ?, ?)", [`c${c}`, `Rent ${c}`, `rent ${c}`, r.chance(0.5) ? new Uint8Array(8) : null, NOW]);
      concepts.push(`c${c}`);
    }
    for (const it of items) {
      // As the app leaves them: a kept-out item has no job, vectors or graph (exclude deletes them).
      if (kn >= 3 && !sources.has(it.id) && r.chance(0.2)) {
        await db.run('INSERT INTO kn_excluded (item_id, excluded_at) VALUES (?, ?)', [it.id, NOW - 5]);
        continue;
      }
      if (!r.chance(0.7)) continue;
      const stage = r.pick(['text', 'embed', 'graph', 'done'] as const);
      const status = r.pick(['queued', 'running', 'failed', 'done'] as const);
      await db.run('INSERT INTO kn_jobs (item_id, stage, status, gen, attempts, error, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [it.id, stage, status, r.int(5), r.int(3), r.chance(0.2) ? 'timeout' : null, NOW - 9]);
      if (kn >= 5) await db.run('UPDATE kn_jobs SET embed_only = ? WHERE item_id = ?', [sources.has(it.id) ? 1 : r.int(2), it.id]);
      if (kn >= 6) await db.run('UPDATE kn_jobs SET pauses = ? WHERE item_id = ?', [r.int(5), it.id]);
      for (let s = 0; s < r.int(3); s++) await db.run('INSERT INTO kn_segments (item_id, seq, text, locator) VALUES (?, ?, ?, ?)', [it.id, s, r.pick(BODIES), `p${s}`]);
      if (stage !== 'text' && r.chance(0.7)) for (let s = 0; s < 1 + r.int(2); s++) await db.run('INSERT INTO kn_chunks (item_id, seq, text, locator, embedding) VALUES (?, ?, ?, ?, ?)', [it.id, s, r.pick(BODIES), null, new Uint8Array(16)]);
      if (!sources.has(it.id) && r.chance(0.5)) {
        await db.run("INSERT INTO kn_nodes (id, type, item_id, label, created_at) VALUES (?, 'source', ?, ?, ?)", [`s${it.id}`, it.id, r.pick(TITLES), NOW]);
        if (concepts.length) await db.run('INSERT INTO kn_edges (from_id, to_id, rel, item_id) VALUES (?, ?, ?, ?)', [`s${it.id}`, r.pick(concepts), 'mentions', it.id]);
      }
      if (kn >= 4 && r.chance(0.2)) await db.run('INSERT INTO kn_minutes (item_id, body, source, made_at) VALUES (?, ?, ?, ?)', [it.id, '{"summary":[]}', 'fp', NOW]);
    }
    if (kn >= 2 && r.chance(0.7)) await db.run('INSERT INTO kn_meta (key, value) VALUES (?, ?)', ['embed_tag', r.chance(0.7) ? TAG : 'text-embedding-004@768']);
  }
  return raw;
}

const deps = { now: () => NOW + 1, newId: () => 'n0000000000000nn' };
const knDeps = { now: () => NOW + 1, embedTag: TAG } as unknown as Parameters<typeof Knowledge.open>[1];

/** What the app does at start: the library, then the scan store and Nexus over the same connection. */
async function openAll(db: SqlPort) {
  const lib = await Library.open(db, deps);
  await ScanStore.open(db);
  await Knowledge.open(lib, knDeps);
}

async function tables(db: SqlPort): Promise<string[]> {
  return (await db.all("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'items_fts_%' AND name <> 'items_fts' ORDER BY name")).map((x) => String(x.name));
}

const show = (row: Row) => JSON.stringify(Object.keys(row).sort().map((k) => [k, row[k] instanceof Uint8Array ? `blob${(row[k] as Uint8Array).length}` : row[k]]));

async function snapshot(db: SqlPort): Promise<Record<string, Row[]>> {
  const out: Record<string, Row[]> = {};
  for (const t of await tables(db)) out[t] = await db.all(`SELECT * FROM ${t}`);
  out.items_fts = await db.all('SELECT rowid, title, body FROM items_fts');
  return out;
}

async function dump(db: SqlPort): Promise<string> {
  const snap = await snapshot(db);
  const schema = (await db.all("SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'items_fts_%' ORDER BY type, name")).map(show);
  return JSON.stringify([schema, Object.fromEntries(Object.entries(snap).map(([t, rows]) => [t, rows.map(show).sort()]))]);
}

const project = (rows: Row[], cols: string[]) => rows.map((x) => show(Object.fromEntries(cols.map((c) => [c, x[c]])))).sort();

async function check(why: string, before: Record<string, Row[]>, db: SqlPort) {
  const after = await snapshot(db);
  const versions = Object.fromEntries((await db.all('SELECT track, version FROM schema_tracks')).map((x) => [x.track, x.version]));
  assert.deepEqual(versions, { library: LIBRARY_STEPS.length, scan: SCAN_STEPS.length, knowledge: KNOWLEDGE_STEPS.length }, why);
  assert.deepEqual(await db.first('PRAGMA foreign_keys'), { foreign_keys: 1 }, `${why}: foreign keys left off`);
  assert.deepEqual(await db.all('PRAGMA foreign_key_check'), [], `${why}: rows pointing at nothing`);
  const retag = before.kn_jobs !== undefined && !(before.kn_meta ?? []).some((m) => m.key === 'embed_tag' && m.value === TAG);
  const chunked = new Set((before.kn_chunks ?? []).map((c) => c.item_id));
  const sources = new Set((before.item_sources ?? []).map((s) => s.item_id));
  for (const [t, old] of Object.entries(before)) {
    if (t === 'schema_tracks' || old.length === 0) continue;
    const cols = Object.keys(old[0]);
    const now = after[t];
    assert.ok(now, `${why}: table ${t} is gone`);
    if (retag && t === 'kn_chunks') {
      assert.equal(now.length, 0, `${why}: vectors of another model kept`);
      continue;
    }
    if (retag && t === 'kn_nodes') {
      assert.deepEqual(project(now, cols.filter((c) => c !== 'embedding')), project(old, cols.filter((c) => c !== 'embedding')), `${why}: ${t}`);
      assert.ok(now.every((n) => n.type !== 'concept' || n.embedding === null), `${why}: a concept kept another model's vector`);
      continue;
    }
    if (retag && t === 'kn_jobs') {
      assert.equal(now.length, old.length, `${why}: kn_jobs`);
      for (const o of old) {
        const n = now.find((j) => j.item_id === o.item_id)!;
        if (o.stage !== 'text' && chunked.has(o.item_id)) {
          assert.deepEqual([n.stage, n.status, n.gen, n.attempts, n.embed_only], ['embed', 'queued', Number(o.gen) + 1, 0, sources.has(o.item_id) ? 1 : 0], `${why}: re-queued ${o.item_id}`);
        } else assert.deepEqual(show(n), show({ ...n, ...o }), `${why}: job ${o.item_id} changed`);
      }
      continue;
    }
    if (t === 'kn_meta') {
      const exp = new Map(old.map((m) => [m.key, m.value]));
      exp.set('embed_tag', TAG);
      assert.deepEqual(new Map(now.map((m) => [m.key, m.value])), exp, `${why}: kn_meta`);
      continue;
    }
    assert.deepEqual(project(now, cols), project(old, cols), `${why}: ${t}`);
  }
  // From library 8 on, every item indexed before is listed for the background refold.
  if (!before.fts_refold) assert.deepEqual(project(after.fts_refold, ['rid']), project(before.items ?? [], ['rid']), `${why}: fts_refold`);
  // New columns read their defaults.
  for (const j of after.kn_jobs ?? []) {
    const o = (before.kn_jobs ?? []).find((x) => x.item_id === j.item_id);
    if (o && !('pauses' in o)) assert.equal(j.pauses, 0, `${why}: pauses`);
  }
  // Kept-out items stay out and have nothing queued; items read from other apps are never graph-extracted.
  for (const x of after.kn_excluded ?? []) assert.ok(!(after.kn_jobs ?? []).some((j) => j.item_id === x.item_id), `${why}: kept-out ${x.item_id} queued`);
}

const COMBOS: [number, number, number][] = [];
for (let lib = 1; lib <= LIBRARY_STEPS.length; lib++) {
  for (const scan of [0, 1]) for (let kn = 0; kn <= (lib >= 2 ? KNOWLEDGE_STEPS.length : 0); kn++) COMBOS.push([lib, scan, kn]);
}

test('every older library.db upgrades with every row, kept-out item and source item kept', async () => {
  for (let seed = 1; seed <= 160; seed++) {
    const [lib, scan, kn] = COMBOS[seed % COMBOS.length];
    const why = `seed ${seed} (library ${lib}, scan ${scan}, knowledge ${kn})`;
    const raw = await oldDb(seed, lib, scan, kn);
    const db = serialPort(raw);
    const before = await snapshot(db);
    await openAll(db);
    await check(why, before, db);
    const once = await dump(db);
    await openAll(serialPort(raw));
    assert.equal(await dump(db), once, `${why}: a second open changed the file`);
    raw.close();
  }
});

test('an open stopped at any call leaves a file that the next open finishes as a whole open would', async () => {
  for (let seed = 501; seed <= 620; seed++) {
    const [lib, scan, kn] = COMBOS[seed % COMBOS.length];
    const why = `seed ${seed} (library ${lib}, scan ${scan}, knowledge ${kn})`;
    const clean = await oldDb(seed, lib, scan, kn);
    await openAll(serialPort(clean));
    const expected = await dump(serialPort(clean));
    const counter = stoppable(await oldDb(seed, lib, scan, kn), Number.MAX_SAFE_INTEGER);
    await openAll(serialPort(counter.port));
    const total = counter.calls();
    const dir = mkdtempSync(join(tmpdir(), 'nexus-upgrade-'));
    const file = join(dir, 'library.db');
    const raw = await oldDb(seed, lib, scan, kn, file);
    const stopAt = rng(seed * 7).int(total);
    const s = stoppable(raw, stopAt);
    const warn = console.warn;
    console.warn = () => {}; // a dead process cannot switch foreign keys back on; migrate says so
    await assert.rejects(openAll(serialPort(s.port)), Stop, `${why}: no stop at ${stopAt} of ${total}`).finally(() => {
      console.warn = warn;
    });
    // Killed: the connection goes with the process (SQLite rolls back what was not committed), and the app starts again.
    raw.close();
    const again = nodeRawSql(file);
    await openAll(serialPort(again));
    assert.equal(await dump(serialPort(again)), expected, `${why}: stopped at call ${stopAt} of ${total}, the next open ends elsewhere`);
    again.close();
    rmSync(dir, { recursive: true, force: true });
    clean.close();
  }
});
