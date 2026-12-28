import test from 'node:test';
import assert from 'node:assert/strict';

import { Knowledge, locatorLabel } from '../knowledge.ts';
import { setup } from './helpers.ts';

const mentions = (label: string, atom: string) => () => ({
  concepts: [{ label, aliases: [] }],
  atoms: [{ text: atom, segment: 0, concepts: [label] }],
  relations: [],
});

test('Ask cites the matching page and pulls a linked idea from another item', async () => {
  const { kn, ai, add, drain } = await setup();
  ai.onExtract = mentions('Kafka', 'Kafka keeps an ordered log');
  const pdf = await add(
    'Distributed systems',
    [
      { text: 'gardening tips for spring', locator: { page: 3 } },
      { text: 'kafka partitions order events', locator: { page: 14 } },
    ],
    'pdf',
  );
  await drain();
  ai.onExtract = mentions('Kafka', 'Use Kafka for the audit trail');
  ai.vectors.set('unrelated words here', new Array(32).fill(0)); // the voice note's own text never matches
  const voice = await add('Voice Oct 12', [{ text: 'unrelated words here', locator: { startSec: 202, endSec: 210 } }], 'audio');
  await drain();

  let seen: string[] = [];
  ai.onAnswer = (_q, sources) => {
    seen = sources;
    const audit = sources.indexOf('Voice Oct 12 (3:22): Use Kafka for the audit trail') + 1;
    return `Partitions keep order [1], and you planned an audit trail [${audit}, 99].`;
  };
  const answer = await kn.ask('how does kafka order events');

  assert.equal(seen[0], 'Distributed systems (p. 14): kafka partitions order events');
  assert.deepEqual(
    answer.citations.map((c) => [c.itemId, c.locator]),
    [
      [pdf.id, { page: 14 }],
      [voice.id, { startSec: 202, endSec: 210 }],
    ],
  );
});

test('Ask shows plain text when the model marks words bold, and still cites', async () => {
  const { kn, ai, add, drain } = await setup();
  await add('Letter', [{ text: 'the plot is number 10 in street 3', locator: { page: 3 } }], 'pdf');
  await drain();
  ai.onAnswer = () => 'The plot is **number 10, street 3**[1]';
  const answer = await kn.ask('which plot is ours');
  assert.equal(answer.text, 'The plot is number 10, street 3[1]');
  assert.equal(answer.citations.length, 1);
});

test('Ask with an empty library answers without calling the model', async () => {
  const { kn, ai } = await setup();
  const answer = await kn.ask('anything');
  assert.deepEqual(answer.citations, []);
  assert.equal(ai.calls.answer, 0);
});

test('related ranks items that share concepts', async () => {
  const { kn, ai, add, drain } = await setup();
  const about = (...labels: string[]) => () => ({ concepts: labels.map((label) => ({ label, aliases: [] })), atoms: [], relations: [] });
  ai.onExtract = about('Kafka', 'Audit trail', 'Lahore');
  const a = await add('A', 'a');
  await drain();
  ai.onExtract = about('Kafka', 'Audit trail');
  const b = await add('B', 'b');
  await drain();
  const best = await add('Best', 'best');
  ai.onExtract = about('Kafka', 'Audit trail', 'Lahore');
  await drain();
  ai.onExtract = about('Gardening', 'Lahore');
  const c = await add('C', 'c');
  await drain();
  assert.deepEqual((await kn.related(a.id)).map((r) => r.item.id), [best.id, b.id], 'one topic in common is no match');
  assert.equal((await kn.summary(a.id)).links, 2, 'the count is the list the owner sees');
  assert.deepEqual(await kn.related(c.id), []);
});

test('locator labels read as page numbers and minutes:seconds', () => {
  assert.equal(locatorLabel({ page: 14 }), 'p. 14');
  assert.equal(locatorLabel({ startSec: 202.7, endSec: 210 }), '3:22');
  assert.equal(locatorLabel(null), '');
});

test('a time past the first hour reads as hours:minutes:seconds, as the minutes show it', () => {
  assert.equal(locatorLabel({ startSec: 3725, endSec: 3730 }), '1:02:05');
  assert.equal(locatorLabel({ startSec: 3599.9, endSec: 3600 }), '59:59');
  assert.equal(locatorLabel({ startSec: 7200, endSec: 7201 }), '2:00:00');
});

test('a short text gets no ideas and costs no request, and it stays searchable; a longer one does', async () => {
  const { kn, ai, add, drain, lib, content, clock } = await setup();
  const calm = await Knowledge.open(lib, { ai, content, embedTag: 'test-model', minIdeaChars: 240, now: () => clock.now, newId: () => 'n'.repeat(16) });
  ai.onExtract = mentions('Electricity', 'Pay the bill');
  const old = await add('Old', 'Pay the electricity bill before 5 January');
  await drain();
  assert.equal((await kn.ideas(old.id)).length, 1);
  assert.deepEqual([await calm.ideas(old.id), await calm.summary(old.id)], [[], { ideas: 0, links: 0 }], 'ideas made by an older version are not shown either');

  const calls = ai.calls.extract;
  const note = await add('Bill', 'Pay the electricity bill before 5 January');
  while ((await calm.runNext()) === 'ran');
  assert.equal(ai.calls.extract, calls);
  assert.equal((await calm.job(note.id))?.status, 'done');
  assert.ok((await calm.ask('electricity bill')).citations.length > 0);
  const photo = await add('Photo', 'Meter reading 4821', 'image');
  while ((await calm.runNext()) === 'ran');
  assert.equal(ai.calls.extract, calls + 1, 'only notes are cut up into themselves');
  assert.equal((await calm.ideas(photo.id)).length, 1);
  const long = await add('Long', 'We talked about electricity and what it costs. '.repeat(6));
  while ((await calm.runNext()) === 'ran');
  assert.equal(ai.calls.extract, calls + 2);
  assert.equal((await calm.ideas(long.id)).length, 1);
});

test('an idea says whether it is something to do', async () => {
  const { kn, ai, add, drain } = await setup();
  ai.onExtract = () => ({ concepts: [], atoms: [{ text: 'Call the bank', segment: 0, concepts: [], task: true }, { text: 'Banks are closed on Friday', segment: 0, concepts: [], task: 'yes' }], relations: [] });
  const note = await add('N', 'n');
  await drain();
  assert.deepEqual((await kn.ideas(note.id)).map((i) => [i.text, i.task]), [['Call the bank', true], ['Banks are closed on Friday', undefined]]);
});

test('an idea saved before Nexus told tasks apart keeps its buttons', async () => {
  const { kn, ai, db, add, drain } = await setup();
  ai.onExtract = mentions('Bank', 'Banks are closed on Friday');
  const note = await add('N', 'n');
  await drain();
  assert.equal((await kn.ideas(note.id))[0].task, undefined);
  await db.run("UPDATE kn_nodes SET task = NULL WHERE type = 'atom'"); // what the new column holds for older rows
  assert.equal((await kn.ideas(note.id))[0].task, true);
  const column = (await db.all('PRAGMA table_info(kn_nodes)')).find((c) => c.name === 'task');
  assert.deepEqual([column?.notnull, column?.dflt_value], [0, null]);
});
