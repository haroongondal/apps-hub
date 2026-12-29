import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Library, migrate, serialPort, type Item } from '@apps-hub/library-core';

import { cleanExtraction, joinExtractions } from '../extraction.ts';
import { holdsSecret, isOwner, sameValue, valueWords } from '../facts.ts';
import { Knowledge } from '../knowledge.ts';
import { Memories, MEMORIES_PER_ITEM, memoriesFor } from '../memory.ts';
import { Questions } from '../questions.ts';
import { extractMessages } from '../prompts.ts';
import { KNOWLEDGE_STEPS } from '../schema.ts';
import { AiError } from '../types.ts';
import { fakeAi, nodeRawSql, setup } from './helpers.ts';

type RawFact = { who: string; kind: string; value: string; segment?: number; health?: unknown };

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
  const questions = new Questions(s.kn);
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
  return { ...s, stored: s.texts, facts, memories, questions, item, again, texts };
}
const me = (kind: string, value: string): RawFact => ({ who: 'Sam Reed', kind, value });

test('facts about the owner become memories that name their item, and nobody else’s do', async () => {
  const { item, memories, texts } = await reading();
  const letter = await item('Clinic letter', 'letter one', [me('blood_group', 'B+'), me('employer', 'Acme Ltd'), { who: 'John Reed', kind: 'employer', value: 'Other Ltd' }, { who: 'writer', kind: 'home', value: 'Multan' }]);
  assert.deepEqual(await texts(), ['I work at Acme Ltd', 'My blood group is B+']);
  const blood = (await memories.list()).find((m) => m.text.includes('blood'));
  assert.deepEqual([blood?.own, blood?.health, blood?.source?.itemId, blood?.source?.title], [false, true, letter.id, 'Clinic letter']);
});

test('a learned fact is about health when its kind is, its words are, or the AI that read it says so', async () => {
  const { item, memories, kn, ai, facts } = await reading();
  facts.set('letter', [me('medicine', 'Xyzal'), me('interest', 'epilepsy research'), { ...me('interest', 'Tuesday group'), health: true } as RawFact, { ...me('home', 'Multan'), health: 'yes' } as RawFact, me('job', 'Baker')]);
  await item('Letter', 'letter', facts.get('letter')!);
  assert.deepEqual(
    (await memories.list()).map((m) => [m.text, m.health]).sort(),
    [['I like Tuesday group', true], ['I like epilepsy research', true], ['I live in Multan', false], ['I take Xyzal', true], ['My job is Baker', false]],
  );
  await kn.ask('which Tuesday group do I like');
  let seen: string[] = [];
  ai.onAnswer = (_q, sources) => ((seen = sources), 'x');
  await kn.ask('which Tuesday group do I like');
  assert.ok(!seen.some((x) => x.includes('in their voice')), 'not a question about health');
  assert.match(extractMessages(['a'])[0].content, /"health" true when/);
});

// The code may add the mark from any sign, at any time; only the owner takes it away.
test('a health mark is raised by whichever reading sees it, and an owner’s "not health" survives them all', async () => {
  const group = (health?: true): RawFact => ({ ...me('interest', 'the Tuesday group'), ...(health ? { health } : {}) });
  assert.deepEqual(
    joinExtractions([group(), group(true), group()].map((f) => cleanExtraction({ facts: [f] }, 1))).facts?.map((f) => f.health),
    [true],
    'two parts of one item',
  );
  const { item, again, memories, facts } = await reading();
  const health = async () => (await memories.list()).map((m) => m.health);
  const a = await item('A', 'text a', [group()]);
  assert.deepEqual(await health(), [false]);
  facts.set('text a', [group(true)]);
  await again(a);
  assert.deepEqual(await health(), [true], 'the same item, read again');
  facts.set('text a', [group()]);
  await again(a);
  assert.deepEqual(await health(), [true], 'never taken away by a reading');

  const [m] = await memories.list();
  await memories.edit(m.id, m.text, false);
  facts.set('text a', [group(true)]);
  await again(a);
  await item('B', 'text b', [group(true)]);
  assert.deepEqual(await health(), [false]);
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

test('what the owner deleted or changed never comes back by itself, however another item words it', async () => {
  // How many questions it leads to: after a delete, and after a change, where the owner's new line still stands to be compared.
  const cases: [first: RawFact, later: RawFact, removed: number, edited: number][] = [
    [me('birth', '12 May 1990'), me('birth', '12/05/1990'), 0, 0],
    [me('birth', '12 May 1990'), me('birth', '13 May 1990'), 0, 1],
    [me('employer', 'Acme Ltd'), me('employer', 'The Acme Group of Companies'), 0, 0],
    [me('home', 'Lahore'), me('home', 'Karachi'), 0, 1],
    [me('medicine', 'insulin'), me('medicine', 'Insulin'), 0, 0],
    [me('medicine', 'insulin'), me('medicine', 'Lantus pen'), 1, 1],
    [me('allergy', 'nuts'), me('allergy', 'peanuts'), 1, 1],
  ];
  for (const how of ['remove', 'edit'] as const) {
    for (const [first, later, removed, edited] of cases) {
      const asked = how === 'remove' ? removed : edited;
      const { item, memories, texts, questions } = await reading();
      await item('First', 'first text', [first]);
      const [m] = await memories.list();
      await (how === 'remove' ? memories.remove(m.id) : memories.edit(m.id, 'something of mine', null));
      await item('Later', 'later text', [later]);
      const kept = how === 'remove' ? [] : ['something of mine'];
      assert.deepEqual([await texts(), (await questions.open()).length], [kept, asked], `${how} ${first.value} / ${later.value}`);
    }
  }
});

test('nor does a line the owner wrote by hand, or one from the old box', async () => {
  const cases: [line: string, later: RawFact, removed: number, edited: number][] = [
    ['I was born on 12 May 1990', me('birth', '12/05/1990'), 0, 0],
    ['I work at Acme since May', me('employer', 'Acme Ltd'), 0, 0],
    ['I live in Lahore', me('home', 'Karachi'), 1, 1], // the line could have been about somebody else
    ['I am allergic to nuts', me('allergy', 'nuts'), 0, 0],
    ['I am allergic to nuts', me('allergy', 'cashews'), 1, 1],
    ['I have epilepsy', me('condition', 'seizure disorder'), 1, 1],
    ['Sara is my sister', { who: 'Sara', kind: 'relation', value: 'sister' }, 0, 0],
    ['Sara is my sister', { who: 'Sara', kind: 'relation', value: 'cousin' }, 1, 1],
    ['I love gardening', me('interest', 'gardening'), 0, 0],
  ];
  for (const how of ['remove', 'edit'] as const) {
    for (const [line, later, removed, edited] of cases) {
      const asked = how === 'remove' ? removed : edited;
      const { item, memories, texts, questions, db } = await reading();
      await db.run("INSERT INTO kn_memories (id, text, own, created_at) VALUES ('about1', ?, 1, 1)", [line]);
      await (how === 'remove' ? memories.remove('about1') : memories.edit('about1', 'something of mine', null));
      await item('CV', 'cv text', [later], later.kind === 'relation' ? 'note' : 'pdf');
      const kept = how === 'remove' ? [] : ['something of mine'];
      assert.deepEqual([await texts(), (await questions.open()).length], [kept, asked], `${how} ${line}`);
    }
  }
});

test('a deleted line about someone else never silently closes the owner’s own job and employer', async () => {
  for (const line of ['My brother works at Beta', 'Sara works at Beta', 'mera bhai Beta mein kaam karta hai']) {
    const { item, memories, texts, questions } = await reading();
    await memories.remove((await memories.add(line)).id);
    await item('CV', 'cv text', [me('employer', 'Acme'), me('job', 'Baker'), me('home', 'Lahore')]);
    for (const q of await questions.open()) await questions.answer(q.key, 'yes');
    assert.deepEqual(await texts(), ['I live in Lahore', 'I work at Acme', 'My job is Baker'], line);
    await item('Letter', 'letter', [me('employer', 'Beta')]);
    assert.ok(!(await texts()).includes('I work at Beta'), 'its own words stay away');
  }
});

test('a deleted relation does not come back under a longer or a shorter name, and nobody else is held up by it', async () => {
  const is = (who: string, value: string): RawFact => ({ who, kind: 'relation', value });
  const cases: [first: RawFact, later: RawFact, memories: string[], asked: number][] = [
    [is('Sara', 'sister'), is('Sara', 'sister'), [], 0],
    [is('Sara', 'sister'), is('Sara Reed', 'sister'), [], 1],
    [is('Sara Reed', 'sister'), is('Sara', 'sister'), [], 1],
    [is('Sara', 'sister'), is('Sara Reed', 'cousin'), [], 1],
    [is('Sara', 'sister'), is('Hina', 'sister'), ['My sister is Hina'], 0],
    [is('Ali Reed', 'brother'), is('Sara Reed', 'sister'), ['My sister is Sara Reed'], 0],
  ];
  for (const how of ['found', 'by hand'] as const) {
    for (const [first, later, want, asked] of cases) {
      const { item, again, memories, texts, questions } = await reading();
      const name = `${how}: ${first.who}, then ${later.who}`;
      if (how === 'found') await item('First', 'first text', [first], 'note');
      else await memories.add(`My ${first.value} is ${first.who}`);
      await memories.remove((await memories.list())[0].id);
      const note = await item('Later', 'later text', [later], 'note');
      // Whether a hand-written line holds more than the name is not known, so a shorter name in it stays away without a question.
      const open = how === 'by hand' && first.who === 'Sara Reed' ? 0 : asked;
      assert.deepEqual([await texts(), (await questions.open()).length], [want, open], name);
      if (!open) continue;
      await questions.answer((await questions.open())[0].key, 'no');
      await again(note);
      assert.deepEqual([await texts(), await questions.open()], [[], []], `${name}, answered no`);
    }
  }
});

test('asked about something they deleted, the owner can let it in or keep it out', async () => {
  for (const pick of ['yes', 'no'] as const) {
    const { item, again, memories, texts, questions } = await reading();
    await item('First', 'first text', [me('medicine', 'insulin')]);
    await memories.remove((await memories.list())[0].id);
    const later = await item('Report', 'later text', [me('medicine', 'Lantus pen')]);
    const [q] = await questions.open();
    assert.equal(q.text, 'You deleted or changed something like this. “Report” says: I take Lantus pen. Should Nexus remember it?');
    await questions.answer(q.key, pick);
    await again(later);
    assert.deepEqual([await texts(), (await questions.open()).length], [pick === 'yes' ? ['I take Lantus pen'] : [], 0], pick);
  }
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
  for (const secret of ['Facebook pass: Zx9!k', 'wifi password: hunter2', 'my PIN 4821', 'پاس ورڈ یہ ہے', 'OTP 482913']) await item('S', secret, [me('employer', 'Acme')], 'note');
  assert.equal(ai.calls.extract, 1);
  assert.ok(!holdsSecret('I was pinned in Multan') && holdsSecret('Passcode is x'));
});

test('no note with a password in it gives facts, however long, and no value that names one is kept', async () => {
  const { item, texts, ai, kn, db } = await reading();
  const filler = 'We talked about the garden and the new fence for the whole afternoon. '.repeat(6);
  const long = await item('Long', `${filler} wifi pass sunflower`, [me('employer', 'Acme')], 'note');
  assert.deepEqual([await texts(), (await kn.ideas(long.id)).length], [[], 1], 'its ideas are found as before');
  const calls = ai.calls.extract;
  await db.run('UPDATE kn_jobs SET facts = NULL');
  assert.deepEqual(await kn.factsLeft(), { items: 0, requests: 0 }, 'nor is it sent for facts alone');
  assert.equal(ai.calls.extract, calls);
  await item('Letter', 'letter', [me('interest', 'gardening'), me('interest', 'my pwd hunter2'), me('home', 'Multan, PIN 4821'), me('job', 'پاس ورڈ گلاب')]);
  assert.deepEqual(await texts(), ['I like gardening']);
  for (const s of ['wifi pass: x', 'Wi-Fi password x', 'pwd=x', 'my pin is x', 'اے ٹی ایم کا پن', 'پاس ورڈ', 'پاسورڈ', 'pass word x', 'passcode', 'login code x', 'Facebook pass: Zx9!k', 'pass = Zx9!k', 'Netflix pass is sunflower', 'FB pass - Zx9!k', 'pass:Zx9!k', 'pw: Zx9!k', 'PW=x1', 'login: sam / Zx9!k', 'Login – Zx9!k', 'gmail login is Zx9!k']) assert.ok(holdsSecret(s), s);
  for (const s of ['I was pinned in Multan', 'boarding pass', 'a passport', 'spinning', 'پنجاب', 'He passed the exam', 'a mountain pass is', 'pass the salt', 'the pass isolated the village', 'compass: north', 'I login every day']) assert.ok(!holdsSecret(s), s);
});

test('a date of birth has to be a date, in whatever form', () => {
  const kept = (value: string) => (cleanExtraction({ facts: [{ who: 'Sam Reed', kind: 'birth', value, segment: 0 }] }, 1).facts ?? []).length === 1;
  for (const v of ['12 May 1990', 'May 12, 1990', '12/05/1990', '1990-05-12', '12.5.1990', '12th of May 1990', '۱۲ مئی ۱۹۹۰', '12 مئی 1990']) assert.ok(kept(v), v);
  for (const v of ['1990', 'May', '31/02/1990', '45/45/1990', '12/05/2990', 'Lahore', '4821 9930', '12 May']) assert.ok(!kept(v), v);
  for (const v of ['12/05/1990', '1990-05-12', 'May 12, 1990', '۱۲ مئی ۱۹۹۰']) assert.ok(sameValue(valueWords('birth', '12 May 1990'), valueWords('birth', v)), v);
  assert.ok(!sameValue(valueWords('birth', '12 May 1990'), valueWords('birth', '13 May 1990')));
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

// who the document names, the name the owner gave, the answer
const NAMES: [who: string, name: string, answer: 'yes' | 'maybe' | 'no'][] = [
  ['Sam Reed', 'Sam Reed', 'yes'],
  ['sam  REED', 'Sam Reed', 'yes'],
  ['Mr. Sam Reed', 'Sam Reed', 'yes'],
  ['Reed, Sam', 'Sam Reed', 'yes'],
  ['Sam K. Reed', 'Sam Reed', 'yes'],
  ['Sam Reed K.', 'Sam Reed', 'yes'],
  ['K. Sam Reed', 'Sam Reed', 'maybe'],
  ['Sam', 'Sam', 'yes'],
  ['Sam', 'Sam Reed', 'maybe'],
  ['Sam Reed', 'Sam', 'maybe'],
  ['S. Reed', 'Sam Reed', 'maybe'],
  ['Reed S', 'Sam Reed', 'maybe'],
  ['Haroon Khan', 'Haroon Ahmed Khan', 'maybe'], // may be a brother
  ['Haroon Ahmed Khan', 'Haroon Khan', 'maybe'],
  ['Bilal Haroon Khan', 'Haroon Khan', 'maybe'],
  ['Haroon Khan Traders', 'Haroon Khan', 'maybe'],
  ['Khan Haroon Khan', 'Haroon Khan', 'maybe'],
  ['John Reed', 'Sam Reed', 'no'],
  ['Samuel Jones', 'Sam Reed', 'no'],
  ['Reeds Ltd', 'Sam Reed', 'no'],
  ['', 'Sam Reed', 'no'],
  ['Sam', '', 'no'],
  // What stands after a word for whose child or wife somebody is, is never the owner; what stands before it is compared.
  ['Haroon Khan S/O Tariq Khan', 'Haroon Khan', 'yes'],
  ['Haroon Khan', 'Haroon Khan S/O Tariq Khan', 'yes'],
  ['Haroon Khan S/O Tariq Khan', 'Haroon Khan S/O Tariq Khan', 'yes'],
  ['Haroon Khan S/O Bilal Khan', 'Haroon Khan S/O Tariq Khan', 'maybe'],
  ['Tariq Khan S/O Haroon Khan', 'Haroon Khan S/O Tariq Khan', 'no'],
  ['Tariq Khan', 'Haroon Khan S/O Tariq Khan', 'no'],
  ['Tariq Khan', 'Haroon Khan SO Tariq Khan', 'no'],
  ['Khan', 'Haroon Khan S/O Tariq Khan', 'maybe'],
  ['ہارون خان ولد طارق خان', 'ہارون خان', 'yes'],
  ['طارق خان', 'ہارون خان ولد طارق خان', 'no'],
  ['S. O. Reed', 'S. O. Reed', 'yes'], // initials that only look like it
  ['Sam O. Reed', 'Sam Reed', 'yes'],
  // A wife is often written with her husband's name, so such a title is asked about, unless the owner's own name has one.
  ...['Mrs.', 'Miss', 'Ms', 'Madam', 'Mst.', 'مسز', 'محترمہ', 'بیگم'].flatMap(
    (title): (typeof NAMES)[number][] => [
      [`${title} Haroon Khan`, 'Haroon Khan', 'maybe'],
      [`${title} Haroon Khan`, `${title} Haroon Khan`, 'yes'],
      [`${title} Tariq Aziz`, 'Haroon Khan', 'no'],
    ],
  ),
  ['Mrs H. Khan', 'Haroon Khan', 'maybe'],
  ['Dr. Mrs. Haroon Khan', 'Haroon Khan', 'maybe'],
  ['Sara Khan', 'Mrs. Sara Khan', 'yes'],
  ['Ms. Sara Khan', 'Mrs. Sara Khan', 'yes'],
  ...['S/O', 'D/O', 'W/O', 'B/O', 'H/O', 'C/O', 'F/O', 'M/O', 's / o', 'S.O.', 'S-O', 'S O', 'S\\O', 'son of', 'daughter of', 'wife of', 'husband of', 'father of', 'bin', 'bint', 'ibn', 'walad', 'zauja', 'دختر', 'زوجہ', 'بن', 'ولد', 'بنت'].flatMap(
    (kin): (typeof NAMES)[number][] => [
      [`Bilal ${kin} Haroon Khan`, 'Haroon Khan', 'no'],
      [`${kin} Haroon Khan`, 'Haroon Khan', 'no'],
      ['Haroon Khan', `Bilal ${kin} Haroon Khan`, 'no'],
      [`Haroon Khan ${kin} Bilal`, 'Haroon Khan', 'yes'],
    ],
  ),
];
test('a name is the owner’s only when nothing about it is unsure', () => {
  const wrong = NAMES.map(([who, name, answer]) => [who, name, isOwner(who, [name]), answer]).filter(([, , got, want]) => got !== want);
  assert.deepEqual(wrong, []);
  assert.equal(isOwner('S. Reed', ['Sam Reed', 'S. Reed']), 'yes', 'any of the owner’s names will do');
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

test('looking for facts can be stopped, and what waits is known after a restart', async () => {
  const { kn, ai, db, item, drain, lib, content, clock, facts, texts } = await reading();
  for (const n of ['a', 'b', 'c']) await item(`Old ${n}`, `old text ${n}`, []);
  await db.run('UPDATE kn_jobs SET facts = NULL');
  for (const n of ['a', 'b', 'c']) facts.set(`old text ${n}`, [me('allergy', `thing ${n}`)]);
  await kn.readForFacts();
  await kn.runNext();
  const later = await Knowledge.open(lib, { ai, content, embedTag: 'test-model', minIdeaChars: 240, now: () => clock.now, newId: () => 'z'.repeat(16) });
  assert.equal(await later.factsWaiting(), 2);
  const calls = ai.calls.extract;
  await later.stopFacts();
  await drain();
  assert.equal(ai.calls.extract, calls, 'nothing more is sent');
  assert.deepEqual([await later.factsWaiting(), (await later.factsLeft()).items, (await texts()).length], [0, 2, 1], 'what was found stays, the rest can be read another day');
  for (const j of await db.all('SELECT stage, status FROM kn_jobs')) assert.deepEqual([j.stage, j.status], ['done', 'done']);
});

test('stopping while one is being read drops that answer too', async () => {
  const { kn, ai, db, item, texts, facts } = await reading();
  await item('Old', 'old text', []);
  await db.run('UPDATE kn_jobs SET facts = NULL');
  facts.set('old text', [me('allergy', 'nuts')]);
  await kn.readForFacts();
  const extract = ai.extract.bind(ai);
  ai.extract = async (...args) => {
    await kn.stopFacts();
    return extract(...args);
  };
  await kn.runNext();
  assert.deepEqual([await texts(), await kn.factsWaiting(), (await kn.factsLeft()).items], [[], 0, 1]);
});

test('Stop also ends one that has its search or its text to do first: that is finished, and no facts are looked for', async () => {
  const said = 'we agreed the budget for the launch and the plan for spring is ready to go out next week with the whole team';
  const minutes = (summary: string) => async () => JSON.stringify({ summary, decisions: [], actions: [] });
  for (const [how, stage] of [['minutes made again', 'embed'], ['a note read again', 'text'], ['a note read again', 'embed']] as const) {
    const { kn, ai, db, add, drain, facts, texts, stored } = await reading();
    const audio = how === 'minutes made again';
    const one = audio ? await add('Call', [{ text: said, locator: { startSec: 0, endSec: 9 } }], 'audio') : await add('Note', said.repeat(3));
    await drain();
    await db.run('UPDATE kn_jobs SET facts = NULL');
    facts.set(said, [me('employer', 'Acme')]);
    if (audio) {
      await kn.readForFacts();
      await kn.makeMinutes(one.id, minutes('budget again'), { retryDelayMs: 0 });
    } else {
      stored.set(one.id, [{ text: `${said.repeat(3)} and a new line`, locator: null }]);
      await kn.readAgain([one.id]);
      if (stage === 'embed') await kn.runNext();
    }
    assert.equal((await db.first('SELECT stage FROM kn_jobs'))?.stage, stage, how);
    const calls = ai.calls.extract;
    await kn.stopFacts();
    assert.equal(await kn.factsWaiting(), 0);
    await drain();
    assert.equal(ai.calls.extract, calls, `${how}, ${stage}`);
    assert.deepEqual([(await kn.job(one.id))?.status, (await kn.job(one.id))?.stage, await texts(), (await kn.factsLeft()).items], ['done', 'done', [], 1], `${how}, ${stage}`);
    const chunks = (await db.all('SELECT text FROM kn_chunks')).map((r) => r.text as string).join(' ');
    assert.ok(chunks.includes(audio ? 'budget again' : 'a new line'), 'Ask still finds the new words');
  }
});

test('a reading that misses a part takes no memories away, nor the answers that used them', async () => {
  const { kn, ai, item, again, texts, facts, memories } = await reading();
  const words = (n: string) => Array.from({ length: 1500 }, (_, i) => `${n}${i}`).join(' ');
  const [one, two] = [`first ${words('x')}`.slice(0, 9000).trim(), `second ${words('y')}`.slice(0, 9000).trim()];
  facts.set('first x0', [me('allergy', 'nuts')]);
  facts.set('second y0', [me('allergy', 'milk')]);
  const long = await item('Long', `${one} ${two}`, [], 'audio');
  assert.deepEqual(await texts(), ['I am allergic to milk', 'I am allergic to nuts']);
  const ids = (await memories.list()).map((m) => m.id).sort();
  const extract = ai.extract.bind(ai);
  ai.extract = (segments, ...rest) => (segments.join(' ').includes('second y0') ? Promise.reject(new AiError('timeout', 'slow')) : extract(segments, ...rest));
  await again(long);
  assert.deepEqual((await memories.list()).map((m) => m.id).sort(), ids);
  facts.set('second y0', []);
  ai.extract = extract;
  await again(long);
  assert.deepEqual(await texts(), ['I am allergic to nuts'], 'a whole reading does');
  assert.ok(await kn.job(long.id));
});

test('minutes made again do not keep a recording from being read for facts', async () => {
  const { kn, db, ai, add, drain, facts, texts } = await reading();
  const text = 'we agreed the budget for the launch and the plan for spring is ready to go out next week with the whole team';
  const call = await add('Call', [{ text, locator: { startSec: 0, endSec: 9 } }], 'audio');
  await drain();
  await kn.makeMinutes(call.id, async () => JSON.stringify({ summary: 'budget', decisions: [], actions: [] }), { retryDelayMs: 0 });
  await drain();
  await db.run('UPDATE kn_jobs SET facts = NULL');
  facts.set(text, [me('employer', 'Acme')]);
  await kn.readForFacts();
  await kn.makeMinutes(call.id, async () => JSON.stringify({ summary: 'budget again', decisions: [], actions: [] }), { retryDelayMs: 0 });
  const calls = ai.calls.extract;
  await drain();
  assert.equal(ai.calls.extract, calls + 1);
  assert.deepEqual([await texts(), (await kn.factsLeft()).items], [['I work at Acme'], 0]);
});

test('minutes whose search text fails for good, made while the recording waited for facts, show it and can be tried again', async () => {
  const { kn, db, ai, add, drain, facts, texts } = await reading();
  const text = 'we agreed the budget for the launch and the plan for spring is ready to go out next week with the whole team';
  const call = await add('Call', [{ text, locator: { startSec: 0, endSec: 9 } }], 'audio');
  await drain();
  await db.run('UPDATE kn_jobs SET facts = NULL');
  facts.set(text, [me('employer', 'Acme')]);
  await kn.readForFacts();
  await kn.makeMinutes(call.id, async () => JSON.stringify({ summary: 'budget', decisions: [], actions: [] }), { retryDelayMs: 0 });
  const embed = ai.embed.bind(ai);
  ai.embed = () => Promise.reject(new AiError('bad_reply', 'no vectors'));
  await drain();
  const job = await kn.job(call.id);
  assert.deepEqual([job?.stage, job?.status, job?.error, await kn.factsWaiting()], ['embed', 'failed', 'no vectors', 0]);
  ai.embed = embed;
  const calls = ai.calls.extract;
  await kn.retry(call.id);
  await drain();
  assert.deepEqual([(await kn.job(call.id))?.status, ai.calls.extract, (await kn.factsLeft()).items], ['done', calls, 1], 'searchable again, and counted as not read for facts');
  await kn.readForFacts();
  await drain();
  assert.deepEqual([await texts(), (await kn.factsLeft()).items], [['I work at Acme'], 0]);
});

test('counting what is left asks the database once, however many items there are', async () => {
  let reads = 0;
  const s = await setup({ wrap: (port) => ({ ...port, all: (...a) => (reads++, port.all(...a)), first: (...a) => (reads++, port.first(...a)) }) as typeof port });
  for (let i = 0; i < 40; i++) await s.add(`Doc ${i}`, `text ${i}`, 'pdf');
  await s.drain();
  await s.db.run('UPDATE kn_jobs SET facts = NULL');
  reads = 0;
  assert.equal((await s.kn.factsLeft()).items, 40);
  assert.ok(reads <= 3, `${reads} reads`);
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

test('a child’s school form says nothing about the owner', async () => {
  const { item, texts, db } = await reading('Haroon Khan');
  await item('School form', 'form text', [{ who: 'Bilal S/O Haroon Khan', kind: 'school', value: 'City School' }, { who: 'Bilal S.O. Haroon Khan', kind: 'birth', value: '3 May 2015' }]);
  assert.deepEqual([await texts(), (await db.all('SELECT * FROM kn_questions')).length], [[], 0]);
});

test('a letter to the owner’s wife under his name gives nothing until he says it is him', async () => {
  const { item, texts, questions } = await reading('Haroon Khan');
  const wife = (kind: string, value: string): RawFact => ({ who: 'Mrs. Haroon Khan', kind, value });
  await item('Clinic letter', 'letter', [wife('condition', 'pregnant, 12 weeks'), wife('birth', '3 May 1992')]);
  assert.deepEqual([await texts(), (await questions.open()).map((q) => q.text)], [[], ['Is “Mrs. Haroon Khan” in “Clinic letter” you?']]);
  await questions.answer((await questions.open())[0].key, 'no');
  await item('Second letter', 'letter two', [wife('condition', 'pregnant, 16 weeks')]);
  assert.deepEqual([await texts(), await questions.open()], [[], []]);
});

test('the owner’s own lines come first, and one item never fills the room for memories', async () => {
  const { item, memories, kn, ai } = await reading();
  await item('Long leaflet', 'leaflet', Array.from({ length: 20 }, (_, i) => me('interest', `garden number ${String.fromCharCode(97 + i)}`)));
  await item('Other', 'other', [me('interest', 'the garden show')]);
  await memories.add('My garden has roses');
  let seen: string[] = [];
  ai.onAnswer = (_q, sources) => ((seen = sources), 'x');
  await kn.ask('what about the garden');
  const noted = seen.filter((x) => x.includes('in their voice'));
  assert.equal(noted.filter((x) => x.startsWith('Long leaflet')).length, MEMORIES_PER_ITEM);
  assert.equal(noted.filter((x) => x.startsWith('Other')).length, 1);
  assert.equal(ai.lastAnswerOpts?.about?.notes, 'My garden has roses.');
  assert.ok((await memoriesFor(kn.lib.db, 'what about the garden number a', false))[0].own, 'before a better match from an item');
});

test('a question that names where or when to look gets no memory found somewhere else', async () => {
  const { item, kn, ai, db, add, drain } = await reading();
  await item('CV', 'cv text', [me('employer', 'Acme')]);
  const message = await add('Message', 'work at the office', 'note');
  await db.run("INSERT INTO item_sources (item_id, app, source_id, source_at) VALUES (?, 'inflow', 1, 1)", [message.id]);
  await drain();
  let seen: string[] = [];
  ai.onAnswer = (_q, sources) => ((seen = sources), 'x');
  const noted = async (q: string) => {
    seen = [];
    await kn.ask(q);
    return seen.some((x) => x.includes('I work at Acme'));
  };
  assert.deepEqual([await noted('where do I work'), await noted('where do I work from my notes')], [true, true]);
  assert.deepEqual([await noted('where do I work from my messages'), await noted('where did I work last week')], [false, false]);
});
