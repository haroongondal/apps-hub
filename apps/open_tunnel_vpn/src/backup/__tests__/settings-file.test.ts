/** B2 settings file: what is exported, how a read-back file is checked, and what an import may change (node --test). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';

import type { AppRule, FirewallRuleKind } from 'open-tunnel-native';

import { AppSettingsStore, DEFAULT_SETTINGS, type TunnelSettings } from '../../data/settings-store.ts';
import { nodeSqliteDriver } from '../../data/sqlite-driver.ts';
import { OWN_PACKAGE } from '../../tunnel/own-package.ts';
import {
  EXPORT_KIND,
  applyImport,
  buildExportJson,
  describePlan,
  describeResult,
  exportFileName,
  parseExportJson,
  passphraseProblem,
  planImport,
  type SettingsExport,
} from '../settings-file.ts';

const OLD_PHONE: TunnelSettings = {
  ...DEFAULT_SETTINGS,
  killSwitchEnabled: false,
  disallowedApps: ['org.mozilla.firefox', 'com.example.updater', 'not a package'],
  lastNodeId: 'abc123',
  firewallConsented: true,
  trustedWifiEnabled: true,
  trustedNetworks: [{ ssid: 'Home 5G', bssids: ['aa:bb:cc:dd:ee:ff'] }],
  shieldsEnabled: true,
  homeTrustEnabled: true,
  dataCycleDay: 31,
  dataCapBytes: 2 * 1024 ** 3,
};

const rule = (uid: number, pkg: string, kind: FirewallRuleKind): AppRule => ({ uid, pkg, label: pkg, rule: kind });

const OLD_RULES: AppRule[] = [
  rule(10100, 'com.example.game', 'block_always'),
  rule(10101, 'com.example.video', 'block_on_mobile'),
  rule(10102, 'com.example.mail', 'allow'),
  rule(10103, 'uid:10103', 'block_always'),
];

function exported(): SettingsExport {
  const parsed = parseExportJson(buildExportJson(OLD_PHONE, OLD_RULES, 1_700_000_000_000));
  assert.equal(parsed.ok, true);
  return (parsed as { ok: true; data: SettingsExport }).data;
}

test('the export holds the switches, lists, budget and non-allow rules, and nothing else', () => {
  const text = buildExportJson(OLD_PHONE, OLD_RULES, 1_700_000_000_000);
  const raw = JSON.parse(text);
  assert.equal(raw.kind, EXPORT_KIND);
  assert.equal(raw.schema, 1);
  assert.deepEqual(raw.settings, {
    killSwitchEnabled: false,
    trustedWifiEnabled: true,
    shieldsEnabled: true,
    homeTrustEnabled: true,
    disallowedApps: ['org.mozilla.firefox', 'com.example.updater'],
    dataCycleDay: 31,
    dataCapBytes: 2 * 1024 ** 3,
    firewallRules: [
      { pkg: 'com.example.game', rule: 'block_always' },
      { pkg: 'com.example.video', rule: 'block_on_mobile' },
    ],
  });
  // Wi-Fi names and access points, the last relay, firewall consent and UIDs never go in the file.
  for (const secret of ['Home 5G', 'aa:bb:cc', 'abc123', 'firewallConsented', 'lastNodeId', 'trustedNetworks', '10100']) {
    assert.equal(text.includes(secret), false, `${secret} is in the file`);
  }
});

test('without the app list the export still holds the settings and no rules', () => {
  const raw = JSON.parse(buildExportJson(OLD_PHONE, null, 1));
  assert.deepEqual(raw.settings.firewallRules, []);
  assert.equal(raw.settings.killSwitchEnabled, false);
});

test('a file read back round-trips', () => {
  const data = exported();
  assert.equal(data.killSwitchEnabled, false);
  assert.deepEqual(data.disallowedApps, ['org.mozilla.firefox', 'com.example.updater']);
  assert.equal(data.firewallRules.length, 2);
});

test('other files, newer files and broken files are refused', () => {
  assert.deepEqual(parseExportJson('not json'), { ok: false, reason: 'damaged' });
  assert.deepEqual(parseExportJson('[]'), { ok: false, reason: 'not-tunnelwall' });
  assert.deepEqual(parseExportJson(JSON.stringify({ kind: 'strongroom', schema: 1 })), { ok: false, reason: 'not-tunnelwall' });
  const good = JSON.parse(buildExportJson(OLD_PHONE, OLD_RULES, 1));
  assert.deepEqual(parseExportJson(JSON.stringify({ ...good, schema: 2 })), { ok: false, reason: 'newer' });
  assert.deepEqual(parseExportJson(JSON.stringify({ ...good, schema: 0 })), { ok: false, reason: 'damaged' });
  const broken = (settings: Record<string, unknown>) =>
    parseExportJson(JSON.stringify({ ...good, settings: { ...good.settings, ...settings } }));
  assert.equal(broken({ killSwitchEnabled: 'false' }).ok, false);
  assert.equal(broken({ disallowedApps: ['ok.app', '; rm -rf'] }).ok, false);
  assert.equal(broken({ dataCycleDay: 32 }).ok, false);
  assert.equal(broken({ dataCapBytes: -5 }).ok, false);
  assert.equal(broken({ firewallRules: [{ pkg: 'com.a.b', rule: 'allow' }] }).ok, false);
  assert.equal(broken({ firewallRules: [{ pkg: 'com.a.b', rule: 'BLOCK_ALWAYS' }] }).ok, false);
  // Unknown extra fields from a later version of the same schema are ignored.
  assert.equal(broken({ somethingNew: 1 }).ok, true);
});

test('passphrases need 12 characters and must match', () => {
  assert.match(passphraseProblem('short', 'short') ?? '', /12 characters/);
  assert.match(passphraseProblem('eleven char', 'eleven char') ?? '', /12 characters/);
  assert.match(passphraseProblem('twelve chars', 'twelve charz') ?? '', /match/);
  assert.equal(passphraseProblem('twelve chars', 'twelve chars'), null);
  assert.equal(exportFileName(new Date(2026, 11, 2)), 'TunnelWall settings 2026-12-02.tunnelwall');
});

const NEW_PHONE_APPS: AppRule[] = [
  rule(10200, 'org.mozilla.firefox', 'allow'),
  rule(10201, 'com.example.game', 'allow'),
  rule(10202, OWN_PACKAGE, 'allow'),
];

test('the plan matches apps by package on the new phone and leaves out missing ones', () => {
  const plan = planImport(exported(), DEFAULT_SETTINGS, NEW_PHONE_APPS);
  assert.deepEqual(plan.addApps, ['org.mozilla.firefox']);
  assert.equal(plan.appsSkipped, 1);
  assert.deepEqual(plan.rules, [{ uid: 10201, pkg: 'com.example.game', rule: 'block_always' }]);
  assert.equal(plan.rulesSkipped, 1);
  assert.equal(plan.killSwitchFromFile, false);
  assert.deepEqual(plan.leftOff, ['Trusted Wi-Fi', 'Shields']);
  const lines = describePlan(plan, DEFAULT_SETTINGS).join('\n');
  assert.match(lines, /adds 1 app\./);
  assert.match(lines, /sets 1 rule\./);
  assert.match(lines, /2 apps or rules for apps that aren't installed here/);
  assert.match(lines, /billing day 31, a cap of 2 GB/);
  assert.match(lines, /Trusted Wi-Fi and Shields were on in the file but stay off/);
});

test('without an app list nothing app-related is planned', () => {
  const plan = planImport(exported(), DEFAULT_SETTINGS, null);
  assert.deepEqual(plan.addApps, []);
  assert.deepEqual(plan.rules, []);
  assert.equal(plan.appsSkipped + plan.rulesSkipped, 4);
  assert.match(describePlan(plan, DEFAULT_SETTINGS).join('\n'), /can't read the app list/);
});

function openStore(): AppSettingsStore {
  return new AppSettingsStore(nodeSqliteDriver(DatabaseSync)(':memory:'));
}

test('apply never switches on Trusted Wi-Fi or Shields and keeps the kill switch until confirmed', async () => {
  const store = openStore();
  await store.setDisallowedApps(['com.example.bank']);
  const current = await store.loadSettings();
  const plan = planImport(exported(), current, NEW_PHONE_APPS);
  const set: [number, FirewallRuleKind][] = [];
  const result = await applyImport(plan, current, store, async (uid, kind) => void set.push([uid, kind]), false);
  const after = await store.loadSettings();
  assert.equal(after.killSwitchEnabled, true);
  assert.equal(after.trustedWifiEnabled, false);
  assert.equal(after.shieldsEnabled, false);
  assert.equal(after.homeTrustEnabled, true);
  assert.deepEqual(after.trustedNetworks, []);
  assert.equal(after.lastNodeId, null);
  assert.equal(after.firewallConsented, false);
  assert.deepEqual(after.disallowedApps, ['com.example.bank', 'org.mozilla.firefox']);
  assert.equal(after.dataCycleDay, 31);
  assert.equal(after.dataCapBytes, 2 * 1024 ** 3);
  assert.deepEqual(set, [[10201, 'block_always']]);
  assert.deepEqual(result, { appsAdded: 1, rulesSet: 1, rulesFailed: 0, killSwitchChanged: false });
  assert.match(describeResult(result), /Nothing was connected/);
});

test('the kill switch follows the file only when the owner confirms', async () => {
  const store = openStore();
  const current = await store.loadSettings();
  const plan = planImport(exported(), current, NEW_PHONE_APPS);
  const result = await applyImport(plan, current, store, async () => undefined, true);
  assert.equal((await store.loadSettings()).killSwitchEnabled, false);
  assert.equal(result.killSwitchChanged, true);
  assert.match(describeResult(result), /changed the kill switch/);
});

test('a rule that fails to set is counted, the rest still apply', async () => {
  const store = openStore();
  const current = await store.loadSettings();
  const apps = [...NEW_PHONE_APPS, rule(10203, 'com.example.video', 'allow')];
  const plan = planImport(exported(), current, apps);
  const result = await applyImport(
    plan,
    current,
    store,
    async (uid) => {
      if (uid === 10201) throw new Error('firewall call failed');
    },
    false,
  );
  assert.equal(result.rulesSet, 1);
  assert.equal(result.rulesFailed, 1);
  assert.match(describeResult(result), /1 rule couldn't be set/);
});
