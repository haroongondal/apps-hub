// Guards the queue state machine and the mutation pass found untested: a stale run's pause, links between shared concepts,
// a Keep out while a job is being claimed, minutes kept out while the model answers, and a stale sync's deletes.
import test from 'node:test';
import assert from 'node:assert/strict';

import type { SourceApp, SqlPort } from '@apps-hub/library-core';

import { SourceSync, type PagedSource, type SourceStatus, type SwitchStore } from '../sources.ts';
import { AiError } from '../types.ts';
import { setup } from './helpers.ts';

const tick = () => new Promise((r) => setImmediate(r));

test('a run that recover gave up on cannot pause the newer run of its job', async () => {
  const { kn, ai, clock, add } = await setup();
  const item = await add('Notes', 'plans for the depot');
  assert.equal(await kn.runNext(), 'ran'); // text
  let failSlow: (e: Error) => void = () => {};
  const embed = ai.embed;
  ai.embed = () => new Promise((_, no) => (failSlow = no)); // the first embed hangs
  const slow = kn.runNext();
  await tick();
  clock.now += 130_000;
  assert.equal(await kn.recover(), 1);
  ai.embed = () => new Promise(() => {}); // the newer run's embed is still waiting
  const newer = kn.runNext();
  await tick();
  assert.equal((await kn.job(item.id))?.status, 'running');
  failSlow(new AiError('offline', 'offline'));
  assert.equal(await slow, 'paused');
  // The newer run still holds the job: nobody else may claim it.
  assert.equal((await kn.job(item.id))?.status, 'running');
  assert.equal(await kn.runNext(), 'idle');
  ai.embed = embed;
  void newer;
});

test('keeping an item out removes the links it made between concepts other items still use', async () => {
  const { kn, db, ai, add, drain } = await setup();
  const graph = (marker: string) => ({
    concepts: [{ label: 'Event Sourcing', aliases: [] }, { label: 'CQRS', aliases: [] }],
    atoms: [{ text: `idea ${marker}`, segment: 0, concepts: ['CQRS'] }],
    relations: marker === 'pay' ? [{ from: 'CQRS', to: 'Event Sourcing', type: 'SUPPORTS', weight: 0.8, evidence: 'from the pay slip' }] : [],
  });
  ai.onExtract = (segments) => graph(segments[0].includes('payslip') ? 'pay' : 'notes');
  const pay = await add('Pay slip', 'payslip for March');
  await add('Reading notes', 'notes on event sourcing');
  await drain();
  assert.equal((await db.first("SELECT COUNT(*) AS n FROM kn_edges WHERE item_id = ? AND rel = 'SUPPORTS'", [pay.id]))?.n, 1);
  await kn.exclude(pay.id);
  assert.equal((await db.first('SELECT COUNT(*) AS n FROM kn_edges WHERE item_id = ?', [pay.id]))?.n, 0);
  assert.equal((await db.first("SELECT COUNT(*) AS n FROM kn_edges WHERE evidence = 'from the pay slip'"))?.n, 0);
});

test('an item kept out while its job is being claimed is never read for the AI service', async () => {
  let excludeNow: (() => Promise<void>) | null = null;
  // The queue reads the item after claiming its job; the owner's Keep out completes during that read.
  const w = await setup({
    wrap: (port: SqlPort): SqlPort => ({
      ...port,
      first: async (sql, params) => {
        if (excludeNow && /FROM items i WHERE i\.id = \?/.test(sql)) {
          const go = excludeNow;
          excludeNow = null;
          await go();
        }
        return port.first(sql, params);
      },
    }),
  });
  const read: string[] = [];
  const item = await w.add('Photo of a letter', 'the letter', 'image');
  w.content.hook = async (i) => void read.push(i.id); // an image goes to the AI service to be read
  excludeNow = () => w.kn.exclude(item.id);
  assert.equal(await w.kn.runNext(), 'ran');
  assert.equal(excludeNow, null, 'the item read happened');
  assert.deepEqual(read, []);
});

test('minutes are not saved for an item kept out while the model was writing them', async () => {
  const { kn, db, add, drain } = await setup();
  const item = await add('Meeting', [{ text: 'we agreed the budget for the depot and the new van after a long talk about prices, fuel and who drives on which days next month', locator: { startSec: 0, endSec: 30 } }], 'audio');
  await drain();
  const chat = async () => {
    await kn.exclude(item.id);
    return JSON.stringify({ summary: 'They agreed the budget.', decisions: [], actions: [] });
  };
  await assert.rejects(kn.makeMinutes(item.id, chat, { retryDelayMs: 0 }), /kept out of Nexus/);
  assert.equal((await db.first('SELECT COUNT(*) AS n FROM kn_minutes WHERE item_id = ?', [item.id]))?.n, 0);
});

test('a sync that started before a switch-off and on again deletes none of what the newer sync added', async () => {
  const w = await setup();
  const on = new Set<SourceApp>(['inflow']);
  const sw: SwitchStore = { get: async (app) => on.has(app), set: async (app, v) => void (v ? on.add(app) : on.delete(app)) };
  const rows = [1, 2, 3].map((id) => ({ id, text: `parcel note ${id}`, at: 1_800_000_000_000, from: 'Bank' }));
  let held: ((ids: number[]) => void) | null = null;
  let hold = false;
  const inflow: PagedSource = {
    status: async (): Promise<SourceStatus> => 'ready',
    items: async (since, limit) => rows.filter((r) => r.id > since).slice(0, limit),
    // The held answer is the list as it was when it was asked for.
    liveIds: (since) => {
      const now = rows.map((r) => r.id).filter((id) => id > since);
      if (!hold || since > 0) return Promise.resolve(since > 0 ? [] : now);
      hold = false;
      return new Promise((ok) => (held = () => ok(now)));
    },
  };
  const sync = new SourceSync(w.kn, { inflow }, sw);
  await sync.run('inflow');
  hold = true;
  const stale = sync.run('inflow');
  while (!held) await tick();
  rows.push({ id: 4, text: 'parcel note 4', at: 1_800_000_000_000, from: 'Bank' });
  await sync.turnOff('inflow');
  await sync.turnOn('inflow');
  assert.equal((await sync.run('inflow')).added, 4);
  (held as unknown as (ids: number[]) => void)([]);
  assert.equal((await stale).status, 'disabled');
  assert.deepEqual((await w.lib.listSourceIds('inflow')).map((s) => s.sourceId), [1, 2, 3, 4]);
});

test('a run whose page held only one-time codes leaves no read mark behind a switch-off', async () => {
  const w = await setup();
  const on = new Set<SourceApp>(['inflow']);
  const sw: SwitchStore = { get: async (app) => on.has(app), set: async (app, v) => void (v ? on.add(app) : on.delete(app)) };
  const rows = [1, 2, 3].map((id) => ({ id, text: `Your OTP is 48291${id}`, at: 1_800_000_000_000, from: 'Bank' }));
  let held: (() => void) | null = null;
  let asked = 0;
  const inflow: PagedSource = {
    status: async (): Promise<SourceStatus> => 'ready',
    // The page was asked for before the switch-off and answers after it.
    items: (since, limit) => {
      const page = rows.filter((r) => r.id > since).slice(0, limit);
      return asked++ ? Promise.resolve(page) : new Promise((ok) => (held = () => ok(page)));
    },
    liveIds: async (since) => rows.map((r) => r.id).filter((id) => id > since),
  };
  const sync = new SourceSync(w.kn, { inflow }, sw);
  const stale = sync.run('inflow');
  while (!held) await tick();
  await sync.turnOff('inflow');
  (held as unknown as () => void)();
  await stale;
  assert.deepEqual(await w.db.all("SELECT key FROM kn_meta WHERE key LIKE 'source_%'"), []);
});
