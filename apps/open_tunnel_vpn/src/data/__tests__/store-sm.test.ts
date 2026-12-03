// Wave 23 state machine: TunnelWall's relay memory and node cache on the phone's driver (`expoSqliteDriver`), over a fake
// expo-sqlite database whose every statement is async (as on the phone) and whose transactions are expo's own
// `withTransactionAsync` (BEGIN, the task, COMMIT, ROLLBACK on a throw; not exclusive). Random writes start without waiting
// for each other, as App.tsx fires them (a drop's recordFailure, then a list refresh, then the next relay's recordSuccess),
// reads run between them, and the process dies at any statement (its open transaction rolls back, the new process opens
// the same file). After every step: no write of the living process failed; the history rows are what the writes that
// finished make of them in order (no update lost); only the ten newest successes keep their config; the cached node list
// is the last full list plus the restored relays; and no read throws. A failure prints the seed and the last steps.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';

import { REMEMBERED_RELAYS, createVpnNode, recordRelayFailure, recordRelayOk, type RelayHistoryEntry, type VpnNode } from 'open-tunnel-core';
import { VpnNodeCache } from '../node-cache.ts';
import { RelayHistoryStore } from '../relay-history.ts';
import { expoSqliteDriver, serialTransactions } from '../sqlite-driver.ts';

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

function relay(n: number): VpnNode {
  const base = createVpnNode({
    hostName: `host-${n}`, ip: `198.51.100.${n}`, port: 1000 + n, transportProto: 'udp', score: 1, pingMs: 20,
    speedBps: 1_000_000, countryLong: 'Japan', countryShort: 'JP', numSessions: 1, uptimeMs: 1000,
    operatorName: 'op', ovpnConfigRaw: `client\nremote 198.51.100.${n} 1194\n`,
  });
  return { ...base, fitnessScore: n, measuredRttMs: 20 + n };
}
const RELAYS = Array.from({ length: 24 }, (_, i) => relay(i + 1));

type Row = Record<string, string | number | null>;
const plain = (row: unknown): Row => ({ ...(row as Row) });

async function play(seed: number, steps: number) {
  const r = rng(seed);
  const log: string[] = [];
  const fail = (what: string): never => assert.fail(`seed=${seed}: ${what}\n  ${log.slice(-30).join('\n  ')}`);

  const raw = new DatabaseSync(':memory:');
  let life = 0;
  let dieIn: number | null = null;
  let activity = 0;
  const died = () => new Error('process died');
  function die() {
    log.push(`process dies (life ${life})`);
    life++;
    dieIn = null;
    if ((raw as unknown as { isTransaction: boolean }).isTransaction) raw.exec('ROLLBACK');
  }

  // expo-sqlite's SQLiteDatabase as the driver uses it: each call crosses to native and back (a few turns of the loop), and
  // withTransactionAsync is copied from expo-sqlite 16 (src/SQLiteDatabase.ts).
  function expoDb(mine: number) {
    const cross = async () => {
      for (let i = r.int(4); i > 0; i--) await new Promise((res) => setImmediate(res));
      activity++;
      if (mine !== life) throw died();
      if (dieIn !== null && --dieIn <= 0) {
        die();
        throw died();
      }
    };
    const db = {
      runAsync: async (sql: string, params: (string | number | null)[]) => {
        await cross();
        raw.prepare(sql).run(...params);
      },
      getAllAsync: async (sql: string, params: (string | number | null)[]) => {
        await cross();
        return raw.prepare(sql).all(...params).map(plain);
      },
      getFirstAsync: async (sql: string, params: (string | number | null)[]) => {
        await cross();
        const row = raw.prepare(sql).get(...params);
        return row === undefined ? null : plain(row);
      },
      execAsync: async (sql: string) => {
        await cross();
        raw.exec(sql);
      },
      async withTransactionAsync(task: () => Promise<void>): Promise<void> {
        try {
          await db.execAsync('BEGIN');
          await task();
          await db.execAsync('COMMIT');
        } catch (e) {
          await db.execAsync('ROLLBACK');
          throw e;
        }
      },
    };
    return db;
  }
  const boot = () => {
    const driver = expoSqliteDriver(expoDb(life) as never);
    return { history: new RelayHistoryStore(driver), cache: new VpnNodeCache(driver) };
  };
  let { history, cache } = boot();
  let bootedLife = life;
  await cache.open();
  await history.open();

  // What the writes that finished make of the store, in the order they finished.
  const model = new Map<string, RelayHistoryEntry>();
  let cached = new Set<string>();
  let clock = 1_800_000_000_000;
  let failure: unknown = null;
  let busy = 0;
  const start = (name: string, op: () => Promise<unknown>, done: () => void = () => {}) => {
    const mine = life;
    busy++;
    log.push(name);
    op()
      .then(
        // A write whose COMMIT ran has finished, even if the process died just after.
        () => done(),
        (e: Error) => {
          if (mine !== life || e.message === 'process died') return;
          failure ??= new Error(`seed=${seed}: ${name} failed: ${e.message}\n  ${log.slice(-30).join('\n  ')}`);
        },
      )
      .finally(() => busy--);
  };
  async function settle() {
    for (let quiet = 0, seen = -1; quiet < 4; ) {
      await new Promise((res) => setImmediate(res));
      quiet = activity === seen ? quiet + 1 : 0;
      seen = activity;
    }
    if (failure) throw failure;
  }

  function check() {
    const rows = raw.prepare('SELECT id, last_ok_ms, fails, last_fail_ms, node_json FROM relay_history').all().map(plain);
    if (rows.length !== model.size) fail(`${rows.length} history rows, but ${model.size} relays were recorded`);
    for (const row of rows) {
      const want = model.get(String(row.id));
      if (!want) fail(`a history row for ${row.id}, which no finished write recorded`);
      else if (row.last_ok_ms !== want.lastOkMs || row.fails !== want.fails || row.last_fail_ms !== want.lastFailMs) {
        fail(`relay ${row.id} reads ok=${row.last_ok_ms} fails=${row.fails} lastFail=${row.last_fail_ms}, but its writes make ok=${want.lastOkMs} fails=${want.fails} lastFail=${want.lastFailMs}`);
      }
    }
    const newest = [...model.values()].filter((e) => e.lastOkMs !== null).sort((a, b) => b.lastOkMs! - a.lastOkMs!).slice(0, REMEMBERED_RELAYS).map((e) => e.id).sort();
    const kept = rows.filter((x) => x.node_json !== null).map((x) => String(x.id)).sort();
    if (kept.join() !== newest.join()) fail(`configs kept for ${kept.join()}, but the ten newest successes are ${newest.join()}`);
    const ids = raw.prepare('SELECT id FROM vpn_nodes').all().map((x) => String((x as Row).id)).sort();
    if (ids.join() !== [...cached].sort().join()) fail(`the node cache holds ${ids.join()}, but the finished writes leave ${[...cached].sort().join()}`);
  }

  for (let step = 0; step < steps; step++) {
    const k = r.int(100);
    const node = r.pick(RELAYS);
    const now = ++clock;
    if (k < 30) {
      start(`${node.hostName} fails`, () => history.recordFailure(node.id, node.hostName, now), () => model.set(node.id, recordRelayFailure(model.get(node.id), node.id, now)));
    } else if (k < 55) {
      start(`${node.hostName} connects`, () => history.recordSuccess(node, now), () => model.set(node.id, recordRelayOk(model.get(node.id), node.id, node.measuredRttMs, now)));
    } else if (k < 67) {
      const list = RELAYS.filter(() => r.chance(0.4));
      start(`list refresh (${list.length})`, () => cache.replaceAllNodes(list), () => (cached = new Set(list.map((x) => x.id))));
    } else if (k < 74) {
      const list = RELAYS.filter(() => r.chance(0.15));
      start(`restore ${list.length} remembered`, () => cache.restoreNodes(list), () => list.forEach((x) => cached.add(x.id)));
    } else if (k < 86) {
      const read = r.pick(['loadAll', 'loadRemembered', 'loadNodes'] as const);
      start(read, () => (read === 'loadNodes' ? cache.loadNodes() : read === 'loadAll' ? history.loadAll() : history.loadRemembered()));
    } else if (k < 90) {
      log.push('a moment passes');
      for (let i = r.int(6); i > 0; i--) await new Promise((res) => setImmediate(res));
    } else if (r.chance(0.5)) {
      // The process dies now or at one of the next statements; a new one opens the same file.
      if (r.chance(0.3)) die();
      else dieIn = 1 + r.int(12);
    }
    // Writes overlap: the checks run only once everything started so far has settled.
    if (!r.chance(0.3) && step < steps - 1) continue;
    await settle();
    if (bootedLife !== life) {
      // A new process opens the same file.
      bootedLife = life;
      ({ history, cache } = boot());
    }
    check();
  }
  dieIn = null;
  return { lives: life + 1 };
}

test('the relay memory and node cache keep every finished write when writes overlap and the process dies at any statement', async () => {
  let lives = 0;
  for (let seed = 1; seed <= 300; seed++) lives += (await play(seed, 120)).lives;
  assert.ok(lives > 300, `only ${lives} lives`);
});

test('a transaction that fails does not hold up the ones after it, and none overlaps another', async () => {
  const order: string[] = [];
  let open = 0;
  const tx = serialTransactions(async (fn) => {
    open++;
    if (open > 1) throw new Error('two transactions open at once');
    try {
      await fn();
    } finally {
      open--;
    }
  });
  const slow = (name: string, fails = false) => async () => {
    order.push(`${name} starts`);
    await new Promise((res) => setTimeout(res, 2));
    order.push(`${name} ends`);
    if (fails) throw new Error(`${name} failed`);
  };
  const results = await Promise.allSettled([tx(slow('a', true)), tx(slow('b')), tx(slow('c', true)), tx(slow('d'))]);
  assert.deepEqual(results.map((x) => x.status), ['rejected', 'fulfilled', 'rejected', 'fulfilled']);
  assert.deepEqual(order, ['a starts', 'a ends', 'b starts', 'b ends', 'c starts', 'c ends', 'd starts', 'd ends']);
});
