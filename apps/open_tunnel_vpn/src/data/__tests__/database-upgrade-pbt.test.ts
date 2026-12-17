/**
 * Property test of opentunnel.sqlite3 as older builds left it: random relay caches, relay histories and settings rows (some
 * missing, some written by a later or broken build), opened by this build. opentunnel.sqlite3 has no version number: each
 * store creates its table if missing and reads every setting with a default.
 * Invariants: reading writes nothing; no cached relay or history row is lost or duplicated; a stored "false" never reads as
 * on and a stored "true" never reads as off; a missing or unreadable switch reads its default (Shields, Trusted Wi-Fi and home
 * trust off, the kill switch on); trusted networks keep exactly their well-formed entries; saving what was read and reading
 * again gives the same settings and leaves every other row as it was.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { VpnNodeCache } from '../node-cache.ts';
import { RelayHistoryStore } from '../relay-history.ts';
import { AppSettingsStore, DEFAULT_SETTINGS, type TunnelSettings } from '../settings-store.ts';
import { nodeSqliteDriver } from '../sqlite-driver.ts';

function rng(seed: number) {
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { int: (n: number) => Math.floor(next() * n), pick: <T>(xs: readonly T[]) => xs[Math.floor(next() * xs.length)], chance: (p: number) => next() < p };
}

const BOOLS = ['killSwitchEnabled', 'firewallConsented', 'trustedWifiEnabled', 'shieldsEnabled', 'homeTrustEnabled'] as const;
const BOOL_TEXT = ['true', 'false', 'false', 'true', 'TRUE', 'False', '1', '0', 'yes', '', ' true', 'null'];
const NETWORKS = [
  '[{"ssid":"Home","bssids":["aa:bb:cc:dd:ee:ff"]}]',
  '[{"ssid":"Home","bssids":["aa:bb:cc:dd:ee:ff","11:22:33:44:55:66"]},{"ssid":"","bssids":["x"]},{"ssid":"Office","bssids":[]},7,null]',
  '[{"ssid":"Café ☕","bssids":[3,"de:ad:be:ef:00:01",""]}]',
  '{"ssid":"Home"}', 'not json', '[]', '',
];
const APPS = ['["com.whatsapp","pk.com.telenor.phoenix"]', '["com.a",3,null,"com.b"]', '{}', 'oops', '[]'];
const NUMS = ['15', '31', '0', '32', '-1', '2.5', 'abc', '', '1000000000', '9007199254740993'];

const DIR = mkdtempSync(join(tmpdir(), 'tw-pbt-'));
test.after(() => rmSync(DIR, { recursive: true, force: true }));

function makeFile(seed: number): { path: string; written: Record<string, string> } {
  const r = rng(seed);
  const path = join(DIR, `pbt-${seed}.sqlite3`);
  const db = new DatabaseSync(path);
  db.exec(`CREATE TABLE vpn_nodes (id TEXT PRIMARY KEY NOT NULL, host_name TEXT NOT NULL, ip TEXT NOT NULL, port INTEGER NOT NULL, transport_proto TEXT NOT NULL,
    score INTEGER NOT NULL, ping_ms INTEGER NOT NULL, speed_bps INTEGER NOT NULL, country_long TEXT NOT NULL, country_short TEXT NOT NULL,
    num_sessions INTEGER NOT NULL, uptime_ms INTEGER NOT NULL, operator_name TEXT NOT NULL, ovpn_config_raw TEXT NOT NULL, protocol TEXT NOT NULL,
    measured_rtt_ms INTEGER, fitness_score REAL NOT NULL DEFAULT 0.0, fetched_at_ms INTEGER NOT NULL, probed_at_ms INTEGER)`);
  for (let i = 0; i < r.int(30); i++) {
    db.prepare('INSERT INTO vpn_nodes VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
      `n${i}`, `public-vpn-${i}`, `219.100.37.${i}`, r.pick([443, 1194, 995]), r.pick(['udp', 'tcp', 'sctp']), r.int(1e6), r.int(300), r.int(1e8),
      r.pick(['Japan', 'Korea', 'پاکستان']), r.pick(['JP', 'KR', 'PK']), r.int(50), r.int(1e9), 'op', `client\nremote 219.100.37.${i}`,
      r.pick(['openvpn', 'wireguard', 'other']), r.chance(0.5) ? null : r.int(400), r.int(100) / 100, 1_764_000_000_000 + i, null,
    );
  }
  if (r.chance(0.6)) {
    db.exec(`CREATE TABLE relay_history (id TEXT PRIMARY KEY NOT NULL, host_name TEXT NOT NULL, last_ok_ms INTEGER, fails INTEGER NOT NULL DEFAULT 0,
      last_fail_ms INTEGER, last_rtt_ms INTEGER, node_json TEXT, touched_ms INTEGER NOT NULL)`);
    for (let i = 0; i < r.int(20); i++) {
      db.prepare('INSERT INTO relay_history VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(
        `h${i}`, `public-vpn-${i}`, r.chance(0.5) ? 1_764_000_000_000 + i : null, r.int(5), r.chance(0.5) ? 1_764_000_000_000 : null,
        r.chance(0.5) ? r.int(400) : null, r.chance(0.5) ? `{"hostName":"public-vpn-${i}","ip":"219.100.37.${i}","port":1194,"ovpnConfigRaw":"client"}` : null, 1_764_000_000_000 + i,
      );
    }
  }
  const written: Record<string, string> = {};
  db.exec('CREATE TABLE app_settings (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL)');
  const put = (k: string, v: string) => {
    written[k] = v;
    db.prepare('INSERT INTO app_settings VALUES (?, ?)').run(k, v);
  };
  for (const k of BOOLS) if (r.chance(0.7)) put(k, r.pick(BOOL_TEXT));
  if (r.chance(0.6)) put('trustedNetworks', r.pick(NETWORKS));
  if (r.chance(0.6)) put('disallowedApps', r.pick(APPS));
  if (r.chance(0.5)) put('lastNodeId', r.pick(['', 'abc123', 'n1']));
  if (r.chance(0.5)) put('dataCycleDay', r.pick(NUMS));
  if (r.chance(0.5)) put('dataCapBytes', r.pick(NUMS));
  // A later build's setting this one does not know: it must survive untouched.
  if (r.chance(0.4)) put('someFutureSwitch', r.pick(BOOL_TEXT));
  db.close();
  return { path, written };
}

function everything(db: DatabaseSync): string {
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all().map((t) => String((t as { name: string }).name));
  return JSON.stringify(tables.map((t) => [t, db.prepare(`SELECT * FROM ${t}`).all().map((x) => JSON.stringify({ ...(x as object) })).sort()]));
}

function expectedBool(raw: string | undefined, fallback: boolean): boolean {
  return raw === 'true' ? true : raw === 'false' ? false : fallback;
}

test('every older opentunnel.sqlite3 opens with its relays, history and switches kept', async () => {
  for (let seed = 1; seed <= 400; seed++) {
    const why = `seed ${seed}`;
    const { path, written } = makeFile(seed);
    const keep = new DatabaseSync(path);
    const before = everything(keep);
    const nodesBefore = Number((keep.prepare('SELECT COUNT(*) AS n FROM vpn_nodes').get() as { n: number }).n);
    const historyBefore = keep.prepare("SELECT name FROM sqlite_master WHERE name = 'relay_history'").get()
      ? Number((keep.prepare('SELECT COUNT(*) AS n FROM relay_history').get() as { n: number }).n) : 0;
    const driver = nodeSqliteDriver(DatabaseSync)(path);
    const settingsStore = new AppSettingsStore(driver);
    const settings = await settingsStore.loadSettings();
    const nodes = await new VpnNodeCache(driver).loadNodes({ withConfig: true });
    const history = await new RelayHistoryStore(driver).loadAll();
    // Reading writes nothing (the stores only add a table that was missing).
    const after = everything(keep);
    const noEmptyHistory = (x: string) => x.replace(/\["relay_history",\[\]\],/, '');
    assert.ok(noEmptyHistory(after) === noEmptyHistory(before), `${why}: reading changed the file`);

    assert.equal(nodes.length, nodesBefore, `${why}: cached relays`);
    assert.equal(new Set(nodes.map((n) => `${n.ip}:${n.port}`)).size, nodes.length, `${why}: a relay twice`);
    assert.equal(history.length, historyBefore, `${why}: relay history`);

    for (const k of BOOLS) {
      assert.equal(settings[k], expectedBool(written[k], DEFAULT_SETTINGS[k]), `${why}: ${k} stored as ${JSON.stringify(written[k])}`);
      if (written[k] === 'false') assert.equal(settings[k], false, `${why}: ${k} was off and reads on`);
    }
    // Trusted networks: exactly the well-formed entries, each with its non-empty access points.
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(written.trustedNetworks ?? 'null');
    } catch {}
    const want = Array.isArray(parsed)
      ? parsed.flatMap((e: any) => (e && typeof e === 'object' && typeof e.ssid === 'string' && e.ssid && Array.isArray(e.bssids)
        ? (() => { const b = e.bssids.filter((x: unknown) => typeof x === 'string' && x); return b.length ? [{ ssid: e.ssid, bssids: b }] : []; })() : []))
      : [];
    assert.deepEqual(settings.trustedNetworks, want, `${why}: trusted networks`);
    assert.ok(Number.isInteger(settings.dataCycleDay) && settings.dataCycleDay >= 1 && settings.dataCycleDay <= 31, `${why}: cycle day`);
    assert.ok(settings.dataCapBytes === null || (Number.isSafeInteger(settings.dataCapBytes) && settings.dataCapBytes > 0), `${why}: cap`);

    // Saving what was read and reading again gives the same settings; other rows stay.
    await settingsStore.setKillSwitchEnabled(settings.killSwitchEnabled);
    await settingsStore.setTrustedWifiEnabled(settings.trustedWifiEnabled);
    await settingsStore.setShieldsEnabled(settings.shieldsEnabled);
    await settingsStore.setHomeTrustEnabled(settings.homeTrustEnabled);
    await settingsStore.setTrustedNetworks(settings.trustedNetworks);
    await settingsStore.setDisallowedApps(settings.disallowedApps);
    await settingsStore.setLastNodeId(settings.lastNodeId);
    await settingsStore.setDataBudget(settings.dataCycleDay, settings.dataCapBytes);
    if (settings.firewallConsented) await settingsStore.setFirewallConsented();
    const again: TunnelSettings = await new AppSettingsStore(driver).loadSettings();
    assert.deepEqual(again, settings, `${why}: saved and read again`);
    if (written.someFutureSwitch !== undefined) {
      assert.deepEqual({ ...(keep.prepare("SELECT value FROM app_settings WHERE key = 'someFutureSwitch'").get() as object) }, { value: written.someFutureSwitch }, `${why}: a later build's setting`);
    }
    assert.equal((await new VpnNodeCache(driver).loadNodes()).length, nodesBefore, `${why}: relays after saving`);
    keep.close();
  }
});
