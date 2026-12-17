import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Item } from '@apps-hub/library-core';

import { askTerms, Best, fuse, termHits } from '../ask-search.ts';
import { ASK_SOURCE_CHARS } from '../budget.ts';
import { Knowledge } from '../knowledge.ts';
import { LIFE_AREAS } from '../profile.ts';
import { cosine, fromBlob, toBlob, topK } from '../vectors.ts';
import { setup } from './helpers.ts';

const ZERO = new Array(32).fill(0);

// An item whose text the vectors never find (its vector is all zeros), but the Library's word search has its text.
async function world() {
  const w = await setup();
  const addText = async (title: string, text: string, opts: { meaning?: boolean } = {}) => {
    if (!opts.meaning) w.ai.vectors.set(text, ZERO);
    const item = await w.lib.createItem({ kind: 'note', title, body: text });
    w.texts.set(item.id, [{ text, locator: null }]);
    await w.kn.enqueue(item.id);
    await w.drain();
    return item;
  };
  const addMessage = async (sourceId: number, sourceAt: number, text: string) => {
    w.ai.vectors.set(text, ZERO);
    const { item } = await w.lib.putSourceItem({ app: 'inflow', sourceId, sourceAt, title: `Message ${sourceId}`, body: text });
    await w.kn.enqueueEmbedOnly(item.id, text);
    await w.drain();
    return item;
  };
  let seen: string[] = [];
  w.ai.onAnswer = (_q, sources) => {
    seen = sources;
    return 'An answer [1].';
  };
  const ask = async (q: string) => {
    seen = [];
    const answer = await w.kn.ask(q);
    return { answer, seen };
  };
  return { ...w, addText, addMessage, ask };
}

test('an invoice number the vectors miss is found by its exact words', async () => {
  const w = await world();
  await w.addText('Garden', 'what was the plan for the garden in spring', { meaning: true });
  const car = await w.addText('Car papers', 'Invoice INV-2231 from the Honda dealer, total 45,000 rupees');
  w.ai.onAnswer = (_q, sources) => `It was the car [${sources.findIndex((l) => l.startsWith('Car papers')) + 1}].`;
  const answer = await w.kn.ask('what was invoice 2231 for?');
  assert.deepEqual(answer.citations.map((c) => [c.itemId, c.text]), [[car.id, 'Invoice INV-2231 from the Honda dealer, total 45,000 rupees']]);
});

test('an Urdu name is found whichever yeh and kaf the question is typed with', async () => {
  const w = await world();
  const uncle = await w.addText('Family', 'چچا علی کا فون نمبر اور پتہ لکھا ہے'); // Urdu yeh (U+06CC) and kaf (U+06A9)
  for (const q of ['علي کا نمبر کیا ہے', 'علی كا نمبر']) {
    const { answer } = await w.ask(q);
    assert.deepEqual(answer.citations.map((c) => c.itemId), [uncle.id], q);
  }
});

test('words in a chunk count as the index counts them: a prefix of a word, marks and case ignored', () => {
  assert.equal(termHits(['inv', '2231'], 'Invoice INV-2231'), 2);
  assert.equal(termHits(['cafe'], 'Near the Café'), 1);
  assert.equal(termHits(['231'], 'INV-2231'), 0, 'not the middle of a number');
  assert.equal(termHits(['علي'], 'چچا عَلی'), 1);
  assert.deepEqual(askTerms('What is the INV-2231 for? kya hai'), ['inv', '2231']);
});

test('the word search reaches only what the vector search may: never a kept-out item', async () => {
  const w = await world();
  const keep = await w.addText('Kept', 'parcel tracking number ZX9981');
  // Keep out deletes the chunks; here a stray row stays behind, and the kept-out mark alone must still hold it back.
  await w.db.run('INSERT INTO kn_excluded (item_id, excluded_at) VALUES (?, ?)', [keep.id, 1]);
  const { answer, seen } = await w.ask('ZX9981');
  assert.deepEqual(answer.citations, []);
  assert.deepEqual(seen, []);
  assert.equal(w.ai.calls.answer, 0);
});

test('"from my messages" and "in 2025" narrow both searches before ranking', async () => {
  const w = await world();
  w.clock.now = new Date(2025, 5, 1).getTime();
  const own2025 = await w.addText('Bill 2025', 'electricity bill reference 7781');
  w.clock.now = new Date(2026, 5, 1).getTime();
  const own2026 = await w.addText('Bill 2026', 'electricity bill reference 7781 again');
  const msg = await w.addMessage(1, new Date(2025, 2, 3).getTime(), 'your electricity bill 7781 is due');
  w.clock.now = new Date(2026, 11, 2).getTime();
  const cited = async (q: string) => {
    const { seen } = await w.ask(q);
    return seen.length;
  };
  assert.equal(await cited('bill 7781'), 3);
  const ids = async (q: string) => {
    w.ai.onAnswer = (_q, sources) => sources.map((_, i) => `[${i + 1}]`).join(' ');
    return (await w.kn.ask(q)).citations.map((c) => c.itemId).sort();
  };
  assert.deepEqual(await ids('bill 7781 from my messages'), [msg.id]);
  assert.deepEqual(await ids('bill 7781 in my notes'), [own2025.id, own2026.id].sort());
  assert.deepEqual(await ids('bill 7781 in 2025'), [own2025.id, msg.id].sort(), 'a message counts by when it was sent');
  assert.deepEqual(await ids('mere messages mein bill 7781 in 2026'), []);
});

test('many exact matches still fit the character budget', async () => {
  const w = await world();
  for (let i = 0; i < 20; i++) await w.addText(`Doc ${i}`, `ref 5512 ${'filler words '.repeat(95)}${i}`);
  const { seen } = await w.ask('5512');
  assert.ok(seen.length > 0);
  assert.ok(seen.reduce((n, l) => n + l.length, 0) <= ASK_SOURCE_CHARS);
});

test('fusion puts a chunk both searches found first, then alternates by rank', () => {
  assert.deepEqual(
    fuse([['a', 'b', 'c'], ['c', 'd']], (x) => x, 10).map((h) => h.item),
    ['c', 'a', 'b', 'd'],
  );
  assert.deepEqual(fuse([['a', 'b', 'c'], []], (x) => x, 2).map((h) => h.item), ['a', 'b'], 'no word hits: the meaning order as it was');
});

test('the running best list equals a stable sort of everything, ties in arrival order', () => {
  let seed = 7;
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const scores = Array.from({ length: 500 }, () => Math.round(rand() * 20) / 20);
  for (const k of [1, 8, 40, 600]) {
    const best = new Best<number>(k);
    scores.forEach((s, i) => best.push(i, s));
    assert.deepEqual(best.items(), topK(scores.map((_, i) => i), (i) => scores[i], k), `k ${k}`);
  }
});

// Reading the vectors in pages must pick exactly what reading them all at once picked.
async function vectorWorld() {
  const w = await setup();
  let seed = 11;
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31) * 2 - 1;
  const vec = () => Float32Array.from({ length: 32 }, rand);
  const items: Item[] = [];
  for (let n = 0; n < 40; n++) {
    let item: Item;
    if (n % 4 === 0) item = (await w.lib.putSourceItem({ app: 'inflow', sourceId: n + 1, sourceAt: 1_000_000, title: `Msg ${n}`, body: '' })).item;
    else item = await w.lib.createItem({ kind: 'note', title: `Doc ${n}` });
    items.push(item);
    for (let seq = 0; seq < 1 + (n % 5); seq++) {
      // Every fifth chunk repeats a vector, so equal scores are tested too.
      const v = seq === 4 ? fromBlob((await w.db.first('SELECT embedding FROM kn_chunks LIMIT 1'))!.embedding as Uint8Array) : vec();
      await w.db.run('INSERT INTO kn_chunks (item_id, seq, text, locator, embedding) VALUES (?, ?, ?, NULL, ?)', [item.id, seq, `chunk ${n}-${seq}`, toBlob(v)]);
    }
  }
  const question = vec();
  w.ai.vectors.set('qqq zzz', [...question]);
  LIFE_AREAS.forEach((a) => w.ai.vectors.set(a.probe, [...vec()]));
  return { ...w, question };
}

const textOf = (line: string) => line.slice(line.indexOf(': ') + 2);

test('paged reading picks the same chunks as reading every row, for a question and for a profile', async () => {
  const w = await vectorWorld();
  const rows = await w.db.all(
    `SELECT c.item_id, c.seq, c.text, c.embedding, s.app FROM kn_chunks c JOIN items i ON i.id = c.item_id
     LEFT JOIN item_sources s ON s.item_id = c.item_id ORDER BY c.item_id, c.seq`,
  );
  // The code before paging, kept here as the reference.
  const expected = topK(rows, (r) => cosine(w.question, fromBlob(r.embedding as Uint8Array)), 8).filter((h) => h.score > 0).map((h) => h.item.text);
  const probes = LIFE_AREAS.map((a) => Float32Array.from(w.ai.vectors.get(a.probe)!));
  const chunks = rows.map((r) => ({ r, v: fromBlob(r.embedding as Uint8Array) }));
  const taken = new Set<unknown>();
  const perItem = new Map<string, number>();
  const profileExpected: unknown[] = [];
  for (const probe of probes) {
    for (const [own, quota] of [[true, 3], [false, 1]] as const) {
      const pool = chunks.filter((c) => !taken.has(c.r) && (c.r.app === null || c.r.app === undefined) === own);
      let n = 0;
      for (const { item, score } of topK(pool, (c) => cosine(probe, c.v), quota * 4)) {
        const id = item.r.item_id as string;
        if (n === quota) break;
        if (score <= 0 || (perItem.get(id) ?? 0) >= 3) continue;
        perItem.set(id, (perItem.get(id) ?? 0) + 1);
        taken.add(item.r);
        profileExpected.push(item.r.text);
        n++;
      }
    }
  }
  assert.ok(expected.length === 8 && profileExpected.length > 10);

  let seen: string[] = [];
  w.ai.onAnswer = (_q, sources) => ((seen = sources), 'ok');
  for (const askPage of [1, 3, 7, 100_000]) {
    const kn = await Knowledge.open(w.lib, { ai: w.ai, content: w.content, embedTag: 'test-model', now: () => 1, newId: () => 'x', askPage });
    await kn.ask('qqq zzz');
    assert.deepEqual(seen.map(textOf), expected, `question, page ${askPage}`);
    await kn.ask('tell me about me');
    assert.deepEqual(seen.map(textOf), profileExpected, `profile, page ${askPage}`);
  }
});

test('linked ideas from the graph obey the same filters: "in 2025" leaves out an idea from a 2026 item', async () => {
  const w = await setup();
  const mentions = (atom: string) => () => ({ concepts: [{ label: 'Kafka', aliases: [] }], atoms: [{ text: atom, segment: 0, concepts: ['Kafka'] }], relations: [] });
  w.clock.now = new Date(2025, 3, 1).getTime();
  w.ai.onExtract = mentions('Kafka keeps an ordered log');
  await w.add('Systems 2025', 'kafka partitions order events');
  await w.drain();
  w.clock.now = new Date(2026, 3, 1).getTime();
  w.ai.onExtract = mentions('Use Kafka for the audit trail');
  w.ai.vectors.set('unrelated words here', ZERO);
  await w.add('Voice 2026', 'unrelated words here', 'audio');
  await w.drain();
  let seen: string[] = [];
  w.ai.onAnswer = (_q, sources) => ((seen = sources), 'ok');
  await w.kn.ask('how does kafka order events');
  assert.ok(seen.includes('Voice 2026: Use Kafka for the audit trail'), 'without a filter the linked idea comes along');
  await w.kn.ask('how does kafka order events in 2025');
  assert.ok(seen.some((l) => l.startsWith('Systems 2025')));
  assert.ok(!seen.some((l) => l.startsWith('Voice 2026')), seen.join('\n'));
});
