/** Relay memory on real node:sqlite: the same statements as the on-device path. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';

import { LatencyProber, REMEMBERED_RELAYS, createVpnNode, rankWithHistory, type VpnNode } from 'open-tunnel-core';
import { VpnNodeCache } from '../node-cache.ts';
import { HISTORY_ROWS, RelayHistoryStore } from '../relay-history.ts';
import { nodeSqliteDriver } from '../sqlite-driver.ts';

const NOW = 1_800_000_000_000;

function open() {
  const driver = nodeSqliteDriver(DatabaseSync)(':memory:');
  return { history: new RelayHistoryStore(driver), cache: new VpnNodeCache(driver) };
}

function relay(n: number, fitness = 10, config = `client\nremote 198.51.100.${n} 1194\n`): VpnNode {
  const base = createVpnNode({
    hostName: `host-${n}`, ip: `198.51.100.${n % 250}`, port: 1000 + n, transportProto: 'udp', score: 1, pingMs: 20,
    speedBps: 1_000_000, countryLong: 'Japan', countryShort: 'JP', numSessions: 1, uptimeMs: 1000,
    operatorName: 'op', ovpnConfigRaw: config,
  });
  return { ...base, fitnessScore: fitness, measuredRttMs: 33 };
}

test('a relay that connected comes back with its config', async () => {
  const { history } = open();
  const node = relay(1);
  await history.recordSuccess(node, NOW);
  const [back] = await history.loadRemembered();
  assert.equal(back!.id, node.id);
  assert.equal(back!.ovpnConfigRaw, node.ovpnConfigRaw);
  assert.equal(back!.measuredRttMs, null);
  assert.equal(back!.hostName, 'host-1');
});

test('a label-only node (no config) is not remembered', async () => {
  const { history } = open();
  await history.recordSuccess(relay(1, 10, ''), NOW);
  assert.deepEqual(await history.loadAll(), []);
});

test('only the ten newest successes keep their config', async () => {
  const { history } = open();
  for (let i = 1; i <= 13; i++) await history.recordSuccess(relay(i), NOW + i);
  const remembered = await history.loadRemembered();
  assert.equal(remembered.length, REMEMBERED_RELAYS);
  assert.equal(remembered[0]!.hostName, 'host-13');
  assert.equal(remembered[9]!.hostName, 'host-4');
  assert.equal((await history.loadAll()).length, 13); // ranking history stays for the older three
});

test('failures count up, a failure keeps the earlier success and its config, a success clears them', async () => {
  const { history } = open();
  const node = relay(1);
  await history.recordSuccess(node, NOW);
  await history.recordFailure(node.id, node.hostName, NOW + 1);
  await history.recordFailure(node.id, node.hostName, NOW + 2);
  let [row] = await history.loadAll();
  assert.equal(row!.fails, 2);
  assert.equal(row!.lastOkMs, NOW);
  assert.equal((await history.loadRemembered()).length, 1);
  await history.recordSuccess(node, NOW + 3);
  [row] = await history.loadAll();
  assert.equal(row!.fails, 0);
  assert.equal(row!.lastFailMs, null);
});

test('a relay that only failed is not offered as remembered', async () => {
  const { history } = open();
  await history.recordFailure('abc', 'x', NOW);
  assert.deepEqual(await history.loadRemembered(), []);
  assert.equal((await history.loadAll())[0]!.fails, 1);
});

test('the table is capped, oldest touched rows go first', async () => {
  const { history } = open();
  for (let i = 0; i < HISTORY_ROWS + 5; i++) await history.recordFailure(`id${i}`, 'h', NOW + i);
  const rows = await history.loadAll();
  assert.equal(rows.length, HISTORY_ROWS);
  assert.ok(!rows.some((r) => r.id === 'id0'));
});

test('a damaged config row is skipped, not thrown', async () => {
  const driver = nodeSqliteDriver(DatabaseSync)(':memory:');
  const history = new RelayHistoryStore(driver);
  await history.open();
  await driver.run(
    "INSERT INTO relay_history (id, host_name, last_ok_ms, fails, node_json, touched_ms) VALUES ('a', 'h', 5, 0, '{not json', 5)",
    [],
  );
  assert.deepEqual(await history.loadRemembered(), []);
});

test('history ranks the list: a remembered relay beats a slightly better stranger, a failing one drops', async () => {
  const { history } = open();
  const good = relay(1, 40);
  const stranger = relay(2, 50);
  const bad = relay(3, 60);
  await history.recordSuccess(good, NOW);
  for (let i = 0; i < 3; i++) await history.recordFailure(bad.id, bad.hostName, NOW);
  const ranked = rankWithHistory([stranger, bad, good], await history.loadAll(), NOW);
  assert.deepEqual(ranked.map((n) => n.hostName), ['host-1', 'host-2', 'host-3']);
});

test('restoring remembered relays after an empty fetch brings them back and does not look like a fresh fetch', async () => {
  const { history, cache } = open();
  const node = relay(1);
  await history.recordSuccess(node, NOW);
  await cache.replaceAllNodes([relay(2)]);
  await cache.replaceAllNodes([]); // what an empty list would do
  assert.equal((await cache.loadNodes()).length, 0);
  await cache.restoreNodes(await history.loadRemembered());
  const loaded = await cache.loadNodes({ withConfig: true });
  assert.deepEqual(loaded.map((n) => n.id), [node.id]);
  assert.equal(await cache.lastFetchedAtMs(), 0);
});

test('restoring leaves a cached row untouched', async () => {
  const { history, cache } = open();
  const node = relay(1, 77);
  await history.recordSuccess(relay(1, 10), NOW);
  await cache.replaceAllNodes([node]);
  const before = await cache.lastFetchedAtMs();
  await cache.restoreNodes(await history.loadRemembered());
  const [row] = await cache.loadNodes();
  assert.equal(row!.fitnessScore, 77);
  assert.equal(await cache.lastFetchedAtMs(), before);
});

test('a remembered relay comes back without its old reply time, so a dead one cannot outrank a live one', async () => {
  const { history, cache } = open();
  const dead = { ...relay(1), measuredRttMs: 40 };
  await history.recordSuccess(dead, NOW - 40 * 24 * 60 * 60 * 1000);
  await cache.restoreNodes(await history.loadRemembered());
  const [restored] = await cache.loadNodes();
  assert.equal(restored!.measuredRttMs, null);
  const probed = await new LatencyProber(async (ip) => (ip === dead.ip ? null : 120)).probeAndScoreNodes([restored!, relay(2)]);
  const ranked = rankWithHistory(probed, await history.loadAll(), NOW);
  assert.deepEqual(ranked.map((n) => [n.hostName, n.measuredRttMs]), [['host-2', 120], ['host-1', null]]);
});

test('a reply time an earlier build saved on the phone is not read back', async () => {
  const driver = nodeSqliteDriver(DatabaseSync)(':memory:');
  const history = new RelayHistoryStore(driver);
  const cache = new VpnNodeCache(driver);
  await history.recordSuccess(relay(1), NOW);
  await cache.replaceAllNodes([relay(1)]);
  await driver.run('UPDATE vpn_nodes SET measured_rtt_ms = 40', []);
  await driver.run("UPDATE relay_history SET node_json = json_set(node_json, '$.measuredRttMs', 40)", []);
  assert.equal((await history.loadRemembered())[0]!.measuredRttMs, null);
  assert.equal((await cache.loadNodes())[0]!.measuredRttMs, null);
  assert.equal((await cache.getNode(relay(1).id))!.measuredRttMs, null);
});

test('a probe that gets no answer clears the reply time the relay carried', async () => {
  const [probed] = await new LatencyProber(async () => null).probeAndScoreNodes([{ ...relay(1), measuredRttMs: 40 }]);
  assert.equal(probed!.measuredRttMs, null);
});
