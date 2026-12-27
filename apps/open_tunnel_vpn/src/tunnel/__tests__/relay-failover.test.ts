/**
 * Relay failover policy tests (node --test): candidate selection (skip
 * failed relays, cap per pass) and the auth-error rule the app shell
 * applies to native failure codes. Pure module, no binding needed.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { connectRankedRelay, createVpnNode, type VpnNode } from 'open-tunnel-core';
import { OPEN_TUNNEL_ERROR_CODES, type VpnStatusListener } from 'open-tunnel-native';
import { MAX_ATTEMPTS, attemptOutcome, attemptRelay, bestRelayFailure, isAuthError, pickRelayCandidates, startUnlessCancelled } from '../relay-failover.ts';
import { createTunnelClient, settled, type VpnTunnelConfig } from '../tunnel-client.ts';

function relay(rank: number): VpnNode {
  return createVpnNode({
    hostName: `relay-${rank}`,
    ip: `203.0.113.${rank}`,
    port: 1194 + rank,
    transportProto: 'udp',
    score: 100 - rank,
    pingMs: 20 + rank,
    speedBps: 1_000_000,
    countryLong: 'Testland',
    countryShort: 'TS',
    numSessions: 0,
    uptimeMs: 0,
    operatorName: 'testsuite',
    // Configless shape: candidate picking happens before any payload fetch.
    ovpnConfigRaw: '',
  });
}

test('candidates skip relays that already failed and keep ranked order', () => {
  const ranked = [relay(1), relay(2), relay(3), relay(4)];
  const failedIds = new Set([ranked[1]!.id, ranked[3]!.id]);
  const picks = pickRelayCandidates(ranked, failedIds, MAX_ATTEMPTS);
  assert.deepEqual(
    picks.map((node) => node.hostName),
    ['relay-1', 'relay-3'],
  );
});

test('candidates cap at maxAttempts (6) per pass', () => {
  assert.equal(MAX_ATTEMPTS, 6, 'the raised failure limit is part of the policy');
  const ranked = Array.from({ length: 10 }, (_, index) => relay(index + 1));
  const picks = pickRelayCandidates(ranked, new Set(), MAX_ATTEMPTS);
  assert.equal(picks.length, 6);
  assert.deepEqual(picks, ranked.slice(0, 6), 'the cap keeps the head of the ranking');
});

test('an empty ranked list yields no candidates', () => {
  assert.deepEqual(pickRelayCandidates([], new Set(), MAX_ATTEMPTS), []);
});

test('isAuthError is true only for the auth-failure code', () => {
  assert.equal(isAuthError(OPEN_TUNNEL_ERROR_CODES.AUTH_FAILED), true);
  assert.equal(isAuthError(OPEN_TUNNEL_ERROR_CODES.SERVICE_START_FAILED), false);
  assert.equal(isAuthError(OPEN_TUNNEL_ERROR_CODES.ENGINE_UNAVAILABLE), false);
  assert.equal(isAuthError(OPEN_TUNNEL_ERROR_CODES.INVALID_CONFIG), false);
  assert.equal(isAuthError(null), false);
});

test('a pass that connected nothing says so in plain words', () => {
  assert.match(bestRelayFailure({ outcome: 'none-left' })!, /already failed/);
  assert.equal(
    bestRelayFailure({ outcome: 'all-failed', attempts: 6 }),
    'None of the 6 best relays connected. Pull down to refresh the list, or choose another country.',
  );
  assert.match(bestRelayFailure({ outcome: 'all-failed', attempts: 1 })!, /^The best relay didn't connect\./);
  assert.equal(bestRelayFailure({ outcome: 'cancelled', attempts: 1 }), null);
  assert.equal(bestRelayFailure({ outcome: 'connected', node: relay(1), attempts: 1 }), null);
});

test('a relay that cannot even start is a failed attempt, so auto-select moves on to the next one', async () => {
  const relays = [relay(1), relay(2), relay(3)];
  const started: string[] = [];
  const result = await connectRankedRelay(relays, {
    failedIds: new Set(),
    maxAttempts: MAX_ATTEMPTS,
    tryConnect: (node) =>
      attemptRelay(
        async () => {
          started.push(node.hostName);
          if (node === relays[0]) throw new Error('This relay is gone from the refreshed list. Pick another server.');
          if (node === relays[1]) throw new Error('The local database is still opening. Try again in a moment.');
        },
        // Nothing was started for the first two, so the tunnel still reads as stopped; only the third reaches connected.
        async () => (started.length === 3 ? 'connected' : 'disconnected'),
      ),
  });
  assert.deepEqual(started, ['relay-1', 'relay-2', 'relay-3']);
  assert.deepEqual(result, { outcome: 'connected', node: relays[2], attempts: 3 });
});

test('only a started tunnel that ends up stopped is the owner cancelling the pass', async () => {
  const relays = [relay(1), relay(2)];
  const result = await connectRankedRelay(relays, {
    failedIds: new Set(),
    maxAttempts: MAX_ATTEMPTS,
    tryConnect: () => attemptRelay(async () => undefined, async () => 'disconnected'),
  });
  assert.deepEqual(result, { outcome: 'cancelled', attempts: 1 });
  assert.equal(attemptOutcome('connected'), 'connected');
  assert.equal(attemptOutcome('error'), 'failed');
  assert.equal(attemptOutcome('disconnected'), 'cancelled');
  assert.equal(attemptOutcome('disconnecting'), 'cancelled');
});

// The pass as App.tsx wires it: a tap on the shield sets the flag and stops the tunnel.
function pass(tries: number) {
  let emit: (state: 'connecting' | 'error' | 'disconnected') => void = () => undefined;
  const calls: string[] = [];
  const hold: { start?: () => void } = {};
  let holdStart = false;
  const client = createTunnelClient({
    startTunnel: async () => {
      calls.push('start');
      if (holdStart) await new Promise<void>((resolve) => (hold.start = resolve));
      return null;
    },
    stopTunnel: async () => {
      calls.push('stop');
      emit('disconnected');
      return null;
    },
    addOnStatusChanged: (listener: VpnStatusListener) => {
      emit = (state) => listener({ state });
      return { remove: () => undefined };
    },
    addOnTrafficUpdate: () => ({ remove: () => undefined }),
  } as unknown as Parameters<typeof createTunnelClient>[0]);
  let cancelled = false;
  const tap = () => {
    cancelled = true;
    void client.stopTunnel();
  };
  const run = (beforeStart: (n: number) => void = () => undefined) => {
    let n = 0;
    return connectRankedRelay(Array.from({ length: tries }, (_, i) => relay(i + 1)), {
      failedIds: new Set(),
      maxAttempts: MAX_ATTEMPTS,
      cancelled: () => cancelled,
      tryConnect: () =>
        attemptRelay(
          async () => {
            beforeStart(++n);
            await startUnlessCancelled(client, {} as VpnTunnelConfig, () => cancelled);
          },
          () => settled(client),
        ),
    });
  };
  return { calls, tap, run, fail: () => emit('error'), hold, holdStarts: () => (holdStart = true) };
}

const tick = () => new Promise((resolve) => setImmediate(resolve));
const starts = (calls: string[]) => calls.filter((call) => call === 'start').length;

test('a tap before the first start means no tunnel is started', async () => {
  const early = pass(3);
  early.tap();
  assert.deepEqual(await early.run(), { outcome: 'cancelled', attempts: 0 });
  assert.equal(starts(early.calls), 0);
  // While the first try is still reading the cache.
  const reading = pass(3);
  assert.deepEqual(await reading.run(() => reading.tap()), { outcome: 'cancelled', attempts: 1 });
  assert.equal(starts(reading.calls), 0);
});

test('a tap while a start is on its way stops that tunnel again', async () => {
  const p = pass(3);
  p.holdStarts();
  const result = p.run();
  await tick();
  p.tap();
  p.hold.start!();
  assert.equal((await result).outcome, 'cancelled');
  assert.deepEqual(p.calls, ['start', 'stop', 'stop']);
});

test('a tap between two tries, or on the last one, ends the pass', async () => {
  const between = pass(3);
  const result = between.run((n) => {
    if (n === 2) between.tap();
  });
  await tick();
  between.fail();
  assert.deepEqual(await result, { outcome: 'cancelled', attempts: 2 });
  assert.equal(starts(between.calls), 1);

  const last = pass(1);
  const lastResult = last.run();
  await tick();
  last.tap();
  assert.deepEqual(await lastResult, { outcome: 'cancelled', attempts: 1 });
  assert.equal(starts(last.calls), 1);
});
