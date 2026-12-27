/**
 * opentunnel.sqlite3 has no version number: each store creates its table with IF NOT EXISTS. These tests open a file as the
 * first React Native build left it (the node cache and four settings rows, no relay history) and as a 1.x build with a
 * remembered relay, and check that nothing is lost and every newer setting reads as its default.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { VpnNodeCache } from '../node-cache.ts';
import { RelayHistoryStore } from '../relay-history.ts';
import { AppSettingsStore, DEFAULT_SETTINGS } from '../settings-store.ts';
import { nodeSqliteDriver } from '../sqlite-driver.ts';

const FIRST_BUILD = `
CREATE TABLE vpn_nodes (id TEXT PRIMARY KEY NOT NULL, host_name TEXT NOT NULL, ip TEXT NOT NULL, port INTEGER NOT NULL, transport_proto TEXT NOT NULL,
  score INTEGER NOT NULL, ping_ms INTEGER NOT NULL, speed_bps INTEGER NOT NULL, country_long TEXT NOT NULL, country_short TEXT NOT NULL,
  num_sessions INTEGER NOT NULL, uptime_ms INTEGER NOT NULL, operator_name TEXT NOT NULL, ovpn_config_raw TEXT NOT NULL, protocol TEXT NOT NULL,
  measured_rtt_ms INTEGER, fitness_score REAL NOT NULL DEFAULT 0.0, fetched_at_ms INTEGER NOT NULL, probed_at_ms INTEGER);
INSERT INTO vpn_nodes VALUES ('n1', 'public-vpn-77', '219.100.37.10', 1194, 'udp', 900000, 12, 80000000, 'Japan', 'JP', 20, 86400000,
  'Daiyuu', 'client\nremote 219.100.37.10 1194', 'openvpn', 31, 0.8, 1764000000000, NULL);
CREATE TABLE app_settings (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);
INSERT INTO app_settings VALUES ('killSwitchEnabled', 'false'), ('disallowedApps', '["com.whatsapp","pk.com.telenor.phoenix"]'),
  ('lastNodeId', 'n1'), ('firewallConsented', 'true');
`;
const RELAY_ROW = `
CREATE TABLE relay_history (id TEXT PRIMARY KEY NOT NULL, host_name TEXT NOT NULL, last_ok_ms INTEGER, fails INTEGER NOT NULL DEFAULT 0,
  last_fail_ms INTEGER, last_rtt_ms INTEGER, node_json TEXT, touched_ms INTEGER NOT NULL);
INSERT INTO relay_history VALUES ('n1', 'public-vpn-77', 1764000000000, 0, NULL, 31,
  '{"hostName":"public-vpn-77","ip":"219.100.37.10","port":1194,"ovpnConfigRaw":"client\\nremote 219.100.37.10 1194"}', 1764000000000);
`;

function file(sql: string) {
  const dir = mkdtempSync(join(tmpdir(), 'tw-upgrade-'));
  const path = join(dir, 'opentunnel.sqlite3');
  const raw = new DatabaseSync(path);
  raw.exec(sql);
  raw.close();
  const driver = nodeSqliteDriver(DatabaseSync)(path);
  return { driver, done: () => rmSync(dir, { recursive: true, force: true }) };
}

test('the first build’s file keeps its relays and choices, and every newer setting reads as its default', async () => {
  const { driver, done } = file(FIRST_BUILD);
  try {
    const settings = await new AppSettingsStore(driver).loadSettings();
    assert.deepEqual(settings, {
      ...DEFAULT_SETTINGS,
      killSwitchEnabled: false,
      disallowedApps: ['com.whatsapp', 'pk.com.telenor.phoenix'],
      lastNodeId: 'n1',
      firewallConsented: true,
    });
    // Trusted Wi-Fi, Shields and home trust connect or warn by themselves: an upgrade leaves them off.
    assert.equal(settings.trustedWifiEnabled, false);
    assert.equal(settings.shieldsEnabled, false);
    assert.equal(settings.homeTrustEnabled, false);
    const nodes = await new VpnNodeCache(driver).loadNodes({ withConfig: true });
    // The id is recomputed from ip:port on read (the same for every build).
    assert.deepEqual(nodes.map((n) => [n.hostName, n.countryShort, n.measuredRttMs, n.ovpnConfigRaw]), [
      ['public-vpn-77', 'JP', null, 'client\nremote 219.100.37.10 1194'],
    ]);
    const relays = new RelayHistoryStore(driver);
    assert.deepEqual(await relays.loadAll(), []);
    await relays.recordFailure('n1', 'public-vpn-77', 1764000001000);
    assert.equal((await relays.loadAll())[0].fails, 1);
  } finally {
    done();
  }
});

test('a remembered relay saved before later node fields existed still comes back, with defaults for the rest', async () => {
  const { driver, done } = file(FIRST_BUILD + RELAY_ROW);
  try {
    const [node] = await new RelayHistoryStore(driver).loadRemembered();
    assert.equal(node.hostName, 'public-vpn-77');
    assert.equal(node.protocol, 'openvpn');
    assert.equal(node.transportProto, 'udp');
    assert.equal(node.fitnessScore, 0);
    assert.equal(node.measuredRttMs, null);
  } finally {
    done();
  }
});
