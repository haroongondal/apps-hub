import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';

import type { Item } from '@apps-hub/library-core';

import { nextUnindexedPdf } from '../nexus/pdf-pick.ts';
import { forgetTries, givenUpPdfs, MAX_PDF_TRIES, noteTry } from '../nexus/pdf-tries.ts';

type Value = string | number | null;

// kn_meta as knowledge-core creates it.
function metaDb() {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE kn_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
  return {
    async all(sql: string, params: readonly unknown[] = []) {
      return db.prepare(sql).all(...(params as Value[])).map((r) => ({ ...(r as Record<string, Value>) }));
    },
    async run(sql: string, params: readonly unknown[] = []) {
      db.prepare(sql).run(...(params as Value[]));
    },
  };
}

const pdf = (id: string): Item => ({ id, kind: 'pdf', sizeBytes: 1000 }) as Item;

test('a PDF that keeps failing is tried three times, across launches, then left alone', async () => {
  const db = metaDb();
  const items = [pdf('stuck'), pdf('fine')];
  const existing = new Set(['stuck', 'fine']);
  const launch = async () => {
    const session = new Set<string>(); // the in-memory set one launch keeps
    const givenUp = await givenUpPdfs(db, existing);
    const picked: string[] = [];
    for (;;) {
      const item = nextUnindexedPdf(items, { hasPages: () => false, excluded: new Set(), tried: new Set([...session, ...givenUp]) });
      if (!item) return picked;
      session.add(item.id);
      await noteTry(db, item.id);
      picked.push(item.id);
    }
  };
  for (let i = 0; i < MAX_PDF_TRIES; i++) assert.deepEqual(await launch(), ['stuck', 'fine'], `launch ${i + 1}`);
  assert.deepEqual(await launch(), [], 'after three tries neither is read again');
  assert.deepEqual([...(await givenUpPdfs(db, existing))].sort(), ['fine', 'stuck']);
});

test('a PDF that was read is forgotten, and so is one no longer in the library', async () => {
  const db = metaDb();
  for (let i = 0; i < MAX_PDF_TRIES; i++) await noteTry(db, 'gone');
  await noteTry(db, 'read');
  await noteTry(db, 'read');
  await noteTry(db, 'waiting');
  await forgetTries(db, 'read');
  assert.deepEqual([...(await givenUpPdfs(db, new Set(['read', 'waiting'])))], []);
  const left = await db.all('SELECT key, value FROM kn_meta ORDER BY key');
  assert.deepEqual(left, [{ key: 'pdftext:waiting', value: '1' }], 'only the one still waiting keeps a count');
});

test('two tries leave a PDF in play; the third gives it up', async () => {
  const db = metaDb();
  await noteTry(db, 'a');
  await noteTry(db, 'a');
  assert.equal((await givenUpPdfs(db, new Set(['a']))).has('a'), false);
  await noteTry(db, 'a');
  assert.equal((await givenUpPdfs(db, new Set(['a']))).has('a'), true);
});
