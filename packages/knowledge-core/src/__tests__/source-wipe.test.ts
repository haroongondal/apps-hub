// A switch-off that fails part way: what the next run finishes.
import test from 'node:test';
import assert from 'node:assert/strict';

import type { SourceApp, SqlPort } from '@apps-hub/library-core';

import { SourceSync, type PagedSource, type SourceStatus, type SwitchStore } from '../sources.ts';
import { setup } from './helpers.ts';

function failingOnce(port: SqlPort, matches: () => RegExp | null): SqlPort {
  return {
    ...port,
    run: async (sql, params) => {
      const m = matches();
      if (m && m.test(sql)) throw new Error('disk I/O error');
      return port.run(sql, params);
    },
  };
}

test('a switch-off whose read mark failed to delete is finished by the next run, so switching on reads from the start', async () => {
  let fail: RegExp | null = null;
  const w = await setup({ wrap: (port) => failingOnce(port, () => fail) });
  const sw: SwitchStore & { on: Set<SourceApp> } = {
    on: new Set<SourceApp>(['inflow']),
    get: async (app) => sw.on.has(app),
    set: async (app, v) => void (v ? sw.on.add(app) : sw.on.delete(app)),
  };
  const rows = [1, 2, 3, 4].map((id) => ({ id, text: `parcel note ${id}`, at: 1_800_000_000_000, from: 'Bank' }));
  const sinces: number[] = [];
  const inflow: PagedSource = {
    status: async (): Promise<SourceStatus> => 'ready',
    items: async (since, limit) => (sinces.push(since), rows.filter((r) => r.id > since).slice(0, limit)),
    liveIds: async (since) => rows.map((r) => r.id).filter((id) => id > since),
  };
  const sync = new SourceSync(w.kn, { inflow }, sw);
  assert.equal((await sync.run('inflow')).added, 4);
  const marks = async () => (await w.db.first("SELECT COUNT(*) AS n FROM kn_meta WHERE key LIKE 'source_%:inflow'"))!.n;
  assert.equal(await marks(), 1);

  fail = /DELETE FROM kn_meta/;
  await assert.rejects(sync.turnOff('inflow'), /disk I\/O/);
  fail = null;
  assert.deepEqual(await w.lib.listSourceIds('inflow'), []); // the items went; the mark is still there
  assert.equal(await marks(), 1);

  await sync.run('inflow'); // switch off: finishes the delete
  assert.equal(await marks(), 0);
  await sync.turnOn('inflow');
  sinces.length = 0;
  assert.equal((await sync.run('inflow')).added, 4);
  assert.equal(sinces[0], 0);
  assert.equal((await w.lib.listSourceIds('inflow')).length, 4);
});
