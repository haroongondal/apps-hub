import assert from 'node:assert/strict';
import test from 'node:test';

import { Library, migrate, serialPort, type SqlPort } from '@apps-hub/library-core';

import { Knowledge } from '../knowledge.ts';
import { KNOWLEDGE_STEPS } from '../schema.ts';
import { AiError } from '../types.ts';
import { fakeAi, nodeRawSql, setup } from './helpers.ts';

const graph = {
  concepts: [{ label: 'Garden', aliases: [] }, { label: 'Compost', aliases: [] }],
  atoms: [
    { text: 'Water the beds early', segment: 0, concepts: ['Garden'] },
    { text: 'Turn the heap weekly', segment: 0, concepts: ['Compost'], task: true },
  ],
  relations: [],
};

async function indexed(o: Parameters<typeof setup>[0] = {}) {
  const s = await setup(o);
  s.ai.onExtract = () => graph;
  const item = await s.add('Garden notes', 'Water early and turn the heap.');
  await s.drain();
  const again = async (text = 'Water early and turn the heap.') => {
    s.texts.set(item.id, [{ text, locator: null }]);
    await s.kn.enqueue(item.id);
    await s.drain();
  };
  const texts = async () => (await s.kn.ideas(item.id)).map((i) => i.text);
  return { ...s, item, again, texts };
}

test('an edited and a deleted idea stay that way when the item is indexed again', async () => {
  const { kn, db, item, again, texts } = await indexed();
  const [first, second] = await kn.ideas(item.id);
  assert.equal(await kn.editedIdeas(item.id), null);
  assert.equal(await kn.editIdea(first, '  Water the beds at dawn  '), true);
  assert.equal(await kn.deleteIdea(second), true);
  await again();
  assert.deepEqual(await texts(), ['Water the beds at dawn']);
  assert.deepEqual(await kn.editedIdeas(item.id), { textChanged: false });
  // the topics of the idea that stayed keep their link, and the deleted one's idea edges are gone
  assert.equal((await db.first("SELECT COUNT(*) AS n FROM kn_edges e JOIN kn_nodes n ON n.id = e.from_id WHERE n.type = 'atom'"))?.n, 2);
});

test('a changed text is said, and finding the ideas again replaces the owner’s', async () => {
  const { kn, ai, item, again, texts, drain } = await indexed();
  await kn.deleteIdea((await kn.ideas(item.id))[0]);
  await again('Water early, turn the heap, mulch in autumn.');
  assert.deepEqual(await kn.editedIdeas(item.id), { textChanged: true });
  assert.deepEqual(await texts(), ['Turn the heap weekly']);
  ai.onExtract = () => ({ ...graph, atoms: [{ text: 'Mulch in autumn', segment: 0, concepts: ['Garden'] }] });
  await kn.findIdeasAgain(item.id);
  assert.equal(await kn.editedIdeas(item.id), null);
  await drain();
  assert.deepEqual(await texts(), ['Mulch in autumn']);
});

test('an idea that changed under the screen is left alone, and an empty text is refused', async () => {
  const { kn, item, texts } = await indexed();
  const [first] = await kn.ideas(item.id);
  assert.equal(await kn.editIdea({ ...first, text: 'something older' }, 'x'), false);
  assert.equal(await kn.deleteIdea({ ...first, text: 'something older' }), false);
  await assert.rejects(kn.editIdea(first, '   '), /Write the idea/);
  assert.equal((await texts()).length, 2);
  assert.equal(await kn.editedIdeas(item.id), null);
});

test('a removed link stays removed after indexing again, and both items stay', async () => {
  const { kn, lib, item, again, add, drain } = await indexed();
  const other = await add('Allotment', 'The same garden and compost.');
  await drain();
  assert.deepEqual((await kn.related(item.id)).map((r) => r.item.id), [other.id]);
  await kn.unlink(other.id, item.id);
  await again();
  assert.deepEqual(await kn.related(item.id), []);
  assert.deepEqual(await kn.related(other.id), []);
  assert.equal((await kn.summary(item.id)).links, 0);
  assert.equal((await lib.list({ everywhere: true })).length, 2);
  await lib.deleteItem(other.id); // the pair goes with its item
});

test('keeping an item out of Nexus forgets the owner’s edits', async () => {
  const { kn, item, drain, texts } = await indexed();
  await kn.deleteIdea((await kn.ideas(item.id))[0]);
  await kn.exclude(item.id);
  await kn.include(item.id);
  await drain();
  assert.equal(await kn.editedIdeas(item.id), null);
  assert.equal((await texts()).length, 2);
});

test('the new step keeps the jobs and ideas a phone already has', async () => {
  const db = serialPort(nodeRawSql());
  let n = 0;
  const deps = { now: () => 1, newId: () => (++n).toString(36).padStart(16, '0') };
  const lib = await Library.open(db, deps);
  await migrate(db, 'knowledge', KNOWLEDGE_STEPS.slice(0, 9));
  const item = await lib.createItem({ kind: 'audio', title: 'Old' });
  await db.run("INSERT INTO kn_jobs (item_id, stage, status, gen, updated_at) VALUES (?, 'done', 'done', 7, 1)", [item.id]);
  await db.run("INSERT INTO kn_nodes (id, type, item_id, label, task, created_at) VALUES ('a', 'atom', ?, 'Kept idea', 1, 1)", [item.id]);
  const kn = await Knowledge.open(lib, { ai: fakeAi(), content: { segments: async () => [] }, embedTag: 't', ...deps });
  assert.deepEqual(await db.first('SELECT stage, status, gen, own_ideas FROM kn_jobs'), { stage: 'done', status: 'done', gen: 7, own_ideas: null });
  assert.deepEqual((await kn.ideas(item.id)).map((i) => i.text), ['Kept idea']);
});

test('an owner’s idea needs no reading of the ideas again: no Try again for it, and the job is left alone', async () => {
  const { kn, db, ai, item, drain } = await indexed();
  const missed = () => db.run("UPDATE kn_jobs SET error = 'No ideas from p. 3.' WHERE item_id = ?", [item.id]);
  await missed();
  await kn.editIdea((await kn.ideas(item.id))[0], 'Mine');
  assert.equal((await kn.job(item.id))?.error, null);
  await missed(); // one left by an older run
  const before = ai.calls.extract;
  await kn.retry(item.id);
  await drain();
  assert.equal((await kn.job(item.id))?.status, 'done');
  assert.equal(ai.calls.extract, before);
});

test('indexing an owner’s item again leaves no note of a missed stretch', async () => {
  const { kn, ai, item, again } = await indexed();
  await kn.deleteIdea((await kn.ideas(item.id))[0]);
  let sent = 0;
  ai.onExtract = () => {
    if (sent++) throw new AiError('timeout', 'Too slow.');
    return graph;
  };
  await again('some words '.repeat(1800)); // two parts, and the second times out
  assert.deepEqual([(await kn.job(item.id))?.status, (await kn.job(item.id))?.error], ['done', null]);
});

test('an idea replaced between the look and the write is left alone', async () => {
  let replace = false;
  let port: SqlPort;
  const s = await indexed({
    wrap: (db) => {
      port = db;
      return {
        ...db,
        // the fingerprint is read between the first look and the transaction
        all: async (sql, params) => {
          if (replace && sql.startsWith('SELECT text, locator FROM kn_segments')) {
            replace = false;
            await port.run("UPDATE kn_nodes SET label = 'Newer words' WHERE type = 'atom' AND label = 'Water the beds early'");
          }
          return db.all(sql, params);
        },
      };
    },
  });
  const [first] = await s.kn.ideas(s.item.id);
  replace = true;
  assert.equal(await s.kn.editIdea(first, 'Mine'), false);
  assert.equal((await s.texts())[0], 'Newer words');
  assert.equal(await s.kn.editedIdeas(s.item.id), null);
});

test('a second edit still counts the text as changed since the first', async () => {
  const { kn, item, again } = await indexed();
  await kn.deleteIdea((await kn.ideas(item.id))[0]);
  await again('A different text now.');
  await kn.editIdea((await kn.ideas(item.id))[0], 'Mine');
  assert.deepEqual(await kn.editedIdeas(item.id), { textChanged: true });
});

test('the owner’s ideas show on a note too short to be given new ones', async () => {
  const { kn, item, again, texts } = await indexed({ minIdeaChars: 10 });
  await kn.editIdea((await kn.ideas(item.id))[0], 'Mine');
  await again('Short');
  assert.deepEqual(await texts(), ['Mine', 'Turn the heap weekly']);
  assert.equal((await kn.summary(item.id)).ideas, 2);
});

test('deleting the last idea that held a topic removes the topic', async () => {
  const { kn, db, ai, item, again } = await indexed();
  await kn.editIdea((await kn.ideas(item.id))[0], 'Mine');
  ai.onExtract = () => ({ concepts: [graph.concepts[0]], atoms: [], relations: [] });
  await again();
  const compost = () => db.first("SELECT 1 FROM kn_nodes WHERE type = 'concept' AND label = 'Compost'");
  assert.notEqual(await compost(), null); // the idea still mentions it
  await kn.deleteIdea((await kn.ideas(item.id))[1]);
  assert.equal(await compost(), null);
});
