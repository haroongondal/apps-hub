import test from 'node:test';
import assert from 'node:assert/strict';

import { hashNetworkId } from '../device-repository.ts';
import {
  CONNECTION_LOG_SHOW,
  buildProviderSummary,
  formatRunTime,
  median,
  usualBefore,
  usualText,
  type ConnectionRun,
} from '../connection-log.ts';

function run(id: number, at: number, over: Partial<ConnectionRun> = {}): ConnectionRun {
  return {
    id,
    at,
    networkId: 'net_a',
    gatewayMs: 10,
    gatewayJitterMs: 2,
    gatewayLossPct: 0,
    wanMs: 40,
    wanLossPct: 0,
    dnsMs: 30,
    verdict: 'HEALTHY',
    ...over,
  };
}

const T = Date.UTC(2026, 11, 2, 14, 5);

test('median handles empty, odd and even lists', () => {
  assert.equal(median([]), null);
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 3, 2]), 2.5);
});

test('usual needs three earlier runs on the same network and uses at most ten', () => {
  const newestFirst: ConnectionRun[] = [];
  for (let i = 14; i >= 1; i -= 1) newestFirst.push(run(i, T + i * 1000, { wanMs: i <= 4 ? 1000 : 50 }));
  const current = run(15, T + 15 * 1000, { wanMs: 500 });
  const list = [current, ...newestFirst];
  const usual = usualBefore(list, current);
  assert.equal(usual?.count, 10);
  assert.equal(usual?.wanMs, 50); // runs 14..5 are all 50
  assert.equal(usualBefore([current, run(1, T), run(2, T + 1)], current), null);
});

test('usual ignores other networks and null readings', () => {
  const current = run(9, T + 9000);
  const list = [
    current,
    run(8, T + 8000, { networkId: 'net_guest', wanMs: 999 }),
    run(7, T + 7000, { wanMs: null }),
    run(6, T + 6000, { wanMs: 60 }),
    run(5, T + 5000, { wanMs: 20 }),
    run(4, T + 4000, { wanMs: 40 }),
  ];
  const usual = usualBefore(list, current);
  assert.equal(usual?.count, 4);
  assert.equal(usual?.wanMs, 40);
});

test('usualText', () => {
  assert.equal(usualText(null, 'ms'), null);
  assert.equal(usualText(42.4, 'ms'), 'usual 42 ms');
  assert.equal(usualText(0, '%'), 'usual 0%');
});

test('time is UTC to the minute', () => {
  assert.equal(formatRunTime(T), '2026-12-02 14:05 UTC');
});

test('summary is empty without runs', () => {
  assert.equal(buildProviderSummary([]), null);
});

test('summary lists the newest network only, at most 20 runs, with usual and verdict', () => {
  const list: ConnectionRun[] = [];
  for (let i = 30; i >= 1; i -= 1) {
    list.push(run(i, T + i * 60_000, i === 30 ? { verdict: 'ISP_WAN_DEGRADATION', wanMs: 300, wanLossPct: 4 } : {}));
  }
  list.splice(3, 0, run(99, T + 29 * 60_000 + 1, { networkId: 'net_guest', wanMs: 7 }));
  const text = buildProviderSummary(list) ?? '';
  const lines = text.split('\n');
  assert.equal(lines.filter((l) => l.startsWith('2026-')).length, CONNECTION_LOG_SHOW);
  assert.match(lines[3], /internet 300 ms, 4% lost/);
  assert.match(lines[3], /provider/);
  assert.doesNotMatch(text, /7 ms/);
  assert.match(text, /Usual on this connection \(middle value of 10 earlier checks\): router 10 ms, internet 40 ms/);
});

test('summary holds no address, MAC or network id', () => {
  const text = buildProviderSummary([run(1, T), run(2, T - 1), run(3, T - 2), run(4, T - 3)]) ?? '';
  assert.doesNotMatch(text, /net_a|\d+\.\d+\.\d+\.\d+|[0-9a-f]{2}(:[0-9a-f]{2}){5}/i);
});

test('a run without a router reading says so', () => {
  const text = buildProviderSummary([run(1, T, { gatewayMs: null, gatewayLossPct: null })]) ?? '';
  assert.match(text, /router not measured/);
});

test('grouping is by router address hash and the summary says so', () => {
  const a = hashNetworkId('192.168.1.1', 24);
  assert.equal(a, hashNetworkId('192.168.1.1', 24));
  assert.notEqual(a, hashNetworkId('192.168.0.1', 24));
  const list = [run(3, T + 3, { networkId: a }), run(2, T + 2, { networkId: hashNetworkId('192.168.0.1', 24), wanMs: 777 }), run(1, T + 1, { networkId: a })];
  const text = buildProviderSummary(list) ?? '';
  assert.doesNotMatch(text, /777/);
  assert.match(text, /grouped by router address/);
});
