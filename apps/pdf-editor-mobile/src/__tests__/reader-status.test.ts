import assert from 'node:assert/strict';
import { test } from 'node:test';

import { readerLine, readerResult, readReaderStatus, saveReaderStatus } from '../nexus/reader-status.ts';

function memoryDb() {
  const kv = new Map<string, string>();
  return {
    async first(_sql: string, params?: readonly unknown[]) {
      const v = kv.get(params?.[0] as string);
      return v === undefined ? null : { value: v };
    },
    async run(_sql: string, params?: readonly unknown[]) {
      kv.set(params?.[0] as string, params?.[1] as string);
    },
  };
}

test('the last status is kept and read back, and a long detail is cut', async () => {
  const db = memoryDb();
  assert.equal(await readReaderStatus(db), null);
  await saveReaderStatus(db, { kind: 'failed', at: 5, title: 'A', detail: 'x'.repeat(500) });
  const back = await readReaderStatus(db);
  assert.equal(back?.kind, 'failed');
  assert.equal(back?.detail?.length, 120);
});

test('a status that cannot be parsed reads as none', async () => {
  const db = memoryDb();
  await db.run('', ['reader:last', '{not json']);
  assert.equal(await readReaderStatus(db), null);
});

test('a PDF with no characters is reported as empty, one with text as read', () => {
  assert.deepEqual(readerResult('Scan', { pages: 3, text: ['', ' \n', ''] }, 1), { kind: 'empty', at: 1, title: 'Scan', pages: 3, chars: 0 });
  assert.equal(readerResult('CV', { pages: 2, text: ['hello', 'world'] }, 1).kind, 'read');
  assert.equal(readerResult('CV', { pages: 2, text: ['hello', 'world'] }, 1).chars, 10);
});

test('each outcome is a plain sentence with how long ago it was', () => {
  const now = 10 * 60_000;
  assert.match(readerLine(null, now), /has not started/);
  assert.equal(readerLine({ kind: 'page', at: now, detail: 'failed to load: net::ERR_FILE_NOT_FOUND' }, now), 'The reader page failed to load: net::ERR_FILE_NOT_FOUND. just now.');
  assert.equal(readerLine({ kind: 'page', at: now }, now), 'The reader page did something. just now.');
  assert.equal(readerLine({ kind: 'started', at: now - 30_000 }, now), 'The PDF reader started just now.');
  assert.equal(readerLine({ kind: 'idle', at: now - 5 * 60_000 }, now), 'No PDFs are waiting to be read. Checked 5 min ago.');
  assert.equal(
    readerLine({ kind: 'idle', at: now, gaveUp: 2, detail: 'A, B' }, now),
    'Nothing left to read except 2 PDFs it gave up on after three tries: A, B. Checked just now.',
  );
  assert.equal(readerLine({ kind: 'read', at: now, title: 'CV', pages: 1, chars: 1 }, now), 'Read "CV": 1 page, 1 character. just now.');
  assert.match(readerLine({ kind: 'empty', at: now, title: 'Scan' }, now), /"Scan" has no text to read\. It may be a scan\./);
  assert.match(readerLine({ kind: 'timeout', at: now - 2 * 3600_000, title: 'Big' }, now), /"Big" took longer than a minute.*2 h ago/);
  assert.match(readerLine({ kind: 'failed', at: now, title: 'Bad', detail: 'broken file' }, now), /Could not read "Bad": broken file\./);
  assert.match(readerLine({ kind: 'failed', at: now - 3 * 86400_000 }, now), /Could not read "a PDF"\. 3 days ago/);
});
