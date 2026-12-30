import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ASK_SOURCE_CHARS, CV_FLOOR, fitSources, type Budgeted } from '../budget.ts';
import { MAX_CHUNK } from '../chunk.ts';
import { Knowledge } from '../knowledge.ts';
import { LIFE_AREAS } from '../profile.ts';
import { AiError } from '../types.ts';
import { setup } from './helpers.ts';

const line = (tag: string, n: number) => `${tag}: ${'x'.repeat(n - tag.length - 2)}`;
const total = (lines: string[]) => lines.reduce((n, l) => n + l.length, 0);

test('sources that already fit are sent whole and in order', () => {
  const list: Budgeted[] = [
    { line: 'CV: a', tier: 'cv', score: 0 },
    { line: 'Own: b', tier: 'own', score: 0.9 },
    { line: 'Msg: c', tier: 'message', score: 0.8 },
    { line: 'Atom: d', tier: 'atom', score: 0 },
  ];
  assert.deepEqual(fitSources(list).map((f) => f.line), ['CV: a', 'Own: b', 'Msg: c', 'Atom: d']);
});

test('the trim order is ideas, messages, CVs cut, own items weakest first, then whole CVs', () => {
  const list: Budgeted[] = [
    { line: line('cv1', 3000), tier: 'cv', score: 0 },
    { line: line('cv2', 3000), tier: 'cv', score: 0 },
    { line: line('own-strong', 1000), tier: 'own', score: 0.9 },
    { line: line('own-weak', 1000), tier: 'own', score: 0.1 },
    { line: line('msg-strong', 1000), tier: 'message', score: 0.95 },
    { line: line('msg-weak', 1000), tier: 'message', score: 0.2 },
    { line: line('atom1', 100), tier: 'atom', score: 0 },
    { line: line('atom2', 100), tier: 'atom', score: 0 },
  ];
  const kept = (budget: number) => fitSources(list, budget).map((f) => f.line.split(':')[0]);
  const all = ['cv1', 'cv2', 'own-strong', 'own-weak', 'msg-strong', 'msg-weak', 'atom1', 'atom2'];
  assert.deepEqual(kept(10_200), all);
  assert.deepEqual(kept(10_100), all.filter((t) => t !== 'atom2'), 'the last idea goes first');
  assert.deepEqual(kept(10_000), all.filter((t) => !t.startsWith('atom')));
  assert.deepEqual(kept(9_000), ['cv1', 'cv2', 'own-strong', 'own-weak', 'msg-strong'], 'the weaker message goes first');
  assert.deepEqual(kept(8_000), ['cv1', 'cv2', 'own-strong', 'own-weak']);

  // Then the CVs are cut, the last one first, but not below the floor, before any own item goes.
  const cutOnce = fitSources(list, 7_000);
  assert.deepEqual(cutOnce.map((f) => f.line.length), [3000, 2000, 1000, 1000]);
  const cutBoth = fitSources(list, 6_000);
  assert.deepEqual(cutBoth.map((f) => f.line.length), [2500, CV_FLOOR, 1000, 1000]);
  assert.ok(cutBoth[0].line.startsWith('cv1: '));

  const floor = 2 * CV_FLOOR;
  assert.deepEqual(kept(floor + 1000), ['cv1', 'cv2', 'own-strong'], 'the weaker own item goes before the stronger');
  assert.deepEqual(kept(floor), ['cv1', 'cv2']);
  assert.deepEqual(kept(CV_FLOOR), ['cv1'], 'whole CVs go last, the last one first');
  for (const budget of [10_000, 7_000, 6_000, 4_000, 3_000, 1_500]) assert.ok(total(fitSources(list, budget).map((f) => f.line)) <= budget, `${budget}`);
});

test('a cut never leaves half of a character', () => {
  const cv = `CV: ${'😀'.repeat(1000)}`;
  const [only] = fitSources([{ line: cv, tier: 'cv', score: 0 }], CV_FLOOR);
  assert.ok(only.line.length <= CV_FLOOR);
  assert.doesNotMatch(only.line, /[\ud800-\udbff]$/);
});

test('a profile question over a large library stays under the budget and keeps the owner first', async () => {
  const { kn, ai, add, drain, db } = await setup();
  const words = LIFE_AREAS.map((a) => a.probe).join(' ');
  for (let i = 0; i < 40; i++) await add(`Own ${i}`, `${words} ${'owner '.repeat(i)}`.repeat(4).slice(0, MAX_CHUNK * 3));
  for (let i = 0; i < 20; i++) {
    const m = await add(`Message ${i}`, `${words} message ${i}`);
    await db.run("INSERT INTO item_sources (item_id, app, source_id, source_at) VALUES (?, 'inflow', ?, 1)", [m.id, i + 1]);
  }
  await drain();
  const extras = [1, 2, 3].map((n) => ({ id: `cv:${n}`, title: `CV: Sam ${n}`, text: `Sam Reed ${n} resume `.repeat(400).slice(0, 6000) }));

  let seen: string[] = [];
  ai.onAnswer = (_q, sources) => ((seen = sources), 'Profile [1].');
  const answer = await kn.ask('what do you know about me', { extras, about: { name: 'Sam Reed' } });

  assert.ok(total(seen) <= ASK_SOURCE_CHARS, `${total(seen)} characters sent`);
  assert.ok(!seen.some((s) => s.startsWith('From Inflow')), 'messages go before the owner\'s own items');
  assert.ok(seen.some((s) => s.startsWith('Own ')), 'the owner\'s own items stay');
  assert.deepEqual(seen.slice(0, 3).map((s) => s.slice(0, 9)), ['CV: Sam 1', 'CV: Sam 2', 'CV: Sam 3'], 'CVs are cut, not dropped, while own items are left');
  assert.ok(seen.slice(0, 3).every((s) => s.length <= 6000 && s.length >= CV_FLOOR));
  assert.equal(answer.citations[0].itemId, 'cv:1');
  assert.equal(answer.citations[0].text.length + 'CV: Sam 1: '.length, seen[0].length, 'the cited text is what was sent');
});

test('the life-area probes are embedded once per embedding model', async () => {
  const { kn, ai, add, drain, lib, content } = await setup();
  await add('Clinic report', 'doctor diagnosis medicine prescription');
  await drain();
  const sent: string[][] = [];
  const embed = ai.embed.bind(ai);
  ai.embed = async (texts) => (sent.push(texts), embed(texts));
  const probes = LIFE_AREAS.map((a) => a.probe);
  const probeCalls = () => sent.filter((t) => t.includes(probes[0])).length;

  const first = await kn.ask('what do you know about me');
  await kn.ask('who am i');
  await kn.ask('when does the depot open');
  assert.equal(probeCalls(), 1, 'probes embedded on the first profile question only');
  assert.deepEqual(sent[1], ['who am i'], 'the second profile question embeds only itself');
  const again = await kn.ask('what do you know about me');
  assert.deepEqual(again.citations.map((c) => c.itemId), first.citations.map((c) => c.itemId), 'stored probes find the same sources');

  // Another model (or size) names a new key, so the probes are embedded again, once.
  const other = await Knowledge.open(lib, { ai, content, embedTag: 'other-model@256', now: () => 1, newId: () => 'z' });
  await other.ask('what do you know about me');
  await other.ask('what do you know about me');
  assert.equal(probeCalls(), 2);
  const keys = await lib.db.all("SELECT key FROM kn_meta WHERE key LIKE 'probes:%'");
  assert.deepEqual(keys.map((k) => k.key), ['probes:other-model@256'], 'only the current model\'s probes are kept');
});

test('a stored probe row that does not match the probes is embedded again', async () => {
  const { kn, ai, add, drain, db } = await setup();
  await add('Clinic report', 'doctor diagnosis medicine prescription');
  await drain();
  await db.run("INSERT INTO kn_meta (key, value) VALUES ('probes:test-model', ?)", [JSON.stringify({ probes: ['old wording'], vectors: [[1]] })]);
  const sent: string[][] = [];
  const embed = ai.embed.bind(ai);
  ai.embed = async (texts) => (sent.push(texts), embed(texts));
  await kn.ask('what do you know about me');
  assert.equal(sent[0].length, 1 + LIFE_AREAS.length);
  await db.run("UPDATE kn_meta SET value = 'not json' WHERE key = 'probes:test-model'");
  await kn.ask('what do you know about me');
  assert.equal(sent[1].length, 1 + LIFE_AREAS.length);
});

// Phone check 2026-12-30: a short question was "too long". Groq counts tokens (8,000 a minute for a free key, HTTP 413), and 12,000 characters of numbers or Urdu are more of them than of English.
test('sources the service finds too long are sent once more at half the length, and nothing else is sent again', async () => {
  const { kn, ai, add, drain } = await setup();
  for (let i = 0; i < 20; i++) await add(`Bill ${i}`, `zebra bill ${i} ${'4711 '.repeat(400)}`.slice(0, MAX_CHUNK));
  await drain();
  const sizes: number[] = [];
  let limit = 7_000;
  let refuse = new AiError('too_long', 'too long');
  ai.onAnswer = (_q, sources) => {
    sizes.push(total(sources));
    if (total(sources) > limit) throw refuse;
    return `Paid [${sources.length}].`;
  };
  const answer = await kn.ask('zebra bill');
  assert.equal(sizes.length, 2);
  assert.ok(sizes[0] > limit && sizes[1] <= ASK_SOURCE_CHARS / 2 && sizes[1] > 0, `${sizes}`);
  assert.equal(answer.citations.length, 1);
  assert.ok(answer.used.length < 8 && answer.used.includes(answer.citations[0].itemId), 'made from what the second request held');

  limit = 0;
  sizes.length = 0;
  await assert.rejects(kn.ask('zebra bill'), refuse);
  assert.equal(sizes.length, 2, 'twice at most');
  for (const kind of ['rate', 'timeout', 'dropped', 'unanswered'] as const) {
    refuse = new AiError(kind, 'x');
    sizes.length = 0;
    await assert.rejects(kn.ask('zebra bill'), refuse);
    assert.equal(sizes.length, 1, kind);
  }
});
