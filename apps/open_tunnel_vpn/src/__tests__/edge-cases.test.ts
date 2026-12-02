/**
 * Wave 7 edge cases across TunnelWall's app logic: Trusted Wi-Fi with Urdu, Arabic and emoji names, the settings file's
 * limits and lookalike shapes, and the kill switch's source-level guarantees (never the bypass opt-out, the app's own
 * package outside the block).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import type { AppRule, NetworkInfo } from 'open-tunnel-native';

import { DEFAULT_SETTINGS, type TunnelSettings } from '../data/settings-store.ts';
import { applyImport, buildExportJson, parseExportJson, passphraseProblem, planImport, type SettingsExport } from '../backup/settings-file.ts';
import { killSwitchView } from '../tunnel/kill-switch.ts';
import { OWN_PACKAGE } from '../tunnel/own-package.ts';
import { autoConnectDecision, isTrusted, parseTrustedNetworks, trustNetwork, untrustedNow } from '../tunnel/trusted-wifi.ts';

const APP = join(import.meta.dirname, '..', '..');

const wifi = (ssid: string | null, bssid: string | null, connection = '1'): NetworkInfo => ({
  connected: true, wifi: true, ssid, bssid, connection, metered: false,
});

test('Urdu, Arabic and emoji Wi-Fi names are trusted only when spelled exactly the same', () => {
  for (const name of ['گھر کا وائی فائی', 'شبكة المنزل', 'Home 🏠', '‮emoH']) {
    const trusted = trustNetwork(wifi(name, 'aa:bb:cc:dd:ee:01'), [])!;
    assert.equal(isTrusted(wifi(name, 'aa:bb:cc:dd:ee:01'), trusted), true, name);
    assert.equal(untrustedNow(wifi(name, 'aa:bb:cc:dd:ee:01'), trusted), false, name);
    assert.equal(isTrusted(wifi(`${name} `, 'aa:bb:cc:dd:ee:01'), trusted), false, name);
  }
  // NFC and NFD spell "café" with different code points: not guessed at, so not trusted (fails closed).
  const nfc = trustNetwork(wifi('café', 'aa:bb:cc:dd:ee:02'), [])!;
  assert.equal(isTrusted(wifi('café', 'aa:bb:cc:dd:ee:02'), nfc), false);
});

test('a stored list with an access point in another case or a junk entry never widens trust', () => {
  const stored = parseTrustedNetworks([
    { ssid: 'Home', bssids: ['AA:BB:CC:DD:EE:01', '', 7, null] },
    { ssid: '', bssids: ['aa:bb:cc:dd:ee:01'] },
    { ssid: 'Home', bssids: [] },
    'Home',
    null,
  ]);
  assert.deepEqual(stored, [{ ssid: 'Home', bssids: ['AA:BB:CC:DD:EE:01'] }]);
  assert.equal(isTrusted(wifi('Home', 'aa:bb:cc:dd:ee:01'), stored), false);
  assert.equal(isTrusted(wifi('Home', null), stored), false);
  assert.equal(isTrusted(wifi(null, 'AA:BB:CC:DD:EE:01'), stored), false);
});

test('Shields warns on mobile data and an unreadable Wi-Fi, and says nothing with no network', () => {
  const trusted = trustNetwork(wifi('Home', 'aa:bb:cc:dd:ee:01'), [])!;
  assert.equal(untrustedNow({ connected: true, wifi: false, ssid: null, bssid: null, connection: '2', metered: true }, trusted), true);
  assert.equal(untrustedNow(wifi(null, null), trusted), true);
  assert.equal(untrustedNow({ connected: false, wifi: false, ssid: null, bssid: null, connection: null, metered: false }, trusted), false);
  // HomeNet's yes never trusts mobile data.
  assert.equal(untrustedNow({ connected: true, wifi: false, ssid: null, bssid: null, connection: '2', metered: false }, trusted, true), true);
});

test('auto-connect decides again when the connection changes, even with the same hidden name', () => {
  const input = { enabled: true, trusted: [], tunnelState: 'disconnected' as const, scanning: false };
  const first = autoConnectDecision(null, { ...input, network: wifi(null, null, '10') });
  assert.equal(first.connect, true);
  assert.equal(autoConnectDecision(first.key, { ...input, network: wifi(null, null, '10') }).connect, false);
  assert.equal(autoConnectDecision(first.key, { ...input, network: wifi(null, null, '11') }).connect, true);
  // A tunnel already up or on its way is never started again.
  for (const tunnelState of ['connecting', 'connected', 'reasserting', 'disconnecting'] as const) {
    assert.equal(autoConnectDecision(null, { ...input, tunnelState, network: wifi(null, null, '12') }).connect, false, tunnelState);
  }
});

test('the kill switch view never reads as off while the block is held', () => {
  for (const state of ['disconnected', 'connecting', 'disconnecting', 'error'] as const) {
    for (const scanning of [true, false]) {
      assert.notEqual(killSwitchView(state, true, scanning), 'off', `${state} scanning=${scanning}`);
    }
  }
});

const settingsFile = (settings: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
  JSON.stringify({ kind: 'tunnelwall-settings', schema: 1, exportedAt: 1, settings, ...extra });

const VALID = {
  killSwitchEnabled: true, trustedWifiEnabled: false, shieldsEnabled: false, homeTrustEnabled: false,
  disallowedApps: [], dataCycleDay: 1, dataCapBytes: null, firewallRules: [],
};

test('the settings file takes at most 2000 apps and 2000 rules', () => {
  const apps = (n: number) => Array.from({ length: n }, (_, i) => `com.example.app${i}`);
  assert.equal(parseExportJson(settingsFile({ ...VALID, disallowedApps: apps(2000) })).ok, true);
  assert.equal(parseExportJson(settingsFile({ ...VALID, disallowedApps: apps(2001) })).ok, false);
  const rules = (n: number) => apps(n).map((pkg) => ({ pkg, rule: 'block_always' }));
  assert.equal(parseExportJson(settingsFile({ ...VALID, firewallRules: rules(2000) })).ok, true);
  assert.equal(parseExportJson(settingsFile({ ...VALID, firewallRules: rules(2001) })).ok, false);
});

test('lookalike files are refused: inherited keys, fractional or string numbers, non-ASCII package names, allow rules', () => {
  const refused = [
    JSON.stringify({ kind: 'tunnelwall-settings', schema: 1, settings: { __proto__: VALID } }),
    `{"kind":"tunnelwall-settings","schema":1,"settings":{"__proto__":${JSON.stringify(VALID)}}}`,
    settingsFile(VALID, { schema: 1.5 }),
    settingsFile(VALID, { schema: '1' }),
    settingsFile({ ...VALID, dataCycleDay: 1.5 }),
    settingsFile({ ...VALID, dataCycleDay: 32 }),
    settingsFile({ ...VALID, dataCapBytes: 0 }),
    settingsFile({ ...VALID, dataCapBytes: 2 ** 53 }),
    settingsFile({ ...VALID, dataCapBytes: '1024' }),
    settingsFile({ ...VALID, killSwitchEnabled: 'true' }),
    settingsFile({ ...VALID, disallowedApps: ['com.example.اردو'] }),
    settingsFile({ ...VALID, disallowedApps: ['com.example.app\u0000'] }),
    settingsFile({ ...VALID, firewallRules: [{ pkg: 'com.example.app', rule: 'allow' }] }),
    settingsFile({ ...VALID, firewallRules: [null] }),
    '[]',
    '',
  ];
  for (const text of refused) assert.equal(parseExportJson(text).ok, false, text.slice(0, 120));
  assert.equal(parseExportJson(settingsFile(VALID)).ok, true);
});

const installed = (pkgs: string[]): AppRule[] => pkgs.map((pkg, i) => ({ uid: 10_000 + i, pkg, label: pkg, rule: 'allow' }));

test('an import never puts TunnelWall itself outside the tunnel or behind a firewall rule', async () => {
  const file: SettingsExport = {
    ...VALID,
    disallowedApps: [OWN_PACKAGE, 'org.example.browser'],
    firewallRules: [{ pkg: OWN_PACKAGE, rule: 'block_always' }, { pkg: 'org.example.browser', rule: 'block_on_mobile' }],
  };
  const plan = planImport(file, DEFAULT_SETTINGS, installed([OWN_PACKAGE, 'org.example.browser']));
  assert.deepEqual(plan.addApps, ['org.example.browser']);
  assert.deepEqual(plan.rules.map((r) => r.pkg), ['org.example.browser']);
  const set: number[] = [];
  let apps: readonly string[] = [];
  await applyImport(plan, DEFAULT_SETTINGS, {
    async setDisallowedApps(next) { apps = next; },
    async setDataBudget() {},
    async setHomeTrustEnabled() {},
    async setKillSwitchEnabled() { assert.fail('kill switch changed without confirmation'); },
  }, async (uid) => { set.push(uid); }, false);
  assert.equal(apps.includes(OWN_PACKAGE), false);
  assert.deepEqual(set, [10_001]);
});

test('an import of a file with everything on starts nothing and leaves Trusted Wi-Fi, Shields and the kill switch alone', async () => {
  const current: TunnelSettings = { ...DEFAULT_SETTINGS, killSwitchEnabled: false };
  const file: SettingsExport = { ...VALID, killSwitchEnabled: true, trustedWifiEnabled: true, shieldsEnabled: true };
  const plan = planImport(file, current, null);
  assert.deepEqual(plan.leftOff, ['Trusted Wi-Fi', 'Shields']);
  assert.equal(plan.killSwitchFromFile, true);
  const calls: string[] = [];
  const result = await applyImport(plan, current, {
    async setDisallowedApps() { calls.push('apps'); },
    async setDataBudget() { calls.push('budget'); },
    async setHomeTrustEnabled() { calls.push('home'); },
    async setKillSwitchEnabled() { calls.push('kill'); },
  }, async () => { calls.push('rule'); }, false);
  assert.deepEqual(calls, ['budget']);
  assert.equal(result.killSwitchChanged, false);
});

test('a round trip of the export keeps Wi-Fi names out even when they look like package names', () => {
  const settings: TunnelSettings = {
    ...DEFAULT_SETTINGS,
    trustedNetworks: [{ ssid: 'com.home.wifi', bssids: ['aa:bb:cc:dd:ee:03'] }, { ssid: 'گھر', bssids: ['aa:bb:cc:dd:ee:04'] }],
  };
  const text = buildExportJson(settings, null, 1);
  for (const secret of ['com.home.wifi', 'گھر', 'aa:bb:cc:dd:ee']) assert.equal(text.includes(secret), false, secret);
});

test('a passphrase of twelve emoji or Urdu letters counts as twelve characters', () => {
  assert.equal(passphraseProblem('🔐'.repeat(12), '🔐'.repeat(12)), null);
  assert.notEqual(passphraseProblem('🔐'.repeat(11), '🔐'.repeat(11)), null);
  assert.equal(passphraseProblem('میراپاسورڈلم', 'میراپاسورڈلم'), null);
  assert.notEqual(passphraseProblem('میراپاسورڈل', 'میراپاسورڈل'), null);
});

function sources(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === 'build' || name === 'node_modules' || name.startsWith('.')) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) sources(path, out);
    else if (/\.(kt|java|swift)$/.test(name)) out.push(path);
  }
  return out;
}

test('no native source calls the VPN bypass opt-out, and the block keeps only TunnelWall outside', () => {
  const files = [...sources(join(APP, 'android', 'app', 'src', 'main')), ...sources(join(APP, 'modules', 'open-tunnel-native'))];
  assert.ok(files.length > 10);
  for (const file of files) assert.equal(/allowBypass\s*\(/.test(readFileSync(file, 'utf8')), false, file);
  const service = readFileSync(join(APP, 'android', 'app', 'src', 'main', 'java', 'com', 'opentunnel', 'open_tunnel_vpn', 'OpenTunnelVpnService.kt'), 'utf8');
  const holdBlock = service.slice(service.indexOf('private fun holdBlock()'), service.indexOf('private fun releaseBlock()'));
  assert.match(holdBlock, /\.addRoute\("0\.0\.0\.0", 0\)/);
  assert.match(holdBlock, /\.addRoute\("::", 0\)/);
  assert.deepEqual([...holdBlock.matchAll(/addDisallowedApplication\(([^)]*)\)/g)].map((m) => m[1]), ['packageName']);
});
