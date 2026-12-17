/**
 * Seeded state machine of auto-select, failover and Trusted Wi-Fi as App.tsx drives them, with the real helpers: ranking by
 * relay history, connectRankedRelay over attemptRelay, the error effect that benches the failed relay and fails over after a
 * drop or an auth rejection, autoConnectDecision on each network change, and Shields' untrusted flag. Relays connect, fail,
 * refuse the client, throw on start or are cancelled by the owner; the phone moves between trusted and untrusted Wi-Fis
 * (same name, other access point included), mobile data and no network, while a pass is running.
 *
 * After every step: a pass tries at most MAX_ATTEMPTS relays, none twice and none that failed this session, and stops at the
 * first connect or cancel; auto-connect fires at most once until the phone moves to another network, never on a trusted Wi-Fi, HomeNet's home or no
 * network, and never while a pass runs or a tunnel is up; Shields says untrusted exactly on a connected network that is
 * neither a trusted Wi-Fi nor HomeNet's home.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { connectRankedRelay, createVpnNode, rankWithHistory, recordRelayFailure, recordRelayOk, type RelayAttempt, type RelayHistoryEntry, type VpnNode } from 'open-tunnel-core';
import { OPEN_TUNNEL_ERROR_CODES, type NetworkInfo, type OpenTunnelErrorCode, type VpnStatusState } from 'open-tunnel-native';

import { MAX_ATTEMPTS, attemptRelay, isAuthError } from '../relay-failover.ts';
import { autoConnectDecision, trustNetwork, untrustedNow, type TrustedNetwork } from '../trusted-wifi.ts';

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const RELAYS: VpnNode[] = Array.from({ length: 14 }, (_, i) =>
  createVpnNode({
    hostName: `relay-${i}`, ip: `203.0.113.${i + 1}`, port: 1194, transportProto: 'udp', score: 1000 - i, pingMs: 20 + i,
    speedBps: 1_000_000, countryLong: 'Testland', countryShort: 'TS', numSessions: 0, uptimeMs: 0, operatorName: 'test', ovpnConfigRaw: '',
  }),
);

const NETWORKS: NetworkInfo[] = [
  { connected: false, wifi: false, ssid: null, bssid: null, connection: null, metered: false },
  { connected: true, wifi: false, ssid: null, bssid: null, connection: 'm1', metered: true },
  { connected: true, wifi: true, ssid: 'Home', bssid: 'aa', connection: 'w1', metered: false },
  { connected: true, wifi: true, ssid: 'Home', bssid: 'bb', connection: 'w2', metered: false }, // the same name, another access point
  { connected: true, wifi: true, ssid: 'Cafe', bssid: 'cc', connection: 'w3', metered: false },
  { connected: true, wifi: true, ssid: null, bssid: null, connection: 'w4', metered: false }, // name hidden (no precise location)
];

async function play(seed: number) {
  const rnd = mulberry32(seed);
  const int = (n: number) => Math.floor(rnd() * n);
  const trace: string[] = [];
  const fail = (what: string): never => assert.fail(`seed ${seed}: ${what}\n  ${trace.slice(-14).join('\n  ')}`);

  let now = 1_800_000_000_000;
  let history: RelayHistoryEntry[] = [];
  const failedIds = new Set<string>();
  let state = 'disconnected' as VpnStatusState;
  let code: string | null = null;
  let active: VpnNode | null = null;
  let scanning = false;
  let network = NETWORKS[int(NETWORKS.length)];
  let trusted: TrustedNetwork[] = [];
  let lastKey: string | null = null;
  let stretch: string | null = null; // the network the phone has stayed on since it last changed
  let firedInStretch = false;
  let enabled = rnd() < 0.7;
  let home = false;
  let passes = 0;

  const setState = (next: VpnStatusState, nextCode: string | null = null) => {
    const was = state;
    state = next;
    code = nextCode;
    if (next === 'connected' && active) history = [...history.filter((h) => h.id !== active!.id), recordRelayOk(history.find((h) => h.id === active!.id), active.id, 30, now)];
    // App.tsx's error effect: bench the relay, remember the failure, fail over after a drop or an auth rejection.
    if (next === 'error' && was !== 'error') {
      if (active) {
        failedIds.add(active.id);
        history = [...history.filter((h) => h.id !== active!.id), recordRelayFailure(history.find((h) => h.id === active!.id), active.id, now)];
      }
      const auth = code !== null && isAuthError(code as OpenTunnelErrorCode | null);
      if (was === 'connected' || was === 'reasserting' || auth) return autoSelect('failover');
    }
    return Promise.resolve();
  };

  async function autoSelect(why: string): Promise<void> {
    if (scanning || state === 'connecting' || state === 'disconnecting') return;
    scanning = true;
    const pass = ++passes;
    const tried: string[] = [];
    let wrong: string | null = null; // connectRankedRelay counts a throw from start as a failed relay, so a broken rule is kept here
    let over = false; // the pass met a connect or a cancel
    trace.push(`pass ${pass} (${why})`);
    try {
      const ranked = rankWithHistory(RELAYS, history, now);
      const result = await connectRankedRelay(ranked, {
        failedIds,
        maxAttempts: MAX_ATTEMPTS,
        tryConnect: (node) =>
          attemptRelay(
            async () => {
              if (tried.includes(node.id)) wrong ??= `pass ${pass} tried ${node.hostName} twice`;
              if (failedIds.has(node.id)) wrong ??= `pass ${pass} tried ${node.hostName}, which already failed`;
              if (over) wrong ??= `pass ${pass} went on after a connect or a cancel`;
              tried.push(node.id);
              if (tried.length > MAX_ATTEMPTS) wrong ??= `pass ${pass} tried ${tried.length} relays`;
              if (int(10) === 0) throw new Error('The relay is gone from the cache.');
              active = node;
              state = 'connecting';
              await new Promise((r) => setImmediate(r));
            },
            async (): Promise<VpnStatusState> => {
              await new Promise((r) => setImmediate(r));
              now += 5_000;
              const roll = int(10);
              const end: VpnStatusState = roll < 3 ? 'connected' : roll < 4 ? 'disconnected' : 'error';
              const endCode = end === 'error' && int(3) === 0 ? OPEN_TUNNEL_ERROR_CODES.AUTH_FAILED : null;
              trace.push(`  ${node.hostName}: ${end}${endCode ? ' (auth)' : ''}`);
              // The error effect runs while the pass is still scanning: its failover is refused by the scanning guard.
              if (end !== 'error') over = true;
              await setState(end, endCode);
              return end;
            },
          ),
      });
      trace.push(`  pass ${pass}: ${JSON.stringify(result.outcome)} after ${tried.length}`);
      if (wrong !== null) fail(wrong);
      if (result.outcome === 'connected' && state !== 'connected') fail('a pass reported connected on a tunnel that is not up');
    } finally {
      scanning = false;
    }
  }

  const networkChanged = async (next: NetworkInfo) => {
    network = next;
    const decision = autoConnectDecision(lastKey, { enabled, network, trusted, tunnelState: state, scanning, home: home && network.wifi });
    lastKey = decision.key;
    if (decision.key !== stretch) {
      stretch = decision.key;
      firedInStretch = false;
    }
    const isTrusted = network.wifi && trusted.some((t) => t.ssid === network.ssid && t.bssids.includes(network.bssid ?? ''));
    trace.push(`network ${network.ssid ?? (network.wifi ? 'hidden wifi' : network.connected ? 'mobile' : 'none')}/${network.bssid} -> ${decision.connect ? 'connect' : 'stay'}`);
    if (decision.connect) {
      if (!network.connected) fail('auto-connect with no network');
      if (isTrusted) fail('auto-connect on a trusted Wi-Fi');
      if (home && network.wifi) fail("auto-connect on HomeNet's home Wi-Fi");
      if (scanning) fail('auto-connect while a pass runs');
      if (state !== 'disconnected' && state !== 'error') fail(`auto-connect while the tunnel is ${state}`);
      if (!enabled) fail('auto-connect with Trusted Wi-Fi off');
      if (firedInStretch) fail(`auto-connect twice without leaving network ${decision.key}`);
      firedInStretch = true;
    }
    const untrusted = untrustedNow(network, trusted, home);
    const expected = network.connected && !isTrusted && !(home && network.wifi);
    if (untrusted !== expected) fail(`Shields says untrusted=${untrusted} on ${JSON.stringify(network)}`);
    if (decision.connect) await autoSelect('network');
  };

  const pending: Promise<void>[] = [];
  for (let step = 0; step < 90; step++) {
    const background = int(3) === 0;
    let p: Promise<void> = Promise.resolve();
    switch (int(9)) {
      case 0:
        p = autoSelect('tap');
        break;
      case 1:
      case 2: {
        // A new connection id each time the phone rejoins, as Android gives one.
        const base = NETWORKS[int(NETWORKS.length)];
        p = networkChanged({ ...base, connection: base.connection === null ? null : `${base.connection}-${int(3)}` });
        break;
      }
      case 3:
        if (state === 'connected') p = setState(int(2) === 0 ? 'error' : 'reasserting'); // a drop, or a reassert
        else if (state === 'reasserting') p = setState(int(2) === 0 ? 'connected' : 'error');
        break;
      case 4:
        if (state === 'connected' || state === 'connecting') {
          trace.push('owner disconnects');
          state = 'disconnected';
        }
        break;
      case 5: {
        const next = trustNetwork(network, trusted);
        if (next !== null) trusted = next;
        break;
      }
      case 6:
        home = int(2) === 0;
        break;
      case 7:
        enabled = !enabled;
        break;
      default:
        now += int(3) * 24 * 3_600_000;
    }
    if (background) pending.push(p);
    else await p;
  }
  await Promise.all(pending);
}

test('auto-select never retries a relay, Trusted Wi-Fi connects once per untrusted network, and Shields matches', async () => {
  for (let seed = 1; seed <= 600; seed++) await play(seed);
});
