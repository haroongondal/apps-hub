import test from 'node:test';
import assert from 'node:assert/strict';

import { Knowledge, KNOWLEDGE_STEPS } from '@apps-hub/knowledge-core';
import { Library, migrate, serialPort, type SqlPort } from '@apps-hub/library-core';
import { SCAN_STEPS, ScanStore } from '@apps-hub/scan-core';

import { LIBRARY_STEPS } from '../../../../packages/library-core/src/schema.ts';
import { nodeRawSql } from '../../../../packages/library-core/src/__tests__/node-sql.ts';

// Upgrades of library.db from the shapes released builds left on the phone to the current tracks, with filled data.
// PDF Editor 1.3.2 (Scan): library 1, scan 1. Nexus 1.4.0: library 2, scan 1, knowledge 2. Later Nexus builds add steps.

const ITEM_A = 'a0000000000000aa';
const ITEM_S = 's0000000000000ss';
const NOW = 1_764_000_000_000;

async function oldDb(library: number, scan: number, knowledge: number): Promise<SqlPort> {
  const db = serialPort(nodeRawSql());
  await migrate(db, 'library', LIBRARY_STEPS.slice(0, library));
  if (scan) await migrate(db, 'scan', SCAN_STEPS.slice(0, scan));
  if (knowledge) await migrate(db, 'knowledge', KNOWLEDGE_STEPS.slice(0, knowledge));
  await db.run("INSERT INTO folders (id, name, parent_id, created_at) VALUES ('f1', 'رسیدیں', NULL, ?)", [NOW]);
  await db.run(
    "INSERT INTO items (rid, id, kind, title, folder_id, created_at, updated_at, size_bytes, page_count) VALUES (7, ?, 'pdf', 'Lease agreement', 'f1', ?, ?, 2048, 3)",
    [ITEM_A, NOW, NOW],
  );
  await db.run(
    "INSERT INTO items (rid, id, kind, title, folder_id, created_at, updated_at, size_bytes, page_count) VALUES (9, ?, 'scan', 'شناختی کارڈ', NULL, ?, ?, 900, 2)",
    [ITEM_S, NOW, NOW],
  );
  await db.run("INSERT INTO items_fts (rowid, title, body) VALUES (7, 'lease agreement', 'monthly rent due on the first')");
  await db.run("INSERT INTO items_fts (rowid, title, body) VALUES (9, 'شناختی کارڈ', 'قومی شناختی کارڈ')");
  await db.run("INSERT INTO tags (id, name) VALUES ('t1', 'Home'), ('t2', 'IDs')");
  await db.run("INSERT INTO item_tags (item_id, tag_id) VALUES (?, 't1'), (?, 't2')", [ITEM_A, ITEM_S]);
  if (scan) {
    for (const [page, pos, ocr] of [['p1', 0, 'done'], ['p2', 1, 'pending']] as const) {
      await db.run(
        `INSERT INTO scan_pages (item_id, page_id, position, kind, quad, rotation, filter, width, height, ocr_state, ocr_text)
         VALUES (?, ?, ?, 'card', '[[0,0],[1,0],[1,1],[0,1]]', 90, 'auto', 1200, 800, ?, ?)`,
        [ITEM_S, page, pos, ocr, ocr === 'done' ? 'قومی شناختی کارڈ' : null],
      );
    }
  }
  if (knowledge) {
    await db.run("INSERT INTO kn_jobs (item_id, stage, status, gen, attempts, updated_at) VALUES (?, 'done', 'done', 2, 1, ?)", [ITEM_A, NOW]);
    await db.run("INSERT INTO kn_segments (item_id, seq, text, locator) VALUES (?, 0, 'monthly rent due on the first', 'p1')", [ITEM_A]);
    await db.run("INSERT INTO kn_chunks (item_id, seq, text, locator, embedding) VALUES (?, 0, 'monthly rent', 'p1', ?)", [ITEM_A, new Uint8Array(16)]);
    await db.run("INSERT INTO kn_nodes (id, type, item_id, label, created_at) VALUES ('n1', 'source', ?, 'Lease agreement', ?)", [ITEM_A, NOW]);
    if (knowledge >= 2) await db.run("INSERT INTO kn_meta (key, value) VALUES ('embed_tag', 'gemini-embedding-001@512')");
  }
  return db;
}

const deps = { now: () => NOW + 1, newId: () => 'n0000000000000nn' };
const knDeps = { now: () => NOW + 1, embedTag: 'gemini-embedding-001@512' } as unknown as Parameters<typeof Knowledge.open>[1];

async function openAll(db: SqlPort) {
  const lib = await Library.open(db, deps);
  const scan = await ScanStore.open(db);
  const kn = await Knowledge.open(lib, knDeps);
  return { lib, scan, kn };
}

const versions = async (db: SqlPort) =>
  Object.fromEntries((await db.all('SELECT track, version FROM schema_tracks ORDER BY track')).map((r) => [r.track, r.version]));

async function assertLibraryKept(db: SqlPort, lib: Library) {
  assert.deepEqual(
    await db.all('SELECT rid, id, kind, title, folder_id, size_bytes, page_count FROM items ORDER BY rid'),
    [
      { rid: 7, id: ITEM_A, kind: 'pdf', title: 'Lease agreement', folder_id: 'f1', size_bytes: 2048, page_count: 3 },
      { rid: 9, id: ITEM_S, kind: 'scan', title: 'شناختی کارڈ', folder_id: null, size_bytes: 900, page_count: 2 },
    ],
  );
  assert.deepEqual(await db.all('SELECT item_id, tag_id FROM item_tags ORDER BY tag_id'), [
    { item_id: ITEM_A, tag_id: 't1' },
    { item_id: ITEM_S, tag_id: 't2' },
  ]);
  assert.deepEqual((await lib.search('rent')).map((h) => h.id), [ITEM_A]);
  assert.deepEqual((await lib.search('شناختی')).map((h) => h.id), [ITEM_S]);
}

test('PDF Editor 1.3.2 (library 1, scan 1) upgrades to every current track with its scan pages kept', async () => {
  const db = await oldDb(1, 1, 0);
  const { lib, scan } = await openAll(db);
  assert.deepEqual(await versions(db), { knowledge: KNOWLEDGE_STEPS.length, library: LIBRARY_STEPS.length, scan: SCAN_STEPS.length });
  await assertLibraryKept(db, lib);
  const pages = await scan.pages(ITEM_S);
  assert.deepEqual(
    pages.map((p) => [p.pageId, p.position, p.kind, p.rotation, p.filter, p.ocrState]),
    [
      ['p1', 0, 'card', 90, 'auto', 'done'],
      ['p2', 1, 'card', 90, 'auto', 'pending'],
    ],
  );
  // The new kinds the rebuild widened to are accepted, and deletes still cascade afterwards.
  await lib.createItem({ id: 'v0000000000000vv', kind: 'audio', title: 'Voice note' });
  assert.deepEqual(await db.first('PRAGMA foreign_keys'), { foreign_keys: 1 });
  await db.run('DELETE FROM items WHERE id = ?', [ITEM_S]);
  assert.deepEqual(await db.first('SELECT COUNT(*) AS n FROM scan_pages'), { n: 0 });
});

test('Nexus 1.4.0 (library 2, scan 1, knowledge 2) upgrades with its graph and vectors kept and new columns at 0', async () => {
  const db = await oldDb(2, 1, 2);
  const { lib, scan } = await openAll(db);
  assert.deepEqual(await versions(db), { knowledge: KNOWLEDGE_STEPS.length, library: LIBRARY_STEPS.length, scan: SCAN_STEPS.length });
  await assertLibraryKept(db, lib);
  assert.equal((await scan.pages(ITEM_S)).length, 2);
  assert.deepEqual(await db.all('SELECT item_id, stage, status, gen, attempts, embed_only, pauses FROM kn_jobs'), [
    { item_id: ITEM_A, stage: 'done', status: 'done', gen: 2, attempts: 1, embed_only: 0, pauses: 0 },
  ]);
  // Same embedding model: the stored vector stays (no re-embed sweep).
  assert.deepEqual(await db.first('SELECT COUNT(*) AS n FROM kn_chunks'), { n: 1 });
  assert.deepEqual(await db.first('SELECT COUNT(*) AS n FROM kn_nodes'), { n: 1 });
  for (const t of ['reminders', 'item_sources', 'item_due', 'item_expiry', 'kn_excluded', 'kn_minutes']) {
    assert.deepEqual(await db.first('SELECT COUNT(*) AS n FROM ' + t), { n: 0 }, t);
  }
});

test('a build that stored vectors without a model tag re-embeds them once, keeping segments and the graph', async () => {
  const db = await oldDb(2, 1, 1);
  await openAll(db);
  assert.deepEqual(await db.all('SELECT stage, status, gen FROM kn_jobs'), [{ stage: 'embed', status: 'queued', gen: 3 }]);
  assert.deepEqual(await db.first('SELECT COUNT(*) AS n FROM kn_chunks'), { n: 0 });
  assert.deepEqual(await db.first('SELECT COUNT(*) AS n FROM kn_segments'), { n: 1 });
  // A second start finds the tag and changes nothing.
  await openAll(db);
  assert.deepEqual(await db.all('SELECT stage, status, gen FROM kn_jobs'), [{ stage: 'embed', status: 'queued', gen: 3 }]);
});

test('each intermediate library version upgrades with the items, tags and words kept', async () => {
  for (let v = 1; v < LIBRARY_STEPS.length; v++) {
    const db = await oldDb(v, 1, v >= 2 ? 2 : 0);
    const { lib } = await openAll(db);
    await assertLibraryKept(db, lib);
    assert.equal(await db.first('SELECT COUNT(*) AS n FROM scan_pages').then((r) => r?.n), 2, `scan pages from library ${v}`);
  }
});

test('a step that fails leaves the old database and its data as they were', async () => {
  const db = await oldDb(2, 1, 2);
  await assert.rejects(migrate(db, 'library', [...LIBRARY_STEPS, 'DROP TABLE item_tags; SELECT * FROM no_such_table']));
  assert.deepEqual(await versions(db), { knowledge: 2, library: 2, scan: 1 });
  assert.deepEqual(await db.first('SELECT COUNT(*) AS n FROM item_tags'), { n: 2 });
  assert.equal(await db.first("SELECT name FROM sqlite_master WHERE name = 'reminders'"), null);
  assert.deepEqual(await db.first('PRAGMA foreign_keys'), { foreign_keys: 1 });
});
