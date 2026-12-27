import test from 'node:test';
import assert from 'node:assert/strict';

import {
  FAIL_FADE_MS,
  OK_FADE_MS,
  REMEMBERED_RELAYS,
  adjustedScore,
  rankWithHistory,
  recordRelayFailure,
  recordRelayOk,
  rememberedIds,
  listIsStale,
  FUTURE_STAMP_SLACK_MS,
  shouldRefreshList,
  type RelayHistoryEntry,
} from '../relay-memory.ts';
import { computeFitnessScore } from '../fitness.ts';
import { createVpnNode, type VpnNode } from '../vpn-node.ts';

const NOW = 1_800_000_000_000;
const DAY = 24 * 60 * 60 * 1000;

function relay(n: number, fitness: number): VpnNode {
  const base = createVpnNode({
    hostName: `r${n}`, ip: `203.0.113.${n}`, port: 443, transportProto: 'tcp', score: 0, pingMs: 50,
    speedBps: 1, countryLong: 'T', countryShort: 'TS', numSessions: 0, uptimeMs: 1000, operatorName: 'x', ovpnConfigRaw: '',
  });
  return { ...base, fitnessScore: fitness };
}

const entry = (id: string, over: Partial<RelayHistoryEntry> = {}): RelayHistoryEntry => ({
  id, lastOkMs: null, fails: 0, lastFailMs: null, lastRttMs: null, ...over,
});

test('with no history the order and scores are unchanged', () => {
  const nodes = [relay(1, 30), relay(2, 50), relay(3, 40)];
  assert.deepEqual(rankWithHistory(nodes, [], NOW).map((n) => n.hostName), ['r2', 'r3', 'r1']);
  assert.equal(adjustedScore(nodes[0]!, undefined, NOW), 30);
});

test('a relay that worked recently moves ahead of a slightly better unknown one', () => {
  const a = relay(1, 40);
  const b = relay(2, 50);
  const ranked = rankWithHistory([a, b], [entry(a.id, { lastOkMs: NOW - 1000 })], NOW);
  assert.equal(ranked[0], a);
});

test('the bonus fades out after two weeks', () => {
  const a = relay(1, 40);
  const fresh = adjustedScore(a, entry(a.id, { lastOkMs: NOW }), NOW);
  const half = adjustedScore(a, entry(a.id, { lastOkMs: NOW - OK_FADE_MS / 2 }), NOW);
  const old = adjustedScore(a, entry(a.id, { lastOkMs: NOW - OK_FADE_MS }), NOW);
  assert.ok(fresh > half && half > old);
  assert.equal(old, 40);
});

test('repeated failures demote harder than one, and the penalty fades after three days', () => {
  const a = relay(1, 100);
  const one = adjustedScore(a, entry(a.id, { fails: 1, lastFailMs: NOW }), NOW);
  const three = adjustedScore(a, entry(a.id, { fails: 3, lastFailMs: NOW }), NOW);
  const faded = adjustedScore(a, entry(a.id, { fails: 3, lastFailMs: NOW - FAIL_FADE_MS }), NOW);
  assert.ok(three < one && one < 100);
  assert.equal(faded, 100);
  const b = relay(2, 60);
  assert.equal(rankWithHistory([a, b], [entry(a.id, { fails: 5, lastFailMs: NOW })], NOW)[0], b);
});

test('the failure penalty stops growing at five failures', () => {
  const a = relay(1, 100);
  const five = adjustedScore(a, entry(a.id, { fails: 5, lastFailMs: NOW }), NOW);
  const nine = adjustedScore(a, entry(a.id, { fails: 9, lastFailMs: NOW }), NOW);
  assert.equal(five, nine);
});

test('equal adjusted scores keep their order, and the input is not mutated', () => {
  const nodes = [relay(1, 10), relay(2, 10), relay(3, 10)];
  const copy = [...nodes];
  assert.deepEqual(rankWithHistory(nodes, [], NOW), copy);
  assert.deepEqual(nodes, copy);
});

test('a success clears the failures and keeps the last round trip when none is given', () => {
  const failed = recordRelayFailure(recordRelayFailure(undefined, 'a', NOW - 5), 'a', NOW - 4);
  assert.equal(failed.fails, 2);
  const withRtt = recordRelayOk(failed, 'a', 80, NOW);
  assert.deepEqual(withRtt, { id: 'a', lastOkMs: NOW, fails: 0, lastFailMs: null, lastRttMs: 80 });
  assert.equal(recordRelayOk(withRtt, 'a', null, NOW + 1).lastRttMs, 80);
});

test('a failure keeps the last success', () => {
  const ok = recordRelayOk(undefined, 'a', 40, NOW - 100);
  const failed = recordRelayFailure(ok, 'a', NOW);
  assert.equal(failed.lastOkMs, NOW - 100);
  assert.equal(failed.fails, 1);
});

test('only the ten most recent successes are remembered, newest first', () => {
  const history = Array.from({ length: 14 }, (_, i) => entry(`id${i}`, { lastOkMs: NOW - i * DAY }));
  history.push(entry('never', { fails: 3, lastFailMs: NOW }));
  const ids = rememberedIds(history);
  assert.equal(ids.length, REMEMBERED_RELAYS);
  assert.equal(ids[0], 'id0');
  assert.ok(!ids.includes('never'));
  assert.deepEqual(rememberedIds(history, 2), ['id0', 'id1']);
});

test('refresh: manual always goes, automatic never goes on a metered network', () => {
  const stale = { lastFetchedAtMs: null, nowMs: NOW, staleAfterMs: 3_600_000 };
  assert.equal(shouldRefreshList({ ...stale, metered: true, manual: true }), true);
  assert.equal(shouldRefreshList({ ...stale, metered: true, manual: false }), false);
  assert.equal(shouldRefreshList({ ...stale, metered: false, manual: false }), true);
});

test('refresh: an unknown network behaves as before, and a fresh cache is not refetched', () => {
  assert.equal(shouldRefreshList({ lastFetchedAtMs: null, nowMs: NOW, staleAfterMs: 1000, metered: null, manual: false }), true);
  assert.equal(shouldRefreshList({ lastFetchedAtMs: NOW - 500, nowMs: NOW, staleAfterMs: 1000, metered: false, manual: false }), false);
  assert.equal(shouldRefreshList({ lastFetchedAtMs: NOW - 1000, nowMs: NOW, staleAfterMs: 1000, metered: null, manual: false }), true);
});

test('refresh: a list stamped in the future (the clock was set back) counts as stale', () => {
  const HOUR = 3_600_000;
  // Fetched while the clock read a day ahead; without this the cache would look fresh until the clock caught up.
  assert.equal(shouldRefreshList({ lastFetchedAtMs: NOW + DAY, nowMs: NOW, staleAfterMs: HOUR, metered: false, manual: false }), true);
  assert.equal(listIsStale(NOW + DAY, NOW, HOUR), true);
  // A small correction (under a minute) right after a fetch does not force a refetch.
  assert.equal(listIsStale(NOW + 30_000, NOW, HOUR), false);
  assert.equal(listIsStale(NOW - HOUR + 1, NOW, HOUR), false);
  assert.equal(listIsStale(NOW - HOUR, NOW, HOUR), true);
  assert.equal(listIsStale(null, NOW, HOUR), true);
});

test('history stamped ahead of the clock (the clock was set back since) counts for nothing, like a list stamped in the future', () => {
  const node = relay(1, 30);
  const ahead = NOW + 400 * DAY;
  assert.equal(adjustedScore(node, entry(node.id, { lastOkMs: ahead }), NOW), 30);
  assert.equal(adjustedScore(node, entry(node.id, { fails: 5, lastFailMs: ahead }), NOW), 30);
  // A relay that missed the probe does not count as answered on a success the clock has not reached.
  const answered = { ...relay(2, 10), measuredRttMs: 40 };
  const silent = { ...relay(3, 90), measuredRttMs: null };
  assert.deepEqual(rankWithHistory([silent, answered], [entry(silent.id, { lastOkMs: ahead })], NOW).map((n) => n.hostName), ['r2', 'r3']);
  // Up to a minute ahead is a small clock correction: the stamp counts in full.
  assert.equal(adjustedScore(node, entry(node.id, { lastOkMs: NOW + FUTURE_STAMP_SLACK_MS }), NOW), 30 + 15);
});

// Made-up relays: a near one with a modest line and a far one with a huge advertised line.
const placed = (n: number, countryShort: string, rttMs: number, speedMbps: number): VpnNode => {
  const node = { ...relay(n, 0), countryShort, speedBps: speedMbps * 1_000_000, uptimeMs: 86_400_000, measuredRttMs: rttMs };
  return { ...node, fitnessScore: computeFitnessScore(node) };
};

test('a huge advertised line speed does not lift a slow relay over one that answers fast', () => {
  const near = placed(1, 'IN', 90, 20);
  const far = placed(2, 'US', 400, 900);
  assert.equal(rankWithHistory([far, near], [], NOW)[0], near);
});

test('of two relays that reply alike, the one in a nearer country goes first', () => {
  const far = placed(1, 'US', 200, 40);
  const near = placed(2, 'AE', 200, 30);
  assert.deepEqual(rankWithHistory([far, near], [], NOW, 5).map((n) => n.hostName), ['r2', 'r1']);
  // Across the date line is near, not a day away.
  const overTheLine = placed(3, 'NZ', 200, 30);
  assert.equal(rankWithHistory([placed(4, 'DE', 200, 30), overTheLine], [], NOW, -11)[0], overTheLine);
  // Without the phone's time zone the distance counts for nothing.
  assert.equal(rankWithHistory([far, near], [], NOW)[0], far);
});

test('a near, fast relay that keeps failing still loses to a far, slow one', () => {
  const near = placed(1, 'IN', 40, 50);
  const far = placed(2, 'US', 450, 5);
  const once = entry(near.id, { fails: 1, lastFailMs: NOW });
  const twice = entry(near.id, { fails: 2, lastFailMs: NOW });
  assert.equal(rankWithHistory([far, near], [once], NOW, 5)[0], near);
  assert.equal(rankWithHistory([far, near], [twice], NOW, 5)[0], far);
  assert.equal(rankWithHistory([far, near], [{ ...twice, lastFailMs: NOW - FAIL_FADE_MS }], NOW, 5)[0], near);
});
