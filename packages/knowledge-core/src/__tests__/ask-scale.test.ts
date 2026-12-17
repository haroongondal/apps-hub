import assert from 'node:assert/strict';
import { test } from 'node:test';

import { EMBED_DIMS } from '../embedding.ts';
import { toBlob } from '../vectors.ts';
import { setup } from './helpers.ts';

const ITEMS = 400;
const PER_ITEM = 50; // 20,000 chunks

// Timing only: the number goes to the test output (and the handoff), it is not a pass mark, because machines differ.
test('Ask over 20,000 stored chunks reads them in pages and finds both the closest meaning and an exact number', async (t) => {
  const w = await setup();
  let seed = 3;
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31) * 2 - 1;
  const vec = () => Float32Array.from({ length: EMBED_DIMS }, rand);
  const question = vec();
  let target = '';
  await w.db.transaction(async (tx) => {
    for (let n = 0; n < ITEMS; n++) {
      const id = `item${String(n).padStart(12, '0')}`;
      const body = n === 123 ? 'receipt number RX-88231 for the fridge' : `page text ${n}`;
      await tx.run('INSERT INTO items (id, kind, title, created_at, updated_at) VALUES (?, ?, ?, 1, 1)', [id, 'pdf', `Doc ${n}`]);
      await tx.run('INSERT INTO items_fts (rowid, title, body) VALUES ((SELECT rid FROM items WHERE id = ?), ?, ?)', [id, `doc ${n}`, body]);
      for (let seq = 0; seq < PER_ITEM; seq++) {
        const v = n === 321 && seq === 7 ? question.map((x) => x + rand() * 0.01) : vec();
        const text = n === 123 && seq === 30 ? 'receipt number RX-88231 for the fridge' : `chunk ${n}-${seq}`;
        if (n === 321 && seq === 7) target = text;
        await tx.run('INSERT INTO kn_chunks (item_id, seq, text, locator, embedding) VALUES (?, ?, ?, NULL, ?)', [id, seq, text, toBlob(v)]);
      }
    }
  });
  assert.equal((await w.db.first('SELECT COUNT(*) AS n FROM kn_chunks'))?.n, ITEMS * PER_ITEM);
  w.ai.vectors.set('which fridge had receipt 88231', [...question]);
  let seen: string[] = [];
  w.ai.onAnswer = (_q, sources) => ((seen = sources), 'ok');

  await w.kn.ask('which fridge had receipt 88231'); // warm up
  const runs: number[] = [];
  for (let i = 0; i < 3; i++) {
    const start = performance.now();
    await w.kn.ask('which fridge had receipt 88231');
    runs.push(performance.now() - start);
  }
  const ms = Math.round(Math.min(...runs));
  t.diagnostic(`ask over ${ITEMS * PER_ITEM} chunks of ${EMBED_DIMS} dims: best of 3 = ${ms} ms (node:sqlite, this machine)`);
  assert.equal(seen[0], `Doc 321: ${target}`, 'the closest meaning comes first');
  assert.ok(seen.includes('Doc 123: receipt number RX-88231 for the fridge'), 'the exact number is in');
});
