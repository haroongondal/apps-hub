// Wave 20 state machine: TunnelWall's relay choice over a session. Random VPN Gate lists come and go, the prober meets
// relays that answer late or never, auto-select passes fail over through the ranked list, tunnels drop, and the clock
// moves (forwards, and sometimes back). After every step the prober, the history ranking, the failover pass and the
// relay memory are checked against what they promise. A failure prints the seed and the last steps.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { connectRankedRelay, type RelayAttempt } from '../best-relay.ts';
import { computeFitnessScore } from '../fitness.ts';
import { LatencyProber, type TcpProbeFn } from '../latency-prober.ts';
import {
  FAIL_FADE_MS,
  FUTURE_STAMP_SLACK_MS,
  KEEPS_FAILING_FAILS,
  OK_FADE_MS,
  REMEMBERED_RELAYS,
  adjustedScore,
  listIsStale,
  rankWithHistory,
  recordRelayFailure,
  recordRelayOk,
  rememberedIds,
  shouldRefreshList,
  type RelayHistoryEntry,
} from '../relay-memory.ts';
import type { VpnNode } from '../vpn-node.ts';
import { VpnGateService } from '../vpngate-service.ts';
import { parseVpnGateCsvRow } from '../vpngate.ts';
import { HEADER_LINE, csvRow, ovpnConfig } from './fixtures.ts';

function rng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    int: (n: number) => Math.floor(next() * n),
    chance: (p: number) => next() < p,
    pick<T>(xs: readonly T[]): T {
      return xs[Math.floor(next() * xs.length)];
    },
  };
}
type Rng = ReturnType<typeof rng>;

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const MAX_ATTEMPTS = 6; // apps/open_tunnel_vpn/src/tunnel/relay-failover.ts

interface Hidden {
  rtt: number | null; // what a probe of this relay answers
  connect: RelayAttempt | 'throws';
}

// The relays come in as VPN Gate rows, so every node in the session went through the parser.
function pool(r: Rng): { rows: string[]; nodes: VpnNode[]; hidden: Map<string, Hidden> } {
  const rows: string[] = [];
  const nodes: VpnNode[] = [];
  const hidden = new Map<string, Hidden>();
  for (let i = 0; i < 24; i++) {
    const row = csvRow({
      host: `vpn${i}`,
      ip: r.chance(0.15) ? `2001:db8::${i + 1}` : `198.51.100.${i + 1}`,
      ping: r.pick([0, 3, 12, 40, 180, 900]),
      speedBps: r.pick([0, 1_000_000, 80_000_000, 900_000_000]),
      sessions: r.int(400),
      uptimeSec: r.pick([0, 60, 86_400, 9e9, -5]),
      message: r.pick(['', 'a, b, c', 'سلام, دنیا']),
      ovpnConfig: ovpnConfig({ port: r.pick([443, 1194, 995, 1698]), proto: r.pick(['tcp', 'udp']), legacyDirectives: r.chance(0.3) ? ['writepid /data/x', 'cipher AES-128-CBC'] : [] }),
    });
    const node = parseVpnGateCsvRow(row);
    assert.ok(node, `fixture row ${i} did not parse`);
    rows.push(row);
    nodes.push(node);
    hidden.set(node.id, { rtt: r.chance(0.6) ? 5 + r.int(400) : null, connect: 'failed' });
  }
  return { rows, nodes, hidden };
}

const JUNK_ROWS = ['', '*', '#HostName,IP', 'x,y,z', 'h,not-an-ip,1,2,3,J,JP,1,1,1,1,x,op,,Y2xpZW50', ',', 'h,10.0.0.1,1,2,3,J,JP,1,1,1,1,x,op,,!!!'];

// The body as the fetcher streams it: random line breaks and chunk boundaries anywhere, a multibyte character included.
function body(r: Rng, lines: readonly string[]): Uint8Array[] {
  const bytes = new TextEncoder().encode(lines.map((l) => l + r.pick(['\n', '\r\n', '\r'])).join(''));
  const chunks: Uint8Array[] = [];
  for (let at = 0; at < bytes.length; ) {
    const size = r.chance(0.2) ? 1 + r.int(3) : 1 + r.int(4096);
    chunks.push(bytes.subarray(at, at + size));
    at += size;
  }
  return chunks;
}

test('relay choice over a session: lists churn, relays fail and drop, the clock moves', async () => {
  for (let seed = 1; seed <= 300; seed++) {
    const r = rng(seed * 6007);
    const { rows: allRows, nodes: all, hidden } = pool(r);
    const log: string[] = [];
    const fail = (msg: string): never => assert.fail(`seed ${seed}: ${msg}\nlast steps:\n${log.slice(-14).join('\n')}`);
    // The wall clock can be set back; `real` is the time that really passed, which the fade spans are measured in.
    let now = 1_800_000_000_000;
    let real = 0;
    // Per relay and per stamp ('ok' or 'fail'): the real time it was written, and how far the clock was set back since.
    const writtenAt = new Map<string, number>();
    const setBackSince = new Map<string, number>();
    const history = new Map<string, RelayHistoryEntry>();
    const failedIds = new Set<string>();
    let list: VpnNode[] = [];
    let connected = null as VpnNode | null; // set inside pass(), which TS cannot see
    let lastFetchedAtMs: number | null = null;

    const fetchList = async () => {
      // VPN Gate's list churns; a body can repeat a row and carries junk lines; the cache keeps one row per id.
      const picked = allRows.map((row, i) => ({ row, node: all[i] })).filter(() => r.chance(0.6));
      if (r.chance(0.2) && picked.length) picked.push(r.pick(picked));
      const lines = ['*vpn_servers', HEADER_LINE];
      for (const p of picked) {
        if (r.chance(0.15)) lines.push(r.pick(JUNK_ROWS));
        lines.push(p.row);
      }
      lines.push('', '*');
      const chunks = body(r, lines);
      const service = new VpnGateService({
        sources: ['https://vpngate.invalid/api/iphone/'],
        fetcher: async () => (async function* () {
          for (const c of chunks) yield c;
        })(),
      });
      let fetched: VpnNode[];
      try {
        fetched = await service.fetchNodes();
      } catch (e) {
        if (picked.length) fail(`a body with ${picked.length} good rows failed: ${e instanceof Error ? e.message : e}`);
        log.push('fetch: no rows, the cache stays');
        return;
      }
      // Ingestion: exactly the good rows, in order, each parsed as on its own, however the body was cut.
      if (fetched.length !== picked.length) fail(`fetched ${fetched.length} relays from ${picked.length} good rows`);
      fetched.forEach((n, i) => {
        if (JSON.stringify(n) !== JSON.stringify(picked[i].node)) fail(`row ${i} parsed differently when streamed: ${n.hostName}`);
      });
      const byId = new Map<string, VpnNode>();
      for (const n of fetched) byId.set(n.id, n);
      list = [...byId.values()];
      lastFetchedAtMs = now;
      for (const h of hidden.values()) {
        if (r.chance(0.3)) h.rtt = r.chance(0.6) ? 5 + r.int(400) : null;
      }
      log.push(`fetch ${list.length} relays`);
    };

    const recordFailure = (node: VpnNode) => {
      const before = history.get(node.id);
      const next = recordRelayFailure(before, node.id, now);
      if (next.fails !== (before?.fails ?? 0) + 1 || next.lastOkMs !== (before?.lastOkMs ?? null)) fail(`recordRelayFailure lost count or success: ${JSON.stringify([before, next])}`);
      history.set(node.id, next);
      writtenAt.set(`fail:${node.id}`, real);
      setBackSince.set(`fail:${node.id}`, 0);
      failedIds.add(node.id);
    };

    const pass = async () => {
      // The prober: each relay probed once, never more than `concurrency` at a time, answered relays first by fitness.
      const concurrency = r.pick([1, 2, 8, 64]);
      let inFlight = 0;
      let peak = 0;
      const probed = new Map<string, number>();
      const probe: TcpProbeFn = async (ip, port) => {
        const node = list.find((n) => n.ip === ip && n.port === port);
        if (!node) fail(`probed ${ip}:${port}, which is not in the list`);
        probed.set(node!.id, (probed.get(node!.id) ?? 0) + 1);
        inFlight++;
        peak = Math.max(peak, inFlight);
        for (let i = r.int(4); i > 0; i--) await new Promise((ok) => setImmediate(ok));
        inFlight--;
        return hidden.get(node!.id)!.rtt;
      };
      const before = JSON.stringify(list);
      const scored = await new LatencyProber(probe).probeAndScoreNodes(list, { concurrency });
      if (JSON.stringify(list) !== before) fail('the prober changed its input');
      if (peak > Math.max(1, Math.min(concurrency, list.length))) fail(`${peak} probes at once with concurrency ${concurrency}`);
      for (const n of list) if (probed.get(n.id) !== 1) fail(`relay ${n.hostName} probed ${probed.get(n.id) ?? 0} times`);
      if (scored.map((n) => n.id).sort().join() !== list.map((n) => n.id).sort().join()) fail('the prober lost or added relays');
      for (let i = 0; i < scored.length; i++) {
        const n = scored[i];
        if (n.measuredRttMs !== hidden.get(n.id)!.rtt) fail(`${n.hostName} carries ${n.measuredRttMs}, the probe said ${hidden.get(n.id)!.rtt}`);
        if (!Number.isFinite(n.fitnessScore) || n.fitnessScore !== computeFitnessScore(n)) fail(`${n.hostName} has fitness ${n.fitnessScore}`);
        const prev = scored[i - 1];
        if (prev && prev.measuredRttMs === null && n.measuredRttMs !== null) fail('a silent relay ranks above one that answered');
        if (prev && (prev.measuredRttMs === null) === (n.measuredRttMs === null) && prev.fitnessScore < n.fitnessScore) fail('the prober order is not by fitness');
      }

      // The history ranking: the same relays, answered (or connected within the fade) first, then by adjusted score, ties in order.
      const entries = [...history.values()];
      const ranked = rankWithHistory(scored, entries, now);
      if (ranked.map((n) => n.id).sort().join() !== scored.map((n) => n.id).sort().join()) fail('ranking lost or added relays');
      const counts = (n: VpnNode) => {
        const e = history.get(n.id);
        return n.measuredRttMs !== null || (e?.lastOkMs != null && now - e.lastOkMs < OK_FADE_MS && now - e.lastOkMs >= -FUTURE_STAMP_SLACK_MS) ? 1 : 0;
      };
      const failing = (n: VpnNode) => {
        const e = history.get(n.id);
        return e !== undefined && e.fails >= KEEPS_FAILING_FAILS && adjustedScore(n, { ...e, lastOkMs: null }, now) < n.fitnessScore;
      };
      for (let i = 1; i < ranked.length; i++) {
        const a = ranked[i - 1];
        const b = ranked[i];
        const sa = adjustedScore(a, history.get(a.id), now);
        const sb = adjustedScore(b, history.get(b.id), now);
        if (!Number.isFinite(sa)) fail(`adjusted score of ${a.hostName} is ${sa}`);
        if (counts(a) < counts(b)) fail(`${a.hostName} (silent, no recent success) ranks above ${b.hostName}`);
        if (counts(a) === counts(b) && failing(a) && !failing(b)) fail(`${a.hostName} keeps failing and ranks above ${b.hostName}`);
        if (counts(a) === counts(b) && failing(a) !== failing(b)) continue;
        if (counts(a) === counts(b) && sa < sb) fail(`${a.hostName} ${sa} ranks above ${b.hostName} ${sb}`);
        if (counts(a) === counts(b) && sa === sb && scored.indexOf(a) > scored.indexOf(b)) fail('a tie changed order');
      }
      // What history may still say: nothing outlasts its fade span in time that really passed, plus however far the clock
      // was set back since (which no clock reading can see); and a stamp the clock has not reached yet (written while it
      // ran ahead) counts for nothing, as listIsStale treats a list stamped in the future.
      for (const n of ranked) {
        const e = history.get(n.id);
        if (!e) continue;
        const score = adjustedScore(n, e, now);
        for (const [kind, stamp, span, without] of [
          ['ok', e.lastOkMs, OK_FADE_MS, { ...e, lastOkMs: null }],
          ['fail', e.fails > 0 ? e.lastFailMs : null, FAIL_FADE_MS, { ...e, lastFailMs: null }],
        ] as const) {
          if (stamp === null || adjustedScore(n, without, now) === score) continue;
          const age = real - writtenAt.get(`${kind}:${n.id}`)!;
          if (age > span + setBackSince.get(`${kind}:${n.id}`)! + MIN) fail(`${n.hostName}'s ${kind} (${JSON.stringify(e)}) still moves its score ${age / DAY} days after it was written, clock at ${now}`);
        }
        if (e.lastOkMs !== null && e.lastOkMs > now + MIN && adjustedScore(n, { ...e, lastOkMs: null }, now) !== score) fail(`${n.hostName}'s success stamped ${(e.lastOkMs - now) / DAY} days ahead of the clock still lifts it`);
        if (e.lastFailMs !== null && e.lastFailMs > now + MIN && adjustedScore(n, { ...e, lastFailMs: null }, now) !== score) fail(`${n.hostName}'s failure stamped ${(e.lastFailMs - now) / DAY} days ahead of the clock still sinks it`);
      }

      // The failover pass: the first MAX_ATTEMPTS relays not failed this session, in ranked order, until one connects or the owner stops it.
      const expected = ranked.filter((n) => !failedIds.has(n.id)).slice(0, MAX_ATTEMPTS);
      const tried: VpnNode[] = [];
      const result = await connectRankedRelay(ranked, {
        failedIds,
        maxAttempts: MAX_ATTEMPTS,
        tryConnect: async (node) => {
          tried.push(node);
          for (let i = r.int(3); i > 0; i--) await new Promise((ok) => setImmediate(ok));
          const h = hidden.get(node.id)!;
          h.connect = r.pick<RelayAttempt | 'throws'>(['failed', 'failed', 'connected', 'throws', 'cancelled']);
          if (h.connect === 'throws') throw new Error('relay is gone from the cache');
          return h.connect;
        },
      });
      for (const n of tried) if (failedIds.has(n.id)) fail(`${n.hostName} failed earlier this session but was tried again`);
      if (tried.map((n) => n.id).join() !== expected.slice(0, tried.length).map((n) => n.id).join()) fail('the pass did not follow the ranked order');
      const last = tried[tried.length - 1];
      const lastWas = last ? hidden.get(last.id)!.connect : null;
      if (expected.length === 0) {
        if (result.outcome !== 'none-left' || tried.length) fail(`nothing to try, yet ${result.outcome}`);
      } else if (result.outcome === 'connected') {
        if (lastWas !== 'connected' || result.node.id !== last.id || result.attempts !== tried.length) fail('connected to the wrong relay');
      } else if (result.outcome === 'cancelled') {
        if (lastWas !== 'cancelled' || result.attempts !== tried.length) fail('a cancel that was not the owner\'s');
      } else if (result.outcome === 'all-failed') {
        if (tried.length !== expected.length || tried.some((n) => !['failed', 'throws'].includes(hidden.get(n.id)!.connect))) fail('all-failed while a relay was left or connected');
      } else fail(`outcome ${result.outcome} with ${expected.length} to try`);
      if (tried.length > MAX_ATTEMPTS) fail(`${tried.length} attempts`);
      // The app records each failed attempt (the tunnel's error state), and the relay it connected.
      for (const n of tried) if (['failed', 'throws'].includes(hidden.get(n.id)!.connect)) recordFailure(n);
      if (result.outcome === 'connected') {
        connected = result.node;
        const next = recordRelayOk(history.get(connected.id), connected.id, connected.measuredRttMs, now);
        if (next.fails !== 0 || next.lastOkMs !== now) fail('a success did not clear the failures');
        history.set(connected.id, next);
        writtenAt.set(`ok:${connected.id}`, real);
        setBackSince.set(`ok:${connected.id}`, 0);
        writtenAt.delete(`fail:${connected.id}`); // a success clears the failures
      }
      log.push(`pass ${result.outcome} tried ${tried.map((n) => `${n.hostName}:${hidden.get(n.id)!.connect}`).join(',')}`);
    };

    try {
      await fetchList();
      for (let step = 0; step < 40; step++) {
        const op = r.int(10);
        if (op <= 2) {
          await pass();
        } else if (op === 3) {
          await fetchList();
        } else if (op === 4 && connected) {
          // The tunnel drops: the relay is benched for the session and the app fails over on a fresh list.
          log.push(`drop ${connected.hostName}`);
          recordFailure(connected);
          connected = null;
          if (shouldRefreshList({ lastFetchedAtMs, nowMs: now, staleAfterMs: 6 * HOUR, metered: r.chance(0.3), manual: false })) await fetchList();
          await pass();
        } else if (op === 5) {
          const by = r.pick([MIN, HOUR, DAY, 3 * DAY, 10 * DAY]);
          now += by;
          real += by;
          log.push(`clock +${by / HOUR} h`);
        } else if (op === 6) {
          // The owner (or a dead clock battery) sets the clock back; time itself keeps going.
          const back = r.pick([HOUR, 2 * DAY, 30 * DAY, 400 * DAY]);
          now -= back;
          real += MIN;
          for (const id of setBackSince.keys()) setBackSince.set(id, setBackSince.get(id)! + back);
          log.push(`clock set back ${back / DAY} days`);
        } else if (op === 7) {
          // A new session: the benched set is in memory only.
          failedIds.clear();
          connected = null;
          log.push('app restarted');
        } else if (op === 8) {
          const metered = r.pick([true, false, null]);
          const manual = r.chance(0.3);
          const go = shouldRefreshList({ lastFetchedAtMs, nowMs: now, staleAfterMs: 6 * HOUR, metered, manual });
          if (manual && !go) fail('a manual refresh did not go');
          if (!manual && metered === true && go) fail('an automatic refresh went on a metered network');
          if (!manual && metered !== true && go !== listIsStale(lastFetchedAtMs, now, 6 * HOUR)) fail('an automatic refresh ignored the list age');
          if (go) await fetchList();
        } else {
          const ids = rememberedIds([...history.values()]);
          const okTimes = ids.map((id) => history.get(id)!.lastOkMs as number);
          if (ids.length > REMEMBERED_RELAYS || okTimes.some((t, i) => i > 0 && t > okTimes[i - 1])) fail(`remembered ${ids.length}, not newest first`);
          if (ids.length < Math.min(REMEMBERED_RELAYS, [...history.values()].filter((e) => e.lastOkMs !== null).length)) fail('a relay that connected was forgotten early');
        }
      }
    } catch (e) {
      if (e instanceof assert.AssertionError && e.message.startsWith(`seed ${seed}`)) throw e;
      throw new Error(`seed ${seed}: ${e instanceof Error ? e.stack : String(e)}\nlast steps:\n${log.slice(-14).join('\n')}`);
    }
  }
});
