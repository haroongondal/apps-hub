import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Library, migrate, serialPort } from '@apps-hub/library-core';

import { Chat, foldGone, type ChatTurn } from '../chat.ts';
import { Knowledge, type AskReply } from '../knowledge.ts';
import { Memories } from '../memory.ts';
import { KNOWLEDGE_STEPS } from '../schema.ts';
import { nodeRawSql, setup } from './helpers.ts';

async function talk() {
  const s = await setup();
  const seen: { question: string; earlier: readonly ChatTurn[] }[] = [];
  let changes = 0;
  const open = () =>
    new Chat(s.kn, {
      ask: async (question, earlier, withHealth) => {
        seen.push({ question, earlier });
        return { reply: await s.kn.ask(question, { earlier, withHealth }), note: question.includes('me') ? 'Tell Nexus your name.' : null };
      },
      explain: (err) => `Failed: ${(err as Error).message}`,
      changed: () => void changes++,
    });
  return { ...s, seen, open, chat: open(), changes: () => changes };
}

test('the chat stays on the phone: another start shows the same turns, without copies of the passages', async () => {
  const { chat, open, add, drain, ai, db } = await talk();
  const bill = await add('Gas bill', [{ text: 'secret passage gas bill https://gas.example', locator: { page: 2 } }], 'pdf');
  await drain();
  ai.onAnswer = () => 'Due on the 3rd [1], pay at https://gas.example';
  await chat.ask('  when is the gas bill due ');
  ai.onAnswer = () => 'It is 40.';
  await chat.ask('how much is it for me');
  const turns = await open().turns();
  assert.deepEqual(turns.map((t) => [t.question, t.answer?.text, t.note, t.error, t.waiting]), [
    ['when is the gas bill due', 'Due on the 3rd [1], pay at https://gas.example', null, null, false],
    ['how much is it for me', 'It is 40.', 'Tell Nexus your name.', null, false],
  ]);
  assert.deepEqual(turns[0].answer?.citations, [{ n: 1, itemId: bill.id, title: 'Gas bill', kind: 'pdf', locator: { page: 2 }, text: '', origin: null }]);
  assert.deepEqual(turns[0].answer?.links, ['https://gas.example']);
  assert.doesNotMatch(JSON.stringify(await db.all('SELECT * FROM kn_turns')), /secret passage/);
});

test('a question gets the turns before it, and only those', async () => {
  const { chat, seen, add, drain, ai } = await talk();
  await add('Note', 'rent flat');
  await drain();
  await chat.ask('rent one');
  ai.fail = new Error('no signal');
  await chat.ask('rent two');
  ai.fail = null;
  await chat.ask('rent three');
  const failed = (await chat.turns())[1];
  assert.deepEqual([failed.answer, failed.error], [null, 'Failed: no signal']);
  await chat.retry(failed.id);
  assert.deepEqual(seen.map((s) => [s.question, s.earlier.map((t) => t.question)]), [
    ['rent one', []],
    ['rent two', ['rent one']],
    ['rent three', ['rent one', 'rent two']],
    ['rent two', ['rent one']],
  ]);
  const turns = await chat.turns();
  assert.deepEqual(turns.map((t) => t.question), ['rent one', 'rent two', 'rent three'], 'tried again in its own place');
  assert.ok(turns.every((t) => t.answer && !t.error));
});

// Each answer is written with the ones before it in its request, so it may repeat what they say.
test('an answer and every later one that was sent it go with an item it used, however that item goes', async () => {
  for (const how of ['deleted', 'kept out', 'source switched off', 'memory deleted', 'memory changed', 'found memory'] as const) {
    const { chat, open, seen, add, drain, ai, lib, kn, db } = await talk();
    const memories = new Memories(kn);
    await add('Before', 'before stays');
    const a = await add('Alpha', 'alpha rent');
    if (how === 'source switched off') await db.run("INSERT INTO item_sources (item_id, app, source_id, source_at) VALUES (?, 'inflow', 1, 1)", [a.id]);
    if (how.startsWith('memory')) await memories.add('alpha is my landlord');
    if (how === 'found memory') {
      await db.run("INSERT INTO kn_memories (id, text, own, created_at, kind, who, value) VALUES ('m1', 'I work at Alpha', 0, 1, 'employer', 'x', 'Alpha')");
      await db.run("INSERT INTO kn_memory_items (memory_id, item_id) VALUES ('m1', ?)", [a.id]);
    }
    for (const n of ['beta', 'gamma', 'delta']) await add(n, `${n} text`);
    await drain();
    ai.onAnswer = (q, sources) => `Secret after ${q} [${sources.findIndex((x) => x.toLowerCase().includes(q)) + 1}]`;
    for (const q of ['before', 'alpha', 'beta', 'gamma', 'delta']) await chat.ask(q);
    const four = (await chat.turns())[4];
    assert.equal(four.answer?.citations[0].title, 'delta', 'it names only its own source');
    assert.ok(four.answer?.used.includes(a.id));

    if (how === 'deleted') await lib.deleteItem(a.id);
    else if (how === 'kept out' || how === 'found memory') await kn.exclude(a.id);
    else if (how === 'source switched off') await lib.deleteAllFromSource('inflow');
    else if (how === 'memory deleted') await memories.remove((await memories.list())[0].id);
    else await memories.edit((await memories.list())[0].id, 'someone else', null);

    const turns = await open().turns();
    assert.deepEqual(turns.map((t) => t.answer !== null), [true, false, false, false, false], how);
    assert.deepEqual(turns.map((t) => t.question), ['before', 'alpha', 'beta', 'gamma', 'delta'], 'the questions are the owner\'s own words and stay');
    assert.match(turns[4].error ?? '', /deleted, changed or took out of Nexus/);
    assert.doesNotMatch(JSON.stringify(await db.all('SELECT * FROM kn_turns')), /Secret after (alpha|beta|gamma|delta)/, how);
    await chat.ask('before again');
    assert.deepEqual(seen.at(-1)?.earlier.filter((t) => t.answer).map((t) => t.question), ['before'], 'none of it is sent or searched with again');
    assert.deepEqual(ai.lastAnswerOpts?.earlier?.map((e) => e.question), ['before']);
  }
});

test('an answer on the way is dropped when a memory it was given is deleted or changed meanwhile', async () => {
  for (const how of ['remove', 'edit'] as const) {
    const { chat, add, drain, ai, kn } = await talk();
    const memories = new Memories(kn);
    const { id } = await memories.add('alpha is my landlord');
    await add('Alpha', 'alpha rent');
    await drain();
    const answer = ai.answer.bind(ai);
    ai.answer = async (...args) => {
      const text = await answer(...args);
      await (how === 'remove' ? memories.remove(id) : memories.edit(id, 'alpha is a friend', null));
      return text;
    };
    await chat.ask('alpha');
    assert.equal((await chat.turns())[0].answer, null, how);
  }
});

test('several answers gone in a row read as one line, and one alone keeps its question', () => {
  const t = (id: number, gone: boolean): ChatTurn => ({ id, question: `q${id}`, answer: null, note: null, error: null, waiting: false, gone });
  const rows = foldGone([t(1, false), t(2, true), t(3, false), t(4, true), t(5, true), t(6, true), t(7, false)]);
  assert.deepEqual(rows.map((r) => ('lost' in r ? `${r.id}: ${r.lost} lost` : r.question)), ['q1', 'q2', 'q3', '4: 3 lost', 'q7']);
  assert.deepEqual(foldGone([]), []);
});

// The owner's rule: what is about health goes to an AI only with a question about health.
test('a turn about health stays out of a later question that is not, until the owner includes it', async () => {
  const { chat, add, drain, ai } = await talk();
  await add('Depot', 'depot opens at nine parcel pickup');
  await add('Spring paper', 'paper from last spring');
  await drain();
  const said = () => (ai.lastAnswerOpts?.earlier ?? []).map((e) => e.question);
  const embedded: string[][] = [];
  const embed = ai.embed.bind(ai);
  ai.embed = async (texts) => (embedded.push(texts), embed(texts));
  const ask = async (question: string, answer: string) => {
    ai.onAnswer = () => answer;
    await chat.ask(question);
    return (await chat.turns()).at(-1)!;
  };

  await ask('when does the depot open', 'At nine.');
  await ask('what illness did I have', 'It passed in spring.'); // the question says it
  const third = await ask('what does the paper say about Sara', 'She takes metformin twice a day.'); // only the answer says it
  assert.deepEqual([said(), third.answer?.leftOut], [['when does the depot open'], true]);
  const pickup = await ask('and on which day is the pickup', 'On Friday.');
  assert.deepEqual(said(), ['when does the depot open']);
  assert.ok(!embedded.at(-1)?.join(' ').includes('Sara'), 'nor is it searched with');
  assert.equal(pickup.answer?.leftOut, true);

  await chat.retry(pickup.id, true);
  assert.deepEqual(said(), ['when does the depot open', 'what illness did I have', 'what does the paper say about Sara']);
  assert.deepEqual((await chat.turns()).map((t) => t.answer?.leftOut), [undefined, undefined, true, undefined]);
  await ask('is the depot open on Sunday', 'No.');
  assert.deepEqual(said(), ['when does the depot open'], 'an answer built on a health turn is one itself');
  await ask('is that illness serious', 'No.');
  assert.equal(said().length, 5, 'a question about health takes them along');
});

test('a memory switched to health makes the answers that were given it health turns, and switching it off lets nothing else go', async () => {
  const { chat, add, drain, ai, kn, db } = await talk();
  const leaflet = await add('Leaflet', 'leaflet text', 'pdf');
  await add('Depot', 'depot opens at nine');
  await drain();
  await db.run("INSERT INTO kn_memories (id, text, own, created_at, kind, who, value) VALUES ('m1', 'I like the Tuesday group', 0, 1, 'interest', 'x', 'the Tuesday group')");
  await db.run("INSERT INTO kn_memory_items (memory_id, item_id) VALUES ('m1', ?)", [leaflet.id]);
  const memories = new Memories(kn);
  const said = () => (ai.lastAnswerOpts?.earlier ?? []).map((e) => e.question);
  ai.onAnswer = () => 'You go on Tuesdays.';
  await chat.ask('which Tuesday group do I like');
  await chat.ask('when does the depot open');
  assert.deepEqual(said(), ['which Tuesday group do I like']);

  await memories.edit('m1', 'I like the Tuesday group', true);
  assert.ok((await chat.turns()).every((t) => t.answer), 'the answers stay on the screen');
  await chat.ask('is the depot open today');
  assert.deepEqual(said(), [], 'nor the one that was built on it');

  await chat.ask('what illness is it');
  await memories.edit('m1', 'I like the Tuesday group', false);
  await chat.ask('and the depot tomorrow');
  assert.ok(said().includes('which Tuesday group do I like') && !said().includes('what illness is it'), said().join());
});

test('Try again on an answer that lost one of its two items keeps the new answer', async () => {
  const { chat, add, drain, ai, lib } = await talk();
  const a = await add('Alpha', 'rent flat alpha');
  await add('Beta', 'rent flat beta');
  await drain();
  await chat.ask('rent flat');
  await lib.deleteItem(a.id);
  const [gone] = await chat.turns();
  assert.equal(gone.gone, true);
  ai.onAnswer = () => 'Only Beta now [1].';
  await chat.retry(gone.id);
  assert.deepEqual((await chat.turns()).map((t) => [t.answer?.text, t.error]), [['Only Beta now [1].', null]]);
});

test('an item deleted or kept out while its answer was on the way leaves no answer', async () => {
  for (const how of ['delete', 'exclude'] as const) {
    const { chat, add, drain, ai, lib, kn } = await talk();
    const a = await add('Alpha', 'alpha rent');
    await drain();
    const answer = ai.answer.bind(ai);
    ai.answer = async (...args) => {
      const text = await answer(...args);
      await (how === 'delete' ? lib.deleteItem(a.id) : kn.exclude(a.id));
      return text;
    };
    await chat.ask('alpha');
    const [turn] = await chat.turns();
    assert.equal(turn.answer, null, how);
    assert.match(turn.error ?? '', /deleted, changed or took out of Nexus/);
  }
});

test('a deleted CV takes the answers that used it', async () => {
  const { chat, kn } = await talk();
  const reply = (id: string): AskReply => ({ text: `From ${id} [1]`, used: [id], citations: [{ n: 1, itemId: id, title: 'CV', kind: 'note', locator: null, text: 'x', origin: null }] });
  const cvs = new Chat(kn, { ask: async (q) => ({ reply: reply(q) }), explain: String, changed: () => {} });
  await cvs.ask('cv:a1');
  await cvs.ask('cv:a12');
  await chat.forget('cv:a1');
  assert.deepEqual((await chat.turns()).map((t) => t.answer?.text ?? null), [null, 'From cv:a12 [1]']);
});

test('New chat empties it, and an answer still on the way lands nowhere', async () => {
  const { chat, add, drain, ai, db, changes } = await talk();
  await add('Note', 'rent flat');
  await drain();
  let release = () => {};
  const answer = ai.answer.bind(ai);
  ai.answer = async (...args) => {
    await new Promise<void>((r) => (release = r));
    return answer(...args);
  };
  const first = chat.ask('rent old');
  while (ai.calls.embed < 2) await new Promise((r) => setImmediate(r));
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual((await chat.turns()).map((t) => t.waiting), [true]);
  assert.equal(await chat.ask('a second one meanwhile'), false, 'one question at a time');
  assert.equal((await chat.turns()).length, 1);

  await chat.clear();
  const old = release;
  ai.answer = answer;
  await chat.ask('rent new');
  old();
  await first;
  assert.deepEqual((await chat.turns()).map((t) => [t.question, t.waiting, t.answer !== null]), [['rent new', false, true]]);
  await chat.clear();
  assert.deepEqual([(await db.all('SELECT * FROM kn_turns')).length, (await db.all('SELECT * FROM kn_turn_items')).length], [0, 0]);
  assert.ok(changes() >= 5);
});

test('a question Nexus was closed on says so and can be tried again', async () => {
  const { chat, open, db, add, drain } = await talk();
  await add('Note', 'rent flat');
  await drain();
  await db.run("INSERT INTO kn_turns (question) VALUES ('rent')");
  const [turn] = await open().turns();
  assert.deepEqual([turn.waiting, turn.answer], [false, null]);
  assert.match(turn.error ?? '', /closed before the answer came/);
  await chat.retry(turn.id);
  assert.ok((await chat.turns())[0].answer);
});

test('the chat table joins a database that is already in use, and nothing in it changes', async () => {
  const db = serialPort(nodeRawSql());
  const deps = { now: () => 5, newId: () => 'a'.repeat(16) };
  const lib = await Library.open(db, deps);
  await migrate(db, 'knowledge', KNOWLEDGE_STEPS.slice(0, 10));
  const item = await lib.createItem({ kind: 'note', title: 'Old' });
  await db.run("INSERT INTO kn_jobs (item_id, stage, status, updated_at, own_ideas) VALUES (?, 'done', 'done', 1, 'abc')", [item.id]);
  await db.run("INSERT INTO kn_meta (key, value) VALUES ('about:notes', 'My sister is Sara.')");
  const before = [await db.all('SELECT * FROM items'), await db.all('SELECT * FROM kn_jobs'), await db.all("SELECT * FROM kn_meta WHERE key LIKE 'about%'")];
  await migrate(db, 'knowledge', KNOWLEDGE_STEPS.slice(0, 11));
  assert.deepEqual([await db.all('SELECT * FROM items'), await db.all('SELECT * FROM kn_jobs'), await db.all("SELECT * FROM kn_meta WHERE key LIKE 'about%'")], before);
  const kn = await Knowledge.open(lib, { ai: {} as never, content: { segments: async () => [] }, embedTag: 't', ...deps });
  assert.deepEqual(await new Chat(kn, { ask: async () => { throw new Error('x'); }, explain: String, changed: () => {} }).turns(), []);
});
