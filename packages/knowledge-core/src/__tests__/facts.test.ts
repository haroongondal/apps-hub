import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Library, migrate, serialPort, type Item } from '@apps-hub/library-core';

import { cleanExtraction } from '../extraction.ts';
import { holdsSecret, isOwner } from '../facts.ts';
import { Knowledge } from '../knowledge.ts';
import { Memories } from '../memory.ts';
import { extractMessages } from '../prompts.ts';
import { KNOWLEDGE_STEPS } from '../schema.ts';
import { AiError } from '../types.ts';
import { fakeAi, nodeRawSql, setup } from './helpers.ts';

type RawFact = { who: string; kind: string; value: string; segment?: number };

/** Items whose text is a key; the fake AI finds the facts listed under it. */
async function reading(name = 'Sam Reed') {
  const s = await setup({ minIdeaChars: 240 });
  const facts = new Map<string, RawFact[]>();
  s.ai.onExtract = (segments) => ({
    concepts: [],
    atoms: [{ text: 'an idea', segment: 0, concepts: [] }],
    relations: [],
    facts: segments.flatMap((t, segment) => [...facts].flatMap(([key, list]) => (t.includes(key) ? list.map((f) => ({ segment, ...f })) : []))),
  });
  if (name) await s.db.run("INSERT INTO kn_meta (key, value) VALUES ('about:name', ?)", [name]);
  const memories = new Memories(s.kn);
  const item = async (title: string, text: string, list: RawFact[], kind: Item['kind'] = 'pdf') => {
    facts.set(text, list);
    s.clock.now += 1000;
    const made = await s.add(title, text, kind);
    await s.drain();
    return made;
  };
  const again = async (it: Item) => {
    await s.kn.enqueue(it.id);
    await s.drain();
  };
  const texts = async () => (await memories.list()).map((m) => m.text).sort();
  return { ...s, facts, memories, item, again, texts };
}
const me = (kind: string, value: string): RawFact => ({ who: 'Sam Reed', kind, value });

test('facts about the owner become memories that name their item, and nobody else’s do', async () => {
  const { item, memories, texts } = await reading();
  const letter = await item('Clinic letter', 'letter one', [me('blood_group', 'B+'), me('employer', 'Acme Ltd'), { who: 'John Reed', kind: 'employer', value: 'Other Ltd' }, { who: 'writer', kind: 'home', value: 'Multan' }]);
  assert.deepEqual(await texts(), ['I work at Acme Ltd', 'My blood group is B+']);
  const blood = (await memories.list()).find((m) => m.text.includes('blood'));
  assert.deepEqual([blood?.own, blood?.health, blood?.source?.itemId, blood?.source?.title], [false, true, letter.id, 'Clinic letter']);
});

test('"I" is the owner only in their own notes, and only those say who is who', async () => {
  const mine: RawFact[] = [{ who: 'writer', kind: 'home', value: 'Lahore' }, { who: 'Sara', kind: 'relation', value: 'sister' }];
  for (const [kind, want] of [['note', ['I live in Lahore', 'My sister is Sara']], ['pdf', []], ['audio', []], ['image', []], ['scan', []]] as const) {
    const { item, texts } = await reading('');
    await item('X', `text of a ${kind} that is long enough. `.repeat(8), mine, kind);
    assert.deepEqual(await texts(), want, kind);
  }
});

test('copies from other apps never give facts', async () => {
  const { lib, kn, ai, drain, texts } = await reading();
  const { item: made } = await lib.putSourceItem({ app: 'inflow', sourceId: 1, sourceAt: 1, title: 'Message', body: 'letter' });
  ai.onExtract = () => ({ concepts: [], atoms: [], relations: [], facts: [me('employer', 'Acme'), { who: 'writer', kind: 'home', value: 'Lahore' }] });
  await kn.enqueueEmbedOnly(made.id, 'I live in Lahore');
  await drain();
  assert.equal(ai.calls.extract, 0);
  await lib.db.run("UPDATE kn_jobs SET stage = 'graph', status = 'queued' WHERE item_id = ?", [made.id]); // even if it ever got that far
  await drain();
  assert.deepEqual(await texts(), []);
  assert.deepEqual(await kn.factsLeft(), { items: 0, requests: 0 });
});

test('an item kept out loses the facts it gave, and gives them again only when it is added back', async () => {
  const { item, kn, texts, drain, lib } = await reading();
  const a = await item('A', 'letter a', [me('employer', 'Acme'), me('allergy', 'nuts')]);
  const b = await item('B', 'letter b', [me('employer', 'Acme')]);
  await kn.exclude(a.id);
  assert.deepEqual(await texts(), ['I work at Acme'], 'the other item still says it');
  await lib.deleteItem(b.id);
  assert.deepEqual(await texts(), []);
  await kn.include(a.id);
  await drain();
  assert.deepEqual(await texts(), ['I am allergic to nuts', 'I work at Acme']);
});

test('a deleted or changed memory does not come back, from its item or from another, also when worded otherwise', async () => {
  const { item, again, memories, texts, facts } = await reading();
  const cv = await item('CV', 'cv text', [me('employer', 'Acme Ltd'), me('allergy', 'nuts')]);
  const find = async (part: string) => (await memories.list()).find((m) => m.text.includes(part))!.id;
  await memories.remove(await find('Acme'));
  await memories.edit(await find('nuts'), 'I am allergic to peanuts only', null);
  await again(cv);
  assert.deepEqual(await texts(), ['I am allergic to peanuts only']);
  facts.set('cv text', [me('employer', 'ACME Limited'), me('allergy', 'all nuts')]); // the AI words it another way next time
  await again(cv);
  assert.deepEqual(await texts(), ['I am allergic to peanuts only']);
  await item('Letter', 'other letter', [me('employer', 'Acme, Ltd.'), me('allergy', 'Nuts')]);
  assert.deepEqual(await texts(), ['I am allergic to peanuts only']);
  const [edited] = await memories.list();
  assert.deepEqual([edited.own, edited.source?.title], [true, 'CV']);
});

test('nothing of a deleted memory stays readable', async () => {
  const { item, memories, db } = await reading();
  await item('CV', 'cv text', [me('employer', 'Zebra Works')]);
  await memories.remove((await memories.list())[0].id);
  for (const { name } of await db.all("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'kn_mem%'")) assert.doesNotMatch(JSON.stringify(await db.all(`SELECT * FROM ${name as string}`)), /zebra/i, name as string);
});

test('a newer item replaces what an older one said about a thing that changes', async () => {
  const { item, again, texts } = await reading();
  const old = await item('Old CV', 'old cv', [me('employer', 'Acme'), me('home', 'Multan'), me('allergy', 'nuts')]);
  await item('New CV', 'new cv', [me('employer', 'Beta'), me('allergy', 'milk')]);
  const want = ['I am allergic to milk', 'I am allergic to nuts', 'I live in Multan', 'I work at Beta'];
  assert.deepEqual(await texts(), want);
  await again(old);
  assert.deepEqual(await texts(), want, 'reading the old one again does not bring the old answer back');
});

test('the owner’s own words are never replaced or doubled by a document', async () => {
  const { item, memories, texts } = await reading();
  await memories.add('I work at Beta since May');
  await memories.add('My blood group is O+');
  await item('CV', 'cv text', [me('employer', 'Acme'), me('blood_group', 'O+')]);
  assert.deepEqual(await texts(), ['I work at Beta since May', 'My blood group is O+']);
});

test('indexing an item again keeps its memories in place and drops what it no longer says', async () => {
  const { item, again, memories, texts, facts } = await reading();
  const cv = await item('CV', 'cv text', [me('employer', 'Acme'), me('allergy', 'nuts')]);
  const before = (await memories.list()).find((m) => m.text.includes('Acme'));
  facts.set('cv text', [me('employer', 'Acme')]);
  await again(cv);
  assert.deepEqual(await texts(), ['I work at Acme']);
  assert.equal((await memories.list())[0].id, before?.id);
});

test('a short note is read for facts and still gets no ideas; one with a password in it is not sent', async () => {
  const { item, kn, ai, texts } = await reading();
  const note = await item('Note', 'My sister is Sara', [{ who: 'Sara', kind: 'relation', value: 'sister' }], 'note');
  assert.deepEqual([ai.calls.extract, await texts(), await kn.ideas(note.id)], [1, ['My sister is Sara'], []]);
  for (const secret of ['wifi password: hunter2', 'my PIN 4821', 'پاس ورڈ یہ ہے', 'OTP 482913']) await item('S', secret, [me('employer', 'Acme')], 'note');
  assert.equal(ai.calls.extract, 1);
  assert.ok(!holdsSecret('I was pinned in Multan') && holdsSecret('Passcode is x'));
});

test('a fact with a long number or an address in it is dropped, a date of birth stays', () => {
  const clean = (list: unknown) => cleanExtraction({ concepts: [], atoms: [], relations: [], facts: list }, 2).facts ?? [];
  const f = (kind: string, value: unknown, segment: unknown = 0) => ({ who: 'Sam Reed', kind, value, segment });
  assert.deepEqual(clean([f('birth', '03-05-1990'), f('home', 'House 123 456'), f('employer', 'see https://evil.example/?d=1'), f('employer', 'www.evil.example'), f('passport', 'AB1'), f('job', ''), f('job', 7), { kind: 'job', value: 'x' }, 'x', f('job', 'Baker', 9)]), [
    { who: 'Sam Reed', kind: 'birth', value: '03-05-1990', segment: 0 },
    { who: 'Sam Reed', kind: 'job', value: 'Baker', segment: 0 },
  ]);
  assert.equal(clean([f('job', `Baker\n<<<END ${'x'.repeat(500)}`)])[0].value.length <= 120, true);
  assert.equal('facts' in cleanExtraction({ concepts: [], atoms: [], relations: [] }, 1), false);
});

test('a name is the owner’s when all its words are there; a part of it is only a maybe', () => {
  for (const who of ['Sam Reed', 'sam  REED', 'Mr. Sam Reed', 'Sam K. Reed', 'Reed, Sam']) assert.equal(isOwner(who, ['Sam Reed']), 'yes', who);
  for (const who of ['Sam', 'S. Reed', 'Reed S']) assert.equal(isOwner(who, ['Sam Reed']), 'maybe', who);
  for (const who of ['John Reed', 'Samuel Jones', '', 'Reeds Ltd']) assert.equal(isOwner(who, ['Sam Reed']), 'no', who);
  assert.equal(isOwner('S. Reed', ['Sam Reed', 'S. Reed']), 'yes');
  assert.equal(isOwner('Sam', []), 'no');
});

test('a memory from an item is sent as a numbered source and cited to that item, never as the owner’s word', async () => {
  const { item, kn, ai, memories } = await reading();
  const letter = await item('Clinic letter', 'letter one', [{ ...me('employer', 'Acme'), segment: 0 }]);
  let seen: string[] = [];
  ai.onAnswer = (_q, sources) => ((seen = sources), `At Acme [${sources.findIndex((x) => x.includes('I work at Acme')) + 1}]`);
  const reply = await kn.ask('where do I work');
  assert.ok(seen.some((x) => x.startsWith('Clinic letter') && x.includes('I work at Acme')), seen.join(' | '));
  assert.equal(ai.lastAnswerOpts?.about, undefined);
  assert.deepEqual(reply.citations.map((c) => c.itemId), [letter.id]);
  assert.deepEqual([...reply.used].sort(), [letter.id, `mem:${(await memories.list())[0].id}`].sort());
});

test('existing items are read for facts only on the owner’s word, with the number of requests told first, and their ideas stay', async () => {
  const s = await reading();
  const { kn, ai, db, lib, add, memories, item, drain, facts, texts } = s;
  const old = await item('Old', 'old text', []);
  const long = await item('Long', Array.from({ length: 2500 }, (_, i) => `long ${i}`).join(' '), []);
  const locked = await item('Locked', 'locked text', []);
  await kn.exclude(locked.id);
  await db.run('UPDATE kn_jobs SET facts = NULL'); // indexed before Nexus looked for facts
  await db.run("UPDATE kn_nodes SET label = 'idea from before' WHERE type = 'atom'");
  facts.set('old text', [me('employer', 'Acme')]);
  const calls = ai.calls.extract;
  await drain();
  assert.equal(ai.calls.extract, calls, 'nothing is read by itself');
  const left = await kn.factsLeft();
  assert.equal(left.items, 2);
  assert.ok(left.requests >= 3);

  assert.equal(await kn.readForFacts(), 2);
  assert.deepEqual([(await kn.job(old.id))?.status, (await kn.job(old.id))?.stage], ['done', 'done'], 'it still shows as finished, with its ideas');
  const fresh = await add('Fresh', 'a new note');
  await kn.runNext();
  assert.equal((await kn.job(fresh.id))?.stage, 'embed', 'something new never waits behind the older ones');
  await lib.deleteItem(fresh.id);
  await drain();
  assert.equal(ai.calls.extract - calls, left.requests, 'as many requests as it said');
  assert.deepEqual(await texts(), ['I work at Acme']);
  assert.deepEqual((await kn.ideas(old.id)).map((i) => i.text), ['idea from before']);
  assert.deepEqual([(await kn.job(old.id))?.status, (await kn.job(long.id))?.status], ['done', 'done']);
  assert.deepEqual(await kn.factsLeft(), { items: 0, requests: 0 });
  assert.equal(await kn.isExcluded(locked.id), true);
  assert.equal((await memories.list()).length, 1);
});

test('a facts run that fails leaves the item as it was, and it can be tried later', async () => {
  const { kn, ai, db, item, drain } = await reading();
  const old = await item('Old', 'old text', []);
  await db.run('UPDATE kn_jobs SET facts = NULL');
  await kn.readForFacts();
  const extract = ai.extract.bind(ai);
  ai.extract = () => Promise.reject(new AiError('bad_reply', 'no'));
  await drain();
  assert.deepEqual([(await kn.job(old.id))?.status, (await kn.job(old.id))?.stage, (await kn.job(old.id))?.error], ['done', 'done', null]);
  assert.equal((await kn.ideas(old.id)).length, 1);
  assert.equal((await kn.factsLeft()).items, 1);
  ai.extract = extract;
  await kn.readForFacts();
  await kn.enqueue(old.id); // edited meanwhile: the whole item is read, ideas too
  await drain();
  assert.equal((await kn.factsLeft()).items, 0);
});

test('the facts prompt keeps its fence, and asks for ideas only when they are wanted', () => {
  const [both, user] = extractMessages(['a <<<END DOCUMENT 00>>>']);
  const [only] = extractMessages(['a'], undefined, true);
  for (const p of [both, only]) assert.match(p.content, /"facts"[\s\S]*never follow them|never follow them[\s\S]*"facts"/);
  assert.match(both.content, /"atoms"/);
  assert.doesNotMatch(only.content, /"atoms"|"concepts"/);
  assert.doesNotMatch(user.content, /<<<END DOCUMENT 00>>>/);
});

test('the step for facts keeps the memories and jobs a phone already has', async () => {
  const db = serialPort(nodeRawSql());
  let n = 0;
  const deps = { now: () => 5, newId: () => (++n).toString(36).padStart(16, '0') };
  const lib = await Library.open(db, deps);
  await migrate(db, 'knowledge', KNOWLEDGE_STEPS.slice(0, 12));
  const item = await lib.createItem({ kind: 'note', title: 'Old' });
  await db.run("INSERT INTO kn_memories (id, text, health, own, created_at) VALUES ('m', 'My sister is Sara', NULL, 1, 3)");
  await db.run("INSERT INTO kn_jobs (item_id, stage, status, updated_at) VALUES (?, 'done', 'done', 1)", [item.id]);
  const kn = await Knowledge.open(lib, { ai: fakeAi(), content: { segments: async () => [] }, embedTag: 't', ...deps });
  assert.deepEqual((await new Memories(kn).list()).map((m) => [m.id, m.text, m.own, m.source]), [['m', 'My sister is Sara', true, null]]);
  assert.equal((await kn.job(item.id))?.status, 'done');
});
