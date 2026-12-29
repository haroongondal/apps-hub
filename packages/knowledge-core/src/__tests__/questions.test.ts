import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Library, migrate, serialPort, type Item } from '@apps-hub/library-core';

import { Knowledge } from '../knowledge.ts';
import { Memories, placeFact } from '../memory.ts';
import { askWrote, MAX_OPEN, Questions } from '../questions.ts';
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
  return { ...s, stored: s.texts, facts, memories, questions, item, again, texts, asked };
}
const f = (who: string, kind: string, value: string): RawFact => ({ who, kind, value });

test('a name that is only partly the owner’s is asked about once, and yes brings its facts in', async () => {
  const { questions, item, texts, asked, drain } = await reading();
  await item('Clinic letter', [f('S. Reed', 'allergy', 'nuts')]);
  await item('Lab letter', [f('S. Reed', 'blood_group', 'B+')]);
  assert.deepEqual(await texts(), []);
  assert.deepEqual(await asked(), ['Is “S. Reed” in “Clinic letter” you?']);
  const [q] = await questions.open();
  assert.deepEqual(q.options.map((o) => o.label), ['Yes, that is me', 'No']);
  await questions.answer(q.key, 'yes');
  await drain();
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

test('a note shared from another app gives no facts at all, and is not sent for them', async () => {
  const { kn, ai, add, drain, facts, texts, asked } = await reading();
  for (const [title, long] of [['Short', false], ['Long', true]] as const) {
    const text = (long ? 'We met at the office and talked about the plan for the week. '.repeat(6) : 'I live in Multan').trim();
    facts.set(text, [f('writer', 'home', 'Multan'), f('Sam Reed', 'employer', 'Acme'), f('Sara', 'relation', 'sister'), f('Sam', 'job', 'Baker')]);
    const note = await add(title, text);
    await kn.setNoteAuthor(note.id, 'shared');
    await drain();
    assert.deepEqual([await texts(), await asked()], [[], []], title);
  }
  assert.equal(ai.calls.extract, 1, 'the long one for its ideas, the short one not at all');
});

test('a note nobody marked gives nothing by itself: it is asked about, and the answer holds for that note', async () => {
  for (const pick of ['yes', 'no'] as const) {
    const { add, drain, facts, texts, asked, questions, again, db } = await reading();
    facts.set('old note', [f('writer', 'home', 'Multan'), f('Sam Reed', 'employer', 'Acme'), f('Sara', 'relation', 'sister'), f('S. Reed', 'allergy', 'nuts')]);
    const note = await add('Old note', 'old note');
    await db.run('DELETE FROM kn_note_authors'); // from before the author was kept, or saving it failed and the app was killed
    await drain();
    assert.deepEqual([await texts(), await asked()], [[], ['Did you write “Old note” yourself? Then “I” in it is you.']]);
    assert.doesNotMatch(JSON.stringify(await db.all('SELECT * FROM kn_questions')), /multan|acme|sara/i, 'the question holds no facts');
    const [q] = await questions.open();
    await questions.answer(q.key, pick);
    await drain();
    const want = pick === 'yes' ? [['I live in Multan', 'I work at Acme', 'My sister is Sara'], ['Is “S. Reed” in “Old note” you?']] : [[], []];
    assert.deepEqual([await texts(), await asked()], want, pick);
    await again(note);
    assert.deepEqual([await texts(), await asked()], want, `${pick}, read again`);
  }
});

test('who wrote a note is saved in the same write as the note, or neither is', async () => {
  const { lib, kn, db } = await reading();
  const note = await lib.createItem({ kind: 'note', title: 'Shared' }, (tx, id) => kn.setNoteAuthor(id, 'shared', tx));
  assert.deepEqual((await db.all('SELECT * FROM kn_note_authors')).map((r) => [r.item_id, r.author]), [[note.id, 'shared']]);
  await assert.rejects(lib.createItem({ kind: 'note', title: 'Lost' }, () => Promise.reject(new Error('disk full'))), /disk full/);
  assert.deepEqual((await lib.list({ everywhere: true })).map((i) => i.title), ['Shared']);
});

test('no path puts a fact from a note that is not the owner’s among the memories', async () => {
  const { lib, kn, db, texts, add } = await reading();
  const note = await add('N', 'n');
  const w = { itemId: note.id, fact: { who: 'Sam Reed', kind: 'employer', value: 'Acme', segment: 0 }, locator: null };
  for (const author of ['shared', null] as const) {
    if (author) await kn.setNoteAuthor(note.id, author);
    else await db.run('DELETE FROM kn_note_authors');
    for (const decided of [false, true]) await lib.db.transaction((tx) => placeFact(tx, w, kn.deps, decided));
    assert.deepEqual(await texts(), [], `${author}`);
  }
  await kn.setNoteAuthor(note.id, 'me');
  await kn.exclude(note.id);
  await lib.db.transaction((tx) => placeFact(tx, w, kn.deps, true));
  assert.deepEqual(await texts(), [], 'nor one kept out');
});

test('"No, I did not write it" also closes every other question about that note', async () => {
  const { lib, memories, questions, item, texts, asked } = await reading();
  await memories.add('I work at Beta');
  const note = await item('Note', [f('writer', 'employer', 'Acme')], 'note');
  const [older] = await questions.open();
  assert.match(older.text, /Which is right/);
  await lib.db.transaction((tx) => askWrote(tx, 1, note.id));
  const wrote = (await questions.open()).find((q) => q.text.startsWith('Did you write'))!;
  await questions.answer(wrote.key, 'no');
  assert.deepEqual(await asked(), []);
  await questions.answer(older.key, 'other');
  assert.deepEqual(await texts(), ['I work at Beta']);
});

test('an answer never brings back what the note no longer says', async () => {
  const { lib, kn, db, add, drain, facts, texts, questions, asked, memories, stored } = await reading();
  facts.set('old note', [f('writer', 'home', 'Multan'), f('writer', 'allergy', 'nuts')]);
  facts.set('new note', [f('writer', 'allergy', 'nuts')]);
  const note = await add('Note', 'old note');
  await db.run('DELETE FROM kn_note_authors');
  await drain();
  // The sentence is deleted; the note has not been read again yet when the owner answers.
  const change = async (text: string) => {
    stored.set(note.id, [{ text, locator: null }]);
    await lib.setBody(note.id, text);
  };
  await change('new note');
  await questions.answer((await questions.open())[0].key, 'yes');
  await drain();
  assert.deepEqual(await texts(), ['I am allergic to nuts']);

  // The same for a fact that waits against one of the owner's lines.
  await memories.add('I work at Beta');
  facts.set('job note', [f('writer', 'employer', 'Acme')]);
  await change('job note');
  await kn.enqueue(note.id);
  await drain();
  assert.equal((await asked()).length, 1);
  await change('new note');
  await questions.answer((await questions.open())[0].key, 'other');
  await drain();
  assert.deepEqual(await texts(), ['I am allergic to nuts', 'I work at Beta']);
});

test('reading an item again first closes its open questions, also when nothing is unsure any more', async () => {
  const { item, again, asked, facts, memories, db } = await reading();
  await memories.add('I work at Beta');
  const note = await item('Note', [f('writer', 'employer', 'Acme'), f('Sam', 'allergy', 'nuts')], 'note');
  const other = await item('Letter', [f('Sam', 'allergy', 'milk')]);
  assert.equal((await asked()).length, 2);
  facts.set('text of Note', []);
  await again(note);
  assert.deepEqual(await asked(), ['Is “Sam” in “Letter” you?'], 'the other item still asks about the name');
  facts.set('text of Letter', []);
  await again(other);
  assert.deepEqual(await asked(), []);
  await db.run('DELETE FROM kn_note_authors');
  facts.set('text of Note', [f('writer', 'home', 'Multan')]);
  await again(note);
  assert.equal((await asked()).length, 1);
  facts.set('text of Note', []);
  await again(note);
  assert.deepEqual(await asked(), []);
});

test('an item whose question finds no room on the page is read once, and asked about when its turn comes', async () => {
  const { kn, ai, item, asked, questions } = await reading();
  for (const n of ['Sam', 'S Reed', 'Reed', 'Reed S', 'R Sam', 'Sam R']) await item(`Doc ${n}`, [f(n, 'allergy', `thing ${n}`)]);
  assert.equal((await asked()).length, MAX_OPEN);
  assert.deepEqual([(await kn.factsLeft()).items, ai.calls.extract], [0, 6]);
  await questions.skip((await questions.open())[0].key);
  assert.equal((await asked()).at(-1), 'Is “Sam R” in “Doc Sam R” you?');
});

/** Notes from before the author was kept, already indexed and never read for facts. */
async function oldNotes(n: number) {
  const s = await reading();
  const notes: Item[] = [];
  for (let i = 0; i < n; i++) {
    s.facts.set(`old text ${i}`, [f('writer', 'interest', `thing${i}`)]);
    notes.push(await s.add(`Old ${i}`, `old text ${i}`));
  }
  await s.db.run('DELETE FROM kn_note_authors');
  await s.db.run("UPDATE kn_jobs SET stage = 'done', status = 'done', facts = NULL");
  for (const [i, note] of notes.entries()) await s.db.run('INSERT INTO kn_segments (item_id, seq, text) VALUES (?, 0, ?)', [note.id, `old text ${i}`]);
  return { ...s, notes };
}

test('thirty old notes take one look for facts and one request each, however long their questions wait', async () => {
  const { kn, ai, db, drain, questions, texts } = await oldNotes(30);
  assert.deepEqual(await kn.factsLeft(), { items: 30, requests: 30 });
  await kn.readForFacts();
  await drain();
  assert.deepEqual([ai.calls.extract, await kn.factsLeft(), (await questions.open()).length], [30, { items: 0, requests: 0 }, MAX_OPEN]);
  for (let [q] = await questions.open(); q; [q] = await questions.open()) {
    await questions.answer(q.key, 'yes');
    await drain();
  }
  assert.deepEqual([ai.calls.extract, (await texts()).length], [30, 30]);
  assert.deepEqual(await db.all('SELECT * FROM kn_parts'), [], 'what was read is kept only for the question');
});

test('a note changed while its question waits is sent again, and nothing comes from its old words', async () => {
  const { kn, ai, lib, drain, questions, texts, facts, stored, notes } = await oldNotes(2);
  await kn.readForFacts();
  await drain();
  facts.set('new text', [f('writer', 'interest', 'chess')]);
  stored.set(notes[0].id, [{ text: 'new text', locator: null }]);
  await lib.setBody(notes[0].id, 'new text');
  for (const q of await questions.open()) await questions.answer(q.key, 'yes');
  await drain();
  assert.deepEqual([await texts(), ai.calls.extract], [['I like chess', 'I like thing1'], 3]);
});

test('what was read of an item goes when its question is answered no, skipped, or cleared', async () => {
  for (const how of ['no', 'skip', 'off'] as const) {
    const { kn, db, drain, questions } = await oldNotes(1);
    await kn.readForFacts();
    await drain();
    assert.equal((await db.all('SELECT * FROM kn_parts')).length, 1);
    const [q] = await questions.open();
    await (how === 'no' ? questions.answer(q.key, 'no') : how === 'skip' ? questions.skip(q.key) : questions.setOn(false));
    assert.deepEqual(await db.all('SELECT * FROM kn_parts'), [], how);
  }
});

test('with questions off, a note nobody knows the writer of is not sent for its facts, and is counted apart', async () => {
  const { kn, ai, db, drain, questions, texts, notes, add } = await oldNotes(3);
  await kn.setNoteAuthor(notes[0].id, 'me');
  await questions.setOn(false);
  assert.deepEqual(await kn.factsLeft(), { items: 1, requests: 1, held: 2 });
  assert.equal(await kn.readForFacts(), 1);
  await drain();
  await add('Imported', 'old text 1');
  await db.run('DELETE FROM kn_note_authors WHERE item_id <> ?', [notes[0].id]);
  await drain();
  assert.deepEqual([ai.calls.extract, await texts(), await kn.factsLeft()], [1, ['I like thing0'], { items: 0, requests: 0, held: 3 }]);
  await questions.setOn(true);
  assert.deepEqual(await kn.factsLeft(), { items: 3, requests: 3 });
  await kn.readForFacts();
  await drain();
  assert.deepEqual([ai.calls.extract, (await questions.open()).length, await kn.factsLeft()], [4, 3, { items: 0, requests: 0 }]);
});

test('questions switched off while notes wait for one, or to be read, leave them counted as not read', async () => {
  for (const when of ['asked', 'queued'] as const) {
    const { kn, ai, drain, questions } = await oldNotes(2);
    await kn.readForFacts();
    if (when === 'asked') await drain();
    await questions.setOn(false);
    await drain();
    assert.deepEqual([ai.calls.extract, await kn.factsLeft()], [when === 'asked' ? 2 : 0, { items: 0, requests: 0, held: 2 }], when);
  }
});

test('a note whose question was skipped is not sent for facts again when it changes', async () => {
  const { kn, ai, drain, questions, again, notes } = await oldNotes(1);
  await kn.readForFacts();
  await drain();
  await questions.skip((await questions.open())[0].key);
  await again(notes[0]);
  assert.deepEqual([ai.calls.extract, await kn.factsLeft()], [1, { items: 0, requests: 0 }]);
});

test('an answer and the order to read its items again are saved together, or neither is', async () => {
  const { kn, questions, item, texts, drain } = await reading();
  await item('Letter', [f('S. Reed', 'allergy', 'nuts')]);
  const [q] = await questions.open();
  const readAgain = kn.readAgain.bind(kn);
  kn.readAgain = () => Promise.reject(new Error('killed'));
  await assert.rejects(questions.answer(q.key, 'yes'), /killed/);
  assert.deepEqual((await questions.open()).map((x) => x.key), [q.key], 'still there to be answered');
  kn.readAgain = readAgain;
  await questions.answer(q.key, 'yes');
  await drain();
  assert.deepEqual(await texts(), ['I am allergic to nuts']);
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
