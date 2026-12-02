import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { DatabaseSync } from 'node:sqlite';

// HomeNet's netlens.db from each older user_version (0: first release, 1: names, 2: person, mac, settings) to 3 (connection log),
// with filled rows, through the real openDeviceStore over node:sqlite.
const fake = new URL('./expo-sqlite-fake.ts', import.meta.url).href;
registerHooks({ resolve: (spec, ctx, next) => (spec === 'expo-sqlite' ? { url: fake, shortCircuit: true } : next(spec, ctx)) });
const { openDeviceStore } = await import('../device-store-sqlite.ts');

const V0 = `
CREATE TABLE networks (network_id TEXT PRIMARY KEY, gateway_ip TEXT NOT NULL, subnet_cidr TEXT NOT NULL, custom_name TEXT, last_scanned_at INTEGER NOT NULL);
CREATE TABLE devices (id INTEGER PRIMARY KEY AUTOINCREMENT, network_id TEXT NOT NULL, identity_key TEXT NOT NULL, last_ip TEXT NOT NULL, hostname TEXT,
  custom_name TEXT, vendor_or_model TEXT, open_ports_csv TEXT NOT NULL, mdns_services_csv TEXT NOT NULL, is_trusted INTEGER NOT NULL DEFAULT 0,
  first_seen_at INTEGER NOT NULL, last_seen_at INTEGER NOT NULL, UNIQUE (network_id, identity_key));
INSERT INTO networks VALUES ('gw:aa', '192.168.1.1', '192.168.1.0/24', 'گھر', 1700000000000);
INSERT INTO devices (id, network_id, identity_key, last_ip, hostname, custom_name, vendor_or_model, open_ports_csv, mdns_services_csv, is_trusted, first_seen_at, last_seen_at)
  VALUES (4, 'gw:aa', 'host:pixel', '192.168.1.23', 'Pixel-8', 'Ammi''s phone 📱', 'Google', '62078', '_googlecast._tcp', 1, 1690000000000, 1700000000000),
         (9, 'gw:aa', 'ip:192.168.1.40', '192.168.1.40', NULL, NULL, NULL, '80,443', '', 0, 1695000000000, 1699000000000);
`;
const V1 = `ALTER TABLE devices ADD COLUMN mdns_name TEXT; ALTER TABLE devices ADD COLUMN friendly_name TEXT; ALTER TABLE devices ADD COLUMN model TEXT;
ALTER TABLE devices ADD COLUMN netbios_name TEXT; UPDATE devices SET mdns_name = 'Pixel-8.local', model = 'Pixel 8' WHERE id = 4; PRAGMA user_version = 1;`;
const V2 = `ALTER TABLE devices ADD COLUMN person TEXT; ALTER TABLE devices ADD COLUMN mac TEXT; CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);
UPDATE devices SET person = 'Ammi' WHERE id = 4; INSERT INTO settings VALUES ('homeWatch', '{"on":true}'); PRAGMA user_version = 2;`;

const get = (d: DatabaseSync, sql: string) => ({ ...(d.prepare(sql).get() as object) });

function seed(version: number): DatabaseSync {
  const d = new DatabaseSync(':memory:');
  d.exec(V0);
  if (version >= 1) d.exec(V1);
  if (version >= 2) d.exec(V2);
  (globalThis as { fakeExpoDb?: DatabaseSync }).fakeExpoDb = d;
  return d;
}

for (const version of [0, 1, 2, 3]) {
  test(`netlens.db at user_version ${version} opens at 3 with every device, name and setting kept`, async () => {
    const d = seed(version);
    if (version === 3) {
      // A database already at 3 (with its log) is left alone by a second start.
      await openDeviceStore();
      d.exec("INSERT INTO connection_runs (at, network_id, verdict) VALUES (1, 'gw:aa', 'ok')");
    }
    const store = await openDeviceStore();
    assert.deepEqual(get(d, 'PRAGMA user_version'), { user_version: 3 });
    const devices = await store.listDevices('gw:aa');
    assert.deepEqual(
      devices.map((x) => [x.id, x.identityKey, x.customName, x.isTrusted, x.openPortsCsv, x.firstSeenAt]),
      [
        [4, 'host:pixel', "Ammi's phone 📱", true, '62078', 1690000000000],
        [9, 'ip:192.168.1.40', null, false, '80,443', 1695000000000],
      ],
    );
    const pixel = devices[0];
    assert.equal(pixel.mdnsName, version >= 1 ? 'Pixel-8.local' : null);
    assert.equal(pixel.model, version >= 1 ? 'Pixel 8' : null);
    assert.equal(pixel.person, version >= 2 ? 'Ammi' : null);
    assert.equal(pixel.mac, null);
    assert.equal(pixel.friendlyName, null);
    assert.equal(await store.getSetting('homeWatch'), version >= 2 ? '{"on":true}' : null);
    assert.deepEqual((await store.listNetworks()).map((n) => n.customName), ['گھر']);
    assert.equal((await store.listConnectionRuns(10)).length, version === 3 ? 1 : 0);
    // The upgraded tables take new writes.
    await store.setSetting('k', 'v');
    await store.appendConnectionRun({ at: 2, networkId: 'gw:aa', gatewayMs: 3, gatewayJitterMs: 1, gatewayLossPct: 0, wanMs: 20, wanLossPct: 0, dnsMs: 9, verdict: 'ok' } as never, 100);
    assert.equal(await store.getSetting('k'), 'v');
  });
}

test('a migration step that fails leaves the old version and its rows in place', async () => {
  const d = seed(1);
  d.exec('ALTER TABLE devices ADD COLUMN person TEXT'); // a half-done earlier attempt outside a transaction
  await assert.rejects(openDeviceStore());
  assert.deepEqual(get(d, 'PRAGMA user_version'), { user_version: 1 });
  assert.deepEqual(get(d, 'SELECT COUNT(*) AS n FROM devices'), { n: 2 });
  assert.equal(d.prepare("SELECT name FROM sqlite_master WHERE name = 'settings'").get(), undefined);
});
