// Wave 16 fuzz: TunnelWall's settings file after Kotlin opened it. Mutated files never throw, are refused with a known reason or
// read as a valid export, and an import never switches on Trusted Wi-Fi or Shields, never removes an app and changes the kill switch
// only when the owner confirms.
import test from 'node:test';
import assert from 'node:assert/strict';

import type { AppRule, FirewallRuleKind } from 'open-tunnel-native';

import { cases, hasUnsafeText, mutateJson, mutateText } from '../../../../../packages/app-link-contract/src/__tests__/fuzz.ts';
import { DEFAULT_SETTINGS, type TunnelSettings } from '../../data/settings-store.ts';
import { OWN_PACKAGE } from '../../tunnel/own-package.ts';
import { applyImport, buildExportJson, describePlan, describeResult, isPackageName, parseExportJson, planImport } from '../settings-file.ts';

const rule = (uid: number, pkg: string, kind: FirewallRuleKind): AppRule => ({ uid, pkg, label: pkg, rule: kind });
const OLD_PHONE: TunnelSettings = {
  ...DEFAULT_SETTINGS,
  killSwitchEnabled: false,
  disallowedApps: ['org.mozilla.firefox', 'com.example.updater', OWN_PACKAGE],
  trustedWifiEnabled: true,
  shieldsEnabled: true,
  homeTrustEnabled: true,
  dataCycleDay: 31,
  dataCapBytes: 2 * 1024 ** 3,
};
const OLD_RULES = [rule(10100, 'com.example.game', 'block_always'), rule(10101, 'com.example.video', 'block_on_mobile'), rule(10102, 'com.example.mail', 'allow')];
const GOOD = buildExportJson(OLD_PHONE, OLD_RULES, 1_700_000_000_000);
const HERE: TunnelSettings = { ...DEFAULT_SETTINGS, killSwitchEnabled: true, disallowedApps: ['com.example.bank'], trustedWifiEnabled: false, shieldsEnabled: false };
const INSTALLED = [rule(10200, 'org.mozilla.firefox', 'allow'), rule(10201, 'com.example.game', 'allow'), rule(10202, OWN_PACKAGE, 'allow'), rule(10203, 'com.example.bank', 'allow')];

test('parseExportJson never throws, and a file it reads only holds package names, known rules and a valid budget', async () => {
  let read = 0;
  const applied: Promise<void>[] = [];
  cases(16_301, 3000, (r) => {
    const text = r.chance(0.5) ? JSON.stringify(mutateJson(r, mutateJson(r, JSON.parse(GOOD)))) : mutateText(r, GOOD, '{"kind":"tunnelwall-settings","schema":1}');
    const parsed = parseExportJson(text);
    if (!parsed.ok) {
      assert.ok(['not-tunnelwall', 'newer', 'damaged'].includes(parsed.reason));
      return;
    }
    read++;
    const d = parsed.data;
    assert.ok(d.disallowedApps.every(isPackageName) && new Set(d.disallowedApps).size === d.disallowedApps.length);
    assert.ok(d.firewallRules.every((x) => isPackageName(x.pkg) && (x.rule === 'block_on_mobile' || x.rule === 'block_always')));
    assert.ok(Number.isInteger(d.dataCycleDay) && d.dataCycleDay >= 1 && d.dataCycleDay <= 31);
    assert.ok(d.dataCapBytes === null || (Number.isSafeInteger(d.dataCapBytes) && d.dataCapBytes > 0));
    const current = r.chance(0.5) ? HERE : OLD_PHONE;
    const installed = r.chance(0.1) ? null : INSTALLED;
    const plan = planImport(d, current, installed);
    for (const line of describePlan(plan, current)) assert.ok(!hasUnsafeText(line) && !/NaN|undefined|Infinity/.test(line), line);
    assert.ok(!plan.addApps.includes(OWN_PACKAGE));
    const confirm = r.chance(0.5);
    const calls: string[] = [];
    const target = {
      async setDisallowedApps(apps: readonly string[]) {
        calls.push('apps');
        for (const app of current.disallowedApps) assert.ok(apps.includes(app), 'an import never removes an app');
      },
      async setDataBudget() { calls.push('budget'); },
      async setHomeTrustEnabled() { calls.push('home'); },
      async setKillSwitchEnabled() {
        calls.push('kill');
        assert.ok(confirm, 'the kill switch changes only after the owner confirms');
      },
    };
    applied.push(applyImport(plan, current, target, async () => { if (r.chance(0.1)) throw new Error('no'); }, confirm).then((res) => {
      assert.ok(!hasUnsafeText(describeResult(res)));
      assert.ok(calls.every((c) => ['apps', 'budget', 'home', 'kill'].includes(c)));
    }));
  });
  await Promise.all(applied);
  assert.ok(read > 150, `only ${read} files were read: the fuzz must also reach the good path`);
});
