// Seeded state machine over Nexus's knowledge queue and Ask my life's source sync, on a real SQLite library: notes and
// recordings are added, edited, kept out, taken back in and deleted while up to two queue workers run their stages
// (text with recording pieces, embed, graph); the owner makes minutes and asks; Inflow (paged) and Clipboard (snapshot)
// are synced, switched off mid-sync, switched off in the other app, and a switch-off's delete fails part way. Every AI
// call, recording piece, Ask and provider read waits at a gate the test opens one at a time, with a good reply or an
// error (each pausing kind, a bad request, a bad reply, a plain failure).
// At each AI call: no text of a kept-out item and no text of a source the owner switched off goes out, and no source
// item's text reaches graph extraction. After every step: a kept-out item has no job, chunks, vectors, graph or minutes;
// a source item has no graph; a source switched off (its delete finished, now or by a later run) leaves no item, search
// row, chunk, vector, job or read mark; a pause never uses up an attempt; attempts, pauses and failed agree; nothing is
// left of a deleted item. Prints the seed and the last steps on failure.
// With `deaths` on (Wave 23), the process also dies at any statement: an open transaction rolls back, every call, read and
// worker of the dead process stops where it was (its AI calls never answer and its later statements never run), and a new
// process opens the same database and recovers, as Nexus does when the owner comes back. The same checks hold after every
// step, and a source row is never copied twice.
import test from 'node:test';
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { DatabaseSync } from 'node:sqlite';

import { Library, serialPort, type Item, type RawSql, type Row, type SourceApp, type SqlPort, type SqlValue } from '@apps-hub/library-core';

import { Knowledge, MAX_ATTEMPTS } from '../knowledge.ts';
import { SourceSync, type PagedSource, type SnapshotSource, type SourceStatus, type SwitchStore } from '../sources.ts';
import { AiError, MAX_PAUSES, PAUSING, type AiErrorKind, type Segment } from '../types.ts';
import { bagVector } from './helpers.ts';

function rng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (n: number) => Math.floor(next() * n);
  return { int, chance: (p: number) => next() < p, pick: <T>(xs: readonly T[]): T => xs[int(xs.length)]! };
}

type GateKind = 'embed' | 'extract' | 'piece' | 'chat' | 'answer' | 'provider';
interface Gate {
  kind: GateKind;
  texts: string[];
  /** The queue job this call belongs to, read when the call was made (null for owner calls and providers). */
  job: { itemId: string; gen: number; attempts: number; pauses: number } | null;
  ok: () => void;
  fail: (e: unknown) => void;
}

// Every text Nexus can send carries a marker naming where it came from: ⟦n:<item id>⟧ for the owner's own items, ⟦s:<app>:<row id>⟧ for rows read from another app.
const OWN = /⟦n:([0-9a-z]+)⟧/g;
const SRC = /⟦s:([a-z]+):(\d+)⟧/g;
const APPS: SourceApp[] = ['inflow', 'clipboard'];
const KINDS: AiErrorKind[] = ['auth', 'offline', 'rate', 'unanswered', 'server', 'bad_request', 'bad_reply'];

async function run(seed: number, steps: number, deaths = false) {
  const r = rng(seed);
  const log: string[] = [];
  const fail = (what: string): never => assert.fail(`seed=${seed}: ${what}\n${log.slice(-40).join('\n')}`);

  // The database, with a write that can be made to fail once (a switch-off's delete).
  const raw = new DatabaseSync(':memory:');
  raw.exec('PRAGMA foreign_keys = ON');
  const plain = (row: unknown): Row => ({ ...(row as Row) });
  const q = (sql: string, ...params: SqlValue[]) => raw.prepare(sql).all(...params).map(plain);
  let failOn: RegExp | null = null;
  // The process: `life` counts restarts. A statement, call or read of an earlier life never runs: that process is gone.
  let life = 0;
  let dieIn: number | null = null; // statements until the process dies, when a death is due
  const died = () => new Error('process died');
  // Which job each worker claimed, and at which generation: an outbound call is a worker's only while that generation is live.
  const worker = new AsyncLocalStorage<{ itemId?: string; gen?: number }>();
  let activity = 0; // statements run and gates reached: settle() waits until it stops moving
  const alive = (mine: number) => {
    if (mine !== life) throw died();
    if (dieIn !== null && --dieIn <= 0) {
      die();
      throw died();
    }
  };
  const rawFor = (mine: number): RawSql => ({
    run: (sql, params) => {
      activity++;
      alive(mine);
      if (failOn?.test(sql)) {
        failOn = null;
        throw new Error('disk I/O error');
      }
      raw.prepare(sql).run(...(params as SqlValue[]));
      const claim = worker.getStore();
      if (claim && sql.startsWith("UPDATE kn_jobs SET status = 'running'")) {
        claim.itemId = params![1] as string;
        claim.gen = (raw.prepare('SELECT gen FROM kn_jobs WHERE item_id = ?').get(claim.itemId) as { gen: number }).gen;
      }
    },
    all: (sql, params) => (activity++, alive(mine), raw.prepare(sql).all(...(params as SqlValue[])).map(plain)),
    first: (sql, params) => {
      activity++;
      alive(mine);
      const row = raw.prepare(sql).get(...(params as SqlValue[]));
      return row === undefined ? null : plain(row);
    },
    exec: (sql) => {
      // A dead process's COMMIT or ROLLBACK never runs: its transaction was already rolled back when it died.
      if (mine !== life) throw died();
      raw.exec(sql);
    },
  });
  let db: SqlPort = serialPort(rawFor(life));
  let clock = 1_800_000_000_000;
  let ids = 0;
  const deps = { now: () => clock, newId: () => (++ids).toString(36).padStart(16, '0') };
  let lib = await Library.open(db, deps);

  const gates: Gate[] = [];
  const excluded = () => new Set(q('SELECT item_id FROM kn_excluded').map((x) => x.item_id as string));
  const sourceItem = (app: string, row: string) => q('SELECT item_id FROM item_sources WHERE app = ? AND source_id = ?', app, Number(row))[0]?.item_id as string | undefined;
  const switchedOff = new Set<SourceApp>(); // turnOff finished (or a later run finished it): nothing of it may leave the phone
  const jobOf = () => {
    const claim = worker.getStore();
    if (!claim?.itemId) return null;
    const row = q('SELECT gen, attempts, pauses, status FROM kn_jobs WHERE item_id = ?', claim.itemId)[0];
    return row?.gen === claim.gen && row?.status === 'running' ? { itemId: claim.itemId, gen: claim.gen!, attempts: row.attempts as number, pauses: row.pauses as number } : null;
  };

  // The checks made at the moment of each outbound call.
  function outbound(kind: GateKind, texts: string[]) {
    const all = texts.join('\n');
    const out = excluded();
    for (const [, id] of all.matchAll(OWN)) if (out.has(id!)) fail(`${kind} sent text of kept-out item ${id}`);
    for (const [, app, row] of all.matchAll(SRC)) {
      if (kind === 'extract') fail(`graph extraction got the text of ${app} row ${row}`);
      if (switchedOff.has(app as SourceApp)) fail(`${kind} sent ${app} row ${row} after ${app} was switched off`);
      const id = sourceItem(app!, row!);
      if (id && out.has(id)) fail(`${kind} sent kept-out source item ${id}`);
    }
  }
  function gate<T>(kind: GateKind, texts: string[], reply: () => T, mine = life): Promise<T> {
    if (mine !== life) return new Promise<T>(() => {}); // a dead process sends nothing and hears nothing
    if (kind !== 'provider') outbound(kind, texts);
    activity++;
    return new Promise<void>((ok, no) => gates.push({ kind, texts, job: kind === 'embed' || kind === 'extract' || kind === 'piece' ? jobOf() : null, ok, fail: no })).then(reply);
  }

  // The AI port and the content port: notes have their text, a recording is sent in pieces with a check before each.
  const notes = new Map<string, string>();
  const recordings = new Map<string, string[]>();
  const withdrawn: string[] = [];
  let concept = 0;
  const openKnowledge = (mine: number) => Knowledge.open(lib, {
    ...deps,
    embedTag: 'test',
    ai: {
      embed: (texts) => gate('embed', texts, () => texts.map(bagVector), mine),
      // Concept names carry the item's marker, so their embedding is traced back to it too.
      extract: (segs) =>
        gate('extract', segs, () => {
          const marker = segs.join(' ').match(/⟦[^⟧]+⟧/)?.[0] ?? '';
          const label = `idea ${++concept % 5} ${marker}`;
          return { concepts: [{ label, aliases: [] }], atoms: [{ text: `atom ${marker}`, segment: 0, concepts: [label] }], relations: [] };
        }, mine),
      answer: (question, sources) => gate('answer', [question, ...sources], () => 'An answer [1].', mine),
    },
    content: {
      async segments(item: Item, check?: () => Promise<void>): Promise<Segment[]> {
        if (item.kind === 'note') return [{ text: notes.get(item.id) ?? '', locator: null }];
        const out: Segment[] = [];
        for (const [i, piece] of (recordings.get(item.id) ?? []).entries()) {
          await check?.();
          out.push(await gate('piece', [piece], () => ({ text: piece, locator: { startSec: i * 10, endSec: i * 10 + 10 } }), mine));
        }
        return out;
      },
      withdrawn: async (itemId) => void withdrawn.push(itemId),
    },
  });
  let kn = await openKnowledge(life);

  // Ask my life: Inflow is read page by page, Clipboard as a snapshot; each read waits at a gate.
  const rows: Record<SourceApp, { id: number; text: string; at: number; from: string | null }[]> = { inflow: [], clipboard: [], deputy: [] };
  const otherAppOn: Record<SourceApp, boolean> = { inflow: true, clipboard: true, deputy: true };
  const visible = (app: SourceApp) => (otherAppOn[app] ? rows[app] : []); // the other app's switch off: an empty answer
  const providersFor = (mine: number) => {
  const providerReply = <T>(what: () => T) => gate('provider', [], what, mine);
  const inflow: PagedSource = {
    status: () => providerReply((): SourceStatus => 'ready'),
    items: (since, limit) => providerReply(() => visible('inflow').filter((x) => x.id > since).sort((a, b) => a.id - b.id).slice(0, limit)),
    liveIds: (since) => providerReply(() => visible('inflow').map((x) => x.id).filter((id) => id > since).sort((a, b) => a - b).slice(0, 4)),
  };
  const clipboard: SnapshotSource = {
    status: () => providerReply((): SourceStatus => 'ready'),
    snapshot: () => providerReply(() => visible('clipboard')),
  };
  return { inflow, clipboard };
  };
  const switches = new Set<SourceApp>();
  const store: SwitchStore = { get: async (app) => switches.has(app), set: async (app, on) => void (on ? switches.add(app) : switches.delete(app)) };
  let sync = new SourceSync(kn, providersFor(life), store);
  const pendingWipe = new Set<SourceApp>(); // a switch-off whose delete failed: the next finished run must complete it

  let busy = 0; // owner actions and workers of this process still running
  let workers = 0;
  const turningOff = new Set<SourceApp>(); // a turnOff of this process under way
  const counts = { items: 0, calls: 0, pauses: 0, excluded: 0, wipes: 0, failedWipes: 0, minutes: 0, asks: 0, syncs: 0, deaths: 0 };
  // Starts an action without waiting for it; it runs until it waits at a gate or ends. Its failures must be expected ones.
  const start = (name: string, p: () => Promise<unknown>, ok: (e: Error) => boolean = () => false, then?: (v: unknown) => void) => {
    const mine = life;
    busy++;
    log.push(name);
    p()
      .then((v) => (mine === life ? then?.(v) : undefined), (e: Error) => {
        if (mine !== life) return; // the process it ran in is gone
        if (!ok(e)) fail(`${name} failed oddly: ${e?.stack ?? e}`);
        log.push(`${name}: ${e.message.split('\n')[0]}`);
      })
      .catch((e) => {
        failure ??= e;
      })
      .finally(() => {
        if (mine === life) busy--;
      });
  };
  // The process dies: an open transaction rolls back (SQLite's journal), the dead process's work stops, and a turnOff that
  // had already saved the switch Off leaves its delete to the next run.
  function die() {
    log.push(`process dies (life ${life})`);
    life++;
    dieIn = null;
    if ((raw as unknown as { isTransaction: boolean }).isTransaction) raw.exec('ROLLBACK');
    gates.length = 0;
    pausesToCheck.length = 0;
    busy = 0;
    workers = 0;
    for (const app of turningOff) if (!switches.has(app)) pendingWipe.add(app);
    turningOff.clear();
    restartDue = true;
  }
  let restartDue = false;
  // A new process opens the same database and, with none of its workers running, recovers every 'running' job.
  async function restart() {
    restartDue = false;
    counts.deaths++;
    const mine = life;
    db = serialPort(rawFor(mine));
    lib = await Library.open(db, deps);
    kn = await openKnowledge(mine);
    sync = new SourceSync(kn, providersFor(mine), store);
    await kn.recover(0);
  }
  let failure: unknown = null;
  async function settle() {
    for (let quiet = 0, seen = -1; quiet < 3; ) {
      await new Promise((res) => setImmediate(res));
      quiet = activity === seen ? quiet + 1 : 0;
      seen = activity;
    }
    if (failure) throw failure;
  }

  const items = () => q('SELECT id, kind FROM items').map((x) => ({ id: x.id as string, kind: x.kind as string }));
  const own = () => items().filter((x) => !q('SELECT 1 FROM item_sources WHERE item_id = ?', x.id).length);

  function release(i: number) {
    const g = gates.splice(i, 1)[0]!;
    counts.calls++;
    const roll = r.int(100);
    const kind = r.pick(KINDS);
    log.push(`release ${g.kind}${g.job ? ` (${g.job.itemId})` : ''}: ${g.kind === 'provider' ? (roll < 85 ? 'ok' : 'error') : roll < 65 ? 'ok' : roll < 95 ? kind : 'plain error'}`);
    if (g.kind === 'provider') return roll < 85 ? g.ok() : g.fail(new Error('timed out'));
    if (roll < 65) return g.ok();
    if (roll >= 95) return g.fail(new Error('socket hang up'));
    if (g.job && PAUSING.includes(kind)) pausesToCheck.push({ ...g.job, kind });
    g.fail(new AiError(kind, `fake ${kind}`));
  }
  const pausesToCheck: { itemId: string; gen: number; attempts: number; pauses: number; kind: AiErrorKind }[] = [];

  function check() {
    const out = excluded();
    const count = (sql: string, ...p: SqlValue[]) => q(sql, ...p).length;
    for (const id of out) {
      for (const t of ['kn_jobs', 'kn_chunks', 'kn_minutes']) if (count(`SELECT 1 FROM ${t} WHERE item_id = ?`, id)) fail(`kept-out item ${id} still has ${t}`);
      if (count('SELECT 1 FROM kn_nodes WHERE item_id = ?', id) || count('SELECT 1 FROM kn_edges WHERE item_id = ?', id)) fail(`kept-out item ${id} still has graph`);
    }
    if (count("SELECT 1 FROM kn_nodes n JOIN item_sources s ON s.item_id = n.item_id") || count('SELECT 1 FROM kn_edges e JOIN item_sources s ON s.item_id = e.item_id')) fail('a source item has graph');
    if (count("SELECT 1 FROM kn_jobs j JOIN item_sources s ON s.item_id = j.item_id WHERE j.stage = 'graph' OR j.embed_only = 0")) fail('a source item is queued for the graph');
    for (const t of ['kn_jobs', 'kn_chunks', 'kn_segments', 'kn_minutes', 'item_sources']) {
      if (count(`SELECT 1 FROM ${t} WHERE item_id NOT IN (SELECT id FROM items)`)) fail(`${t} has rows of a deleted item`);
    }
    if (count('SELECT app, source_id FROM item_sources GROUP BY app, source_id HAVING COUNT(*) > 1')) fail('a source row was copied twice');
    if (count('SELECT 1 FROM items_fts WHERE rowid NOT IN (SELECT rid FROM items)') || count('SELECT 1 FROM items WHERE rid NOT IN (SELECT rowid FROM items_fts)')) fail('search rows and items disagree');
    for (const j of q('SELECT * FROM kn_jobs')) {
      const a = j.attempts as number;
      if (a < 0 || a > MAX_ATTEMPTS || (j.status === 'failed') !== a >= MAX_ATTEMPTS || (j.pauses as number) > MAX_PAUSES) fail(`job ${JSON.stringify(j)} is inconsistent`);
    }
    for (const app of APPS) {
      if (!switchedOff.has(app)) continue;
      if (count('SELECT 1 FROM item_sources WHERE app = ?', app)) fail(`${app} is switched off but items remain`);
      if (count('SELECT 1 FROM kn_meta WHERE key IN (?, ?)', `source_mark:${app}`, `source_rescan:${app}`)) fail(`${app} is switched off but its read mark remains`);
    }
    // A pause leaves the job queued at the attempts it had; an 'unanswered' pause counts toward its five.
    for (const p of pausesToCheck.splice(0)) {
      const j = q('SELECT gen, attempts, pauses, status FROM kn_jobs WHERE item_id = ?', p.itemId)[0];
      if (!j || j.gen !== p.gen) continue; // re-queued, kept out or deleted meanwhile
      const paused = p.kind !== 'unanswered' || p.pauses < MAX_PAUSES;
      if (paused) {
        counts.pauses++;
        if (j.attempts !== p.attempts || j.status !== 'queued') fail(`a ${p.kind} pause of ${p.itemId} used an attempt (${p.attempts} to ${j.attempts}, ${j.status})`);
        if (j.pauses !== p.pauses + (p.kind === 'unanswered' ? 1 : 0)) fail(`a ${p.kind} pause of ${p.itemId} counted ${j.pauses} pauses after ${p.pauses}`);
      } else if (j.attempts !== p.attempts + 1) fail(`the sixth 'unanswered' of ${p.itemId} did not count an attempt`);
    }
  }

  // A run that started with the switch off and finished cleanly has completed any delete a failed switch-off left (a run
  // that started before the switch-off only stops).
  const syncThen = (app: SourceApp, offAtStart: boolean) => (report: unknown) => {
    const rep = report as { status: string };
    if (offAtStart && !switches.has(app) && rep.status === 'disabled' && pendingWipe.has(app)) {
      pendingWipe.delete(app);
      switchedOff.add(app);
    }
  };
  let rowIds = 0;

  for (let step = 0; step < steps; step++) {
    clock += 1000;
    const k = r.int(100);
    const anyOwn = own();
    const target = anyOwn.length ? r.pick(anyOwn) : null;
    if (k < 8) {
      const recording = r.chance(0.35);
      start(recording ? 'add recording' : 'add note', async () => {
        const item = await lib.createItem({ kind: recording ? 'audio' : 'note', title: `item ${ids}` });
        if (recording) recordings.set(item.id, Array.from({ length: 1 + r.int(3) }, (_, i) => `piece ${i} of ⟦n:${item.id}⟧ ${r.int(1e6)} where we talked about the depot, the van, the budget for the month and who drives on which days`));
        else notes.set(item.id, `plans and notes ⟦n:${item.id}⟧ ${r.int(1e6)}`);
        counts.items++;
        await kn.enqueue(item.id);
      });
    } else if (k < 13 && target) {
      start(`edit ${target.id}`, async () => {
        if (target.kind === 'note') notes.set(target.id, `edited ⟦n:${target.id}⟧ ${r.int(1e6)}`);
        await kn.enqueue(target.id);
      });
    } else if (k < 19 && target) {
      counts.excluded++;
      start(`keep out ${target.id}`, () => kn.exclude(target.id));
    } else if (k < 22 && target) {
      start(`take back ${target.id}`, () => kn.include(target.id));
    } else if (k < 25 && target) {
      start(`delete ${target.id}`, () => lib.deleteItem(target.id), (e) => /not found|No item/i.test(e.message));
    } else if (k < 38 && workers < 2) {
      workers++;
      start('worker', () => worker.run({}, () => kn.runNext()).finally(() => workers--));
    } else if (k < 70 && gates.length) {
      release(r.int(gates.length));
    } else if (k < 72) {
      start('recover', () => kn.recover(0));
    } else if (k < 75 && target) {
      start(`retry ${target.id}`, () => kn.retry(target.id));
    } else if (k < 78 && target?.kind === 'audio') {
      counts.minutes++;
      const chat = (system: string, user: string) => gate('chat', [user], () => JSON.stringify({ summary: 'S', decisions: [], actions: [] }));
      start(`minutes ${target.id}`, () => kn.makeMinutes(target.id, chat, { retryDelayMs: 0 }), (e) => e instanceof AiError || /kept out|no longer|transcript|Minutes|minutes|socket/i.test(e.message));
    } else if (k < 81) {
      counts.asks++;
      start('ask', () => kn.ask(r.pick(['what are my plans', 'plans and notes', 'from my messages parcel'])), (e) => e instanceof AiError || /socket/.test(e.message));
    } else if (k < 86) {
      const app = r.pick(APPS);
      counts.syncs++;
      start(`sync ${app}`, () => sync.run(app, { maxNew: 1 + r.int(4) }), () => false, syncThen(app, !switches.has(app)));
    } else if (k < 89) {
      const app = r.pick(APPS);
      rows[app].push({ id: ++rowIds, text: `parcel for ⟦s:${app}:${rowIds}⟧ ${r.int(1e6)}`, at: clock, from: 'Bank' });
      log.push(`${app} gets row ${rowIds}`);
    } else if (k < 91) {
      const app = r.pick(APPS);
      if (rows[app].length) {
        const gone = rows[app].splice(r.int(rows[app].length), 1)[0]!;
        log.push(`${app} deletes row ${gone.id}`);
      }
    } else if (k < 93) {
      const app = r.pick(APPS);
      otherAppOn[app] = !otherAppOn[app];
      log.push(`${app}'s own switch ${otherAppOn[app] ? 'on' : 'off'}`);
    } else if (k < 95) {
      const app = r.pick(APPS);
      switchedOff.delete(app);
      pendingWipe.delete(app);
      start(`turn on ${app}`, () => sync.turnOn(app));
    } else if (k < 98) {
      const app = r.pick(APPS);
      const breakIt = r.chance(0.4);
      if (breakIt) failOn = r.pick([/DELETE FROM items WHERE id IN/, /DELETE FROM kn_nodes WHERE type = 'concept'/, /DELETE FROM kn_meta WHERE key IN/]);
      counts.wipes++;
      turningOff.add(app);
      start(
        `turn off ${app}${breakIt ? ` (failing ${failOn})` : ''}`,
        () => sync.turnOff(app).finally(() => turningOff.delete(app)),
        (e) => {
          if (!/disk I\/O/.test(e.message)) return false;
          counts.failedWipes++;
          pendingWipe.add(app);
          return true;
        },
        () => {
          pendingWipe.delete(app);
          switchedOff.add(app);
        },
      );
    } else if (deaths && r.chance(0.6)) {
      // The process dies now, or at one of the next statements (inside whatever runs then).
      if (r.chance(0.3)) die();
      else dieIn = 1 + r.int(25);
    } else {
      start('cold start', () => kn.recover(0));
    }
    await settle();
    failOn = null;
    if (restartDue) {
      await settle();
      await restart();
    }
    check();
  }
  dieIn = null;
  // Wind down: every gate answers well until nothing waits, then the queue drains; then each switched-off app is synced once.
  for (let n = 0; n < 5000 && (gates.length || busy); n++) {
    if (gates.length) {
      gates.shift()!.ok();
      counts.calls++;
    } else if (workers < 1) {
      workers++;
      start('worker', () => worker.run({}, () => kn.runNext()).finally(() => workers--));
    } else if (busy) {
      // what is left waits on nothing this process can answer
    }
    await settle();
    check();
  }
  for (let n = 0; n < 5000; n++) {
    const next = kn.runNext();
    await settle();
    while (gates.length) {
      gates.shift()!.ok();
      await settle();
    }
    if ((await next) === 'idle') break;
  }
  check();
  const left = q("SELECT item_id, stage, status FROM kn_jobs WHERE status NOT IN ('done', 'failed')");
  if (left.length) fail(`jobs left in the queue: ${JSON.stringify(left)}`);
  if (busy || gates.length) fail('something never finished');
  return counts;
}

test('the knowledge queue and Ask my life sources keep their rules when the process dies at any statement (Wave 23)', async () => {
  const total: Record<string, number> = {};
  for (let seed = 1001; seed <= 1100; seed++) {
    const c = await run(seed, 400, true);
    for (const [k, v] of Object.entries(c)) total[k] = (total[k] ?? 0) + v;
  }
  console.log(JSON.stringify(total));
  for (const k of ['items', 'calls', 'pauses', 'excluded', 'wipes', 'minutes', 'asks', 'syncs', 'deaths']) assert.ok(total[k]! > 20, `only ${total[k]} ${k}: ${JSON.stringify(total)}`);
});

test('the knowledge queue and Ask my life sources under random actions keep kept-out and switched-off text in, and pauses free', async () => {
  const total: Record<string, number> = {};
  for (let seed = 1; seed <= 60; seed++) {
    const c = await run(seed, 220);
    for (const [k, v] of Object.entries(c)) total[k] = (total[k] ?? 0) + v;
  }
  console.log(JSON.stringify(total));
  for (const k of ['items', 'calls', 'pauses', 'excluded', 'wipes', 'failedWipes', 'minutes', 'asks', 'syncs']) assert.ok(total[k]! > 20, `only ${total[k]} ${k}: ${JSON.stringify(total)}`);
});
