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

  // The wipe now deletes the marks first, so a failed mark delete leaves the copies too; the run with the switch off finishes both.
  fail = /DELETE FROM kn_meta/;
  await assert.rejects(sync.turnOff('inflow'), /disk I\/O/);
  fail = null;
  assert.equal((await w.lib.listSourceIds('inflow')).length, 4);
  assert.equal(await marks(), 1);
  await sync.run('inflow');
  assert.deepEqual(await w.lib.listSourceIds('inflow'), []);
  assert.equal(await marks(), 0);

  // A build from before that order: the items went, then the mark delete failed.
  await sync.turnOn('inflow');
  assert.equal((await sync.run('inflow')).added, 4);
  await sw.set('inflow', false);
  await w.lib.deleteAllFromSource('inflow');
  assert.equal(await marks(), 1);

  await sync.run('inflow'); // switch off: finishes the delete
  assert.equal(await marks(), 0);
  await sync.turnOn('inflow');
  sinces.length = 0;
  assert.equal((await sync.run('inflow')).added, 4);
  assert.equal(sinces[0], 0);
  assert.equal((await w.lib.listSourceIds('inflow')).length, 4);
});

// Also fails a matching statement inside a transaction (the item delete runs in one).
function failingInTx(port: SqlPort, matches: () => RegExp | null): SqlPort {
  const outer = failingOnce(port, matches);
  return { ...outer, transaction: (fn) => port.transaction((tx) => fn(failingOnce(tx, matches))) };
}

// A switch-off that failed part way and the owner taps On again before any run: whichever delete failed, nothing older is lost.
async function partialOff(fails: RegExp | null) {
  let fail: RegExp | null = null;
  const w = await setup({ wrap: (port) => failingInTx(port, () => fail) });
  const sw: SwitchStore & { on: Set<SourceApp> } = {
    on: new Set<SourceApp>(['inflow']),
    get: async (app) => sw.on.has(app),
    set: async (app, v) => void (v ? sw.on.add(app) : sw.on.delete(app)),
  };
  const rows = [1, 2, 3, 4].map((id) => ({ id, text: `parcel note ${id}`, at: 1_800_000_000_000, from: 'Bank' }));
  const inflow: PagedSource = {
    status: async (): Promise<SourceStatus> => 'ready',
    items: async (since, limit) => rows.filter((r) => r.id > since).slice(0, limit),
    liveIds: async (since) => rows.map((r) => r.id).filter((id) => id > since),
  };
  const sync = new SourceSync(w.kn, { inflow }, sw);
  assert.equal((await sync.run('inflow')).added, 4);
  fail = fails;
  if (fails) await assert.rejects(sync.turnOff('inflow'), /disk I\/O/);
  else {
    // A build from before the wipe deleted the marks first: the items went, then the mark delete failed.
    await sw.set('inflow', false);
    await w.lib.deleteAllFromSource('inflow');
  }
  fail = null;
  await sync.turnOn('inflow');
  await sync.run('inflow');
  return (await w.lib.listSourceIds('inflow')).length;
}

test('switching on again right after a switch-off whose mark delete failed reads every row back', async () => {
  assert.equal(await partialOff(/DELETE FROM kn_meta/), 4);
});

test('switching on again right after a switch-off whose item delete failed keeps every row', async () => {
  assert.equal(await partialOff(/DELETE FROM (lib_items|items)/), 4);
});

test('switching on after an older build left a mark with no copies reads every row back', async () => {
  assert.equal(await partialOff(null), 4);
});
