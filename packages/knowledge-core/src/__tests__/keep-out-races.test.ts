// Keep out at the moments between a stage's checks: what reaches the AI service.
import test from 'node:test';
import assert from 'node:assert/strict';

import type { SqlPort } from '@apps-hub/library-core';

import { setup } from './helpers.ts';

const CONCEPTS = "FROM kn_nodes WHERE type = 'concept'";

test('an item kept out while the graph stage reads the known concepts sends none of its concept names to the model', async () => {
  let excludeNow: (() => Promise<void>) | null = null;
  // The concept read is in flight (a real database answers later) when the owner's Keep out completes.
  const w = await setup({
    wrap: (port: SqlPort): SqlPort => ({
      ...port,
      all: async (sql, params) => {
        if (sql.includes(CONCEPTS) && excludeNow) {
          const go = excludeNow;
          excludeNow = null;
          await go();
        }
        return port.all(sql, params);
      },
    }),
  });
  const embedded: string[] = [];
  const embed = w.ai.embed;
  w.ai.embed = async (texts) => (embedded.push(...texts), embed(texts));
  w.ai.onExtract = () => ({ concepts: [{ label: 'Project Nightjar', aliases: [] }], atoms: [], relations: [] });
  const item = await w.add('Private plan', 'the plan for Project Nightjar');
  assert.equal(await w.kn.runNext(), 'ran'); // text
  assert.equal(await w.kn.runNext(), 'ran'); // embed
  embedded.length = 0;
  excludeNow = () => w.kn.exclude(item.id);
  assert.equal(await w.kn.runNext(), 'ran'); // graph: withdrawn
  assert.equal(excludeNow, null, 'the concept read happened');
  assert.deepEqual(embedded, []);
  assert.equal(w.ai.calls.extract, 1);
  assert.equal((await w.db.first("SELECT COUNT(*) AS n FROM kn_nodes WHERE type = 'concept'"))!.n, 0);
});
