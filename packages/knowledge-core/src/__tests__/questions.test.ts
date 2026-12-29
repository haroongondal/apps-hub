import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Library, migrate, serialPort, type Item } from '@apps-hub/library-core';

import { Knowledge } from '../knowledge.ts';
import { Memories } from '../memory.ts';
import { MAX_OPEN, Questions } from '../questions.ts';
import { KNOWLEDGE_STEPS } from '../schema.ts';
import { fakeAi, nodeRawSql, setup } from './helpers.ts';

type RawFact = { who: string; kind: string; value: string };
async function reading(name = 'Sam Reed') {
  const s = await setup({ minIdeaChars: 240 });
  const facts = new Map<string, RawFact[]>();
  s.ai.onExtract = (segments) => ({ concepts: [], atoms: [], relations: [], facts: segments.flatMap((t, segment) => (facts.get(t) ?? []).map((f) => ({ segment, ...f }))) });
  if (name) await s.db.run("INSERT INTO kn_meta (key, value) VALUES ('about:name', ?)", [name]);
  const memories = new Memories(s.kn);
  const questions = new Questions(s.kn);
  const item = async (title: string, list: RawFact[], kind: Item['kind'] = 'pdf') => {
    facts.set(`text of ${title}`, list);
    s.clock.now += 1000;
    const made = await s.add(title, `text of ${title}`, kind);
    await s.drain();
    return made;
  };
  const again = async (it: Item) => {
    await s.kn.enqueue(it.id);
    await s.drain();
  };
  const texts = async () => (await memories.list()).map((m) => m.text).sort();
  const asked = async () => (await questions.open()).map((q) => q.text);
  return { ...s, facts, memories, questions, item, again, texts, asked };
}
const f = (who: string, kind: string, value: string): RawFact => ({ who, kind, value });

test('a name that is only partly the owner’s is asked about once, and yes brings its facts in', async () => {
  const { questions, item, texts, asked } = await reading();
  await item('Clinic letter', [f('S. Reed', 'allergy', 'nuts')]);
  await item('Lab letter', [f('S. Reed', 'blood_group', 'B+')]);
  assert.deepEqual(await texts(), []);
  assert.deepEqual(await asked(), ['Is “S. Reed” in “Clinic letter” you?']);
  const [q] = await questions.open();
  assert.deepEqual(q.options.map((o) => o.label), ['Yes, that is me', 'No']);
  await questions.answer(q.key, 'yes');
  assert.deepEqual(await texts(), ['I am allergic to nuts', 'My blood group is B+']);
  assert.deepEqual(await asked(), []);
  await item('Third letter', [f('S Reed', 'employer', 'Acme')]);
  assert.ok((await texts()).includes('I work at Acme'), 'the name is known from now on');
});

test('no, and a skip, are remembered, and nothing of the question stays readable', async () => {
  for (const how of ['no', 'skip'] as const) {
    const { questions, item, again, texts, asked, db } = await reading();
    const a = await item('Letter', [f('Sam', 'employer', 'Zebra Works')]);
    const [q] = await questions.open();
    await (how === 'no' ? questions.answer(q.key, 'no') : questions.skip(q.key));
    await again(a);
    await item('Other', [f('Sam', 'employer', 'Zebra Works')]);
    assert.deepEqual([await texts(), await asked()], [[], []], how);
    for (const t of ['kn_questions', 'kn_question_items', 'kn_people']) assert.doesNotMatch(JSON.stringify(await db.all(`SELECT * FROM ${t}`)), /zebra|letter|"sam"/i, t);
  }
});

test('two answers to something that never changes are asked about; the wrong one goes and does not come back', async () => {
  for (const pick of ['keep', 'other'] as const) {
    const { questions, item, again, texts, asked } = await reading();
    const a = await item('Card', [f('Sam Reed', 'blood_group', 'B+')]);
    const b = await item('Report', [f('Sam Reed', 'blood_group', 'B-')]);
    assert.deepEqual(await texts(), ['My blood group is B+']);
    assert.deepEqual(await asked(), ['“Card” says: My blood group is B+. “Report” says: My blood group is B-. Which is right?']);
    const [q] = await questions.open();
    assert.deepEqual(q.options.map((o) => [o.id, o.label]), [['keep', 'My blood group is B+'], ['other', 'My blood group is B-']]);
    await questions.answer(q.key, pick);
    const want = [pick === 'keep' ? 'My blood group is B+' : 'My blood group is B-'];
    assert.deepEqual([await texts(), await asked()], [want, []]);
    await again(a);
    await again(b);
    assert.deepEqual([await texts(), await asked()], [want, []], `${pick}, read again`);
  }
});

test('a document that says something else than the owner wrote is asked about, and both can be right', async () => {
  for (const [pick, want] of [
    ['keep', ['My brother works at Beta']],
    ['other', ['I work at Acme']],
    ['both', ['I work at Acme', 'My brother works at Beta']],
  ] as const) {
    const { questions, memories, item, again, texts, asked } = await reading();
    await memories.add('My brother works at Beta');
    const cv = await item('CV', [f('Sam Reed', 'employer', 'Acme')]);
    assert.deepEqual(await asked(), ['You wrote: My brother works at Beta. “CV” says: I work at Acme. Which is right?']);
    const [q] = await questions.open();
    assert.deepEqual(q.options.map((o) => o.id), ['keep', 'other', 'both']);
    await questions.answer(q.key, pick);
    await again(cv);
    assert.deepEqual([await texts(), await asked()], [want, []], pick);
  }
});

test('somebody named in three notes with no known relation is asked about, and the owner can answer in their own words', async () => {
  const { questions, item, texts, asked } = await reading();
  const who = f('Sara', 'relation', '');
  await item('Note 1', [who], 'note');
  await item('Note 2', [who, f('Sam Reed', 'relation', '')], 'note');
  await item('A PDF', [who]);
  assert.deepEqual(await asked(), []);
  await item('Note 3', [who], 'note');
  assert.deepEqual(await asked(), ['Who is Sara to you?']);
  const [q] = await questions.open();
  assert.equal(q.write, true);
  await questions.answer(q.key, { text: ' sister ' });
  assert.deepEqual([await texts(), await asked()], [['My sister is Sara'], []]);
  await item('Note 4', [who], 'note');
  assert.deepEqual(await asked(), []);

  const known = await reading();
  await known.memories.add('Sara is my sister');
  for (const n of ['1', '2', '3']) await known.item(n, [who], 'note');
  assert.deepEqual(await known.asked(), [], 'the owner already said who she is');
});

test('at most five questions wait, and stopping clears them until asking is turned on again', async () => {
  const { questions, item, asked, again } = await reading('Sam Reed');
  const made: Item[] = [];
  const names = ['Sam', 'S Reed', 'Reed', 'Reed S', 'Sam R', 'R Sam', 'S R'];
  for (const n of names) made.push(await item(`Doc ${n}`, [f(n, 'allergy', `thing ${n}`)]));
  assert.equal((await asked()).length, MAX_OPEN);
  await questions.setOn(false);
  assert.deepEqual([await questions.isOn(), await asked()], [false, []]);
  await again(made[0]);
  assert.deepEqual(await asked(), []);
  await questions.setOn(true);
  await again(made[0]);
  assert.deepEqual(await asked(), ['Is “Sam” in “Doc Sam” you?']);
});

test('a question goes when its item is deleted or kept out, or when the memory it is about goes', async () => {
  const { kn, lib, memories, item, asked } = await reading();
  const a = await item('Letter', [f('Sam', 'employer', 'Acme')]);
  await kn.exclude(a.id);
  assert.deepEqual(await asked(), []);
  const b = await item('Letter 2', [f('Sam', 'employer', 'Acme')]);
  assert.equal((await asked()).length, 1);
  await lib.deleteItem(b.id);
  assert.deepEqual(await asked(), []);
  await item('Card', [f('Sam Reed', 'blood_group', 'B+')]);
  await item('Report', [f('Sam Reed', 'blood_group', 'O+')]);
  assert.equal((await asked()).length, 1);
  await memories.remove((await memories.list())[0].id);
  assert.deepEqual(await asked(), []);
});

test('an answer to a question that is gone changes nothing', async () => {
  const { questions, texts } = await reading();
  await questions.answer('nope', 'yes');
  await questions.skip('nope');
  assert.deepEqual(await texts(), []);
});

test('the step for questions keeps what a phone already has', async () => {
  const db = serialPort(nodeRawSql());
  let n = 0;
  const deps = { now: () => 5, newId: () => (++n).toString(36).padStart(16, '0') };
  const lib = await Library.open(db, deps);
  await migrate(db, 'knowledge', KNOWLEDGE_STEPS.slice(0, 13));
  const item = await lib.createItem({ kind: 'pdf', title: 'Old' });
  await db.run("INSERT INTO kn_memories (id, text, health, own, created_at, kind, who, value) VALUES ('m', 'I work at Acme', NULL, 0, 3, 'employer', 'Sam', 'Acme')");
  await db.run("INSERT INTO kn_memory_items (memory_id, item_id) VALUES ('m', ?)", [item.id]);
  const kn = await Knowledge.open(lib, { ai: fakeAi(), content: { segments: async () => [] }, embedTag: 't', ...deps });
  assert.deepEqual((await new Memories(kn).list()).map((m) => [m.text, m.source?.title]), [['I work at Acme', 'Old']]);
  assert.deepEqual([await new Questions(kn).open(), await new Questions(kn).isOn()], [[], true]);
});
