/**
 * Relay failover policy tests (node --test): candidate selection (skip
 * failed relays, cap per pass) and the auth-error rule the app shell
 * applies to native failure codes. Pure module, no binding needed.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { connectRankedRelay, createVpnNode, type VpnNode } from 'open-tunnel-core';
import { OPEN_TUNNEL_ERROR_CODES } from 'open-tunnel-native';
import { MAX_ATTEMPTS, attemptOutcome, attemptRelay, bestRelayFailure, isAuthError, pickRelayCandidates } from '../relay-failover.ts';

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
