import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ANDROID_PACKAGES, SIGNING_CERT_SHA256 } from '@apps-hub/store-manifest';
import { SIBLING_PACKAGES, type HealthAppId } from '@apps-hub/app-link-contract';
import {
  AUTOSTART_STEPS,
  SERVICES,
  accessibilitySeen,
  appHealth,
  healthApps,
  healthPill,
  listenerSeen,
  needsAutostart,
  parseHealthRow,
  reconcile,
  serviceEnabled,
  type HealthApp,
} from '../health.ts';

const NOW = Date.UTC(2026, 10, 24);
const app = (id: HealthAppId): HealthApp => ({ id, packageName: ANDROID_PACKAGES[id] });
const DEPUTY = 'com.haroon.deputy/expo.modules.deputyagent.android.DeputyAccessibilityService';
const HALO_LISTENER = 'com.haroon.halo/expo.modules.haloengine.android.HaloListener';
const row = (over: Record<string, unknown> = {}) => ({ app_id: 'deputy', accessibility: 1, listener: null, ai_source: 'hub', last_seen_at: NOW - 1000, ...over });

test('lists installed apps from the package table, HomeNet and TunnelWall included, never the Store or notch', () => {
  const all = healthApps(() => true).map((a) => a.id);
  assert.ok(all.includes('netlens') && all.includes('open-tunnel') && all.includes('ai-hub'));
  assert.ok(!all.includes('store' as HealthAppId) && !all.includes('notch' as HealthAppId));
  assert.deepEqual(healthApps((p) => p === 'app.netlens' || p === 'com.haroon.store'), [{ id: 'netlens', packageName: 'app.netlens' }]);
});

test('every health app id is a sibling with the same package, so native queryHealth finds its expected package by id', () => {
  for (const a of healthApps(() => true)) assert.equal(SIBLING_PACKAGES[a.id], a.packageName, a.id);
});

test('parses the secure setting like Deputy does: full and short component names, exact match', () => {
  assert.equal(serviceEnabled(`a.b/.X:${DEPUTY}`, 'com.haroon.deputy', 'expo.modules.deputyagent.android.DeputyAccessibilityService'), true);
  assert.equal(serviceEnabled('com.haroon.deputy/.android.Svc', 'com.haroon.deputy', 'com.haroon.deputy.android.Svc'), true);
  assert.equal(serviceEnabled(`${DEPUTY}Extra`, 'com.haroon.deputy', 'expo.modules.deputyagent.android.DeputyAccessibilityService'), false);
  assert.equal(serviceEnabled('com.haroon.deputyx/expo.modules.deputyagent.android.DeputyAccessibilityService', 'com.haroon.deputy', 'expo.modules.deputyagent.android.DeputyAccessibilityService'), false);
  assert.equal(serviceEnabled('', 'com.haroon.deputy', 'x'), false);
});

test('accessibility unset means off; a refused listener read means unknown, not off', () => {
  assert.equal(accessibilitySeen(DEPUTY, app('deputy')), 'on');
  assert.equal(accessibilitySeen(null, app('deputy')), 'off');
  assert.equal(accessibilitySeen(DEPUTY, app('netlens')), 'none');
  assert.equal(listenerSeen(null, app('halo')), 'unknown');
  assert.equal(listenerSeen('', app('halo')), 'off');
  assert.equal(listenerSeen(HALO_LISTENER, app('halo')), 'on');
  assert.equal(listenerSeen(HALO_LISTENER, app('deputy')), 'none');
});

test('accepts the contract sample rows for their own app', () => {
  const samples = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../../../../packages/app-link-contract/fixtures/app-health-rows.sample.json'), 'utf8')) as { app_id: HealthAppId }[];
  for (const s of samples) assert.deepEqual(parseHealthRow([s], s.app_id, NOW), s);
});

test('anything off-contract is no report', () => {
  const bad: [string, unknown][] = [
    ['not a list', row()],
    ['no rows', []],
    ['two rows', [row(), row()]],
    ['other app', [row({ app_id: 'halo' })]],
    ['flag 2', [row({ accessibility: 2 })]],
    ['flag as text', [row({ listener: '1' })]],
    ['unknown ai source', [row({ ai_source: 'openai' })]],
    ['heartbeat before 2024', [row({ last_seen_at: 5 })]],
    ['heartbeat in the future', [row({ last_seen_at: NOW + 2 * 86_400_000 })]],
    ['heartbeat as text', [row({ last_seen_at: '1764000000000' })]],
    ['extra column', [row({ note: 'x' })]],
    ['missing column', [{ app_id: 'deputy', accessibility: 1, listener: null, ai_source: 'hub' }]],
    ['null row', [null]],
  ];
  for (const [why, rows] of bad) assert.equal(parseHealthRow(rows, 'deputy', NOW), null, why);
  assert.deepEqual(parseHealthRow([row({ last_seen_at: null })], 'deputy', NOW)?.last_seen_at, null);
});

test('settings first, report second, disagreement is not sure', () => {
  assert.equal(reconcile('on', undefined), 'on');
  assert.equal(reconcile('on', 1), 'on');
  assert.equal(reconcile('on', null), 'on');
  assert.equal(reconcile('off', 1), 'not-sure');
  assert.equal(reconcile('on', 0), 'not-sure');
  assert.equal(reconcile('unknown', 1), 'on');
  assert.equal(reconcile('unknown', undefined), 'unknown');
  assert.equal(reconcile('none', 0), 'off');
  assert.equal(reconcile('none', null), null);
});

test('plain words per app: on, off with what to do, not reported, AI source', () => {
  const ok = appHealth(app('deputy'), 'Deputy', { accessibility: DEPUTY, listeners: null }, row() as never);
  assert.deepEqual(ok.lines.map((l) => l.label), ['Accessibility: on', 'AI: from AI hub']);
  assert.equal(ok.needsLook, false);

  const off = appHealth(app('deputy'), 'Deputy', { accessibility: '', listeners: null }, null);
  assert.deepEqual(off.lines.map((l) => l.label), ['Accessibility: off', 'Not reported']);
  assert.equal(off.lines[0].fix, 'accessibility');
  assert.match(off.lines[0].todo ?? '', /turn it on/);
  assert.equal(off.needsLook, true);

  const halo = appHealth(app('halo'), 'Halo', { accessibility: '', listeners: null }, parseHealthRow([row({ app_id: 'halo', accessibility: 1, listener: 1, ai_source: 'none' })], 'halo', NOW));
  assert.deepEqual(halo.lines.map((l) => l.label), ['Accessibility: not sure', 'Notification access: on', 'AI: none']);

  const blocked = appHealth(app('inflow'), 'Inflow', { accessibility: null, listeners: null }, null);
  assert.deepEqual(blocked.lines.map((l) => [l.label, l.tone]), [['Notification access: unknown', 'neutral'], ['Not reported', 'neutral']]);
  assert.equal(blocked.needsLook, false);

  const homenet = appHealth(app('netlens'), 'HomeNet', { accessibility: DEPUTY, listeners: HALO_LISTENER }, null);
  assert.deepEqual(homenet.lines.map((l) => l.label), ['Not reported']);
  assert.equal(needsAutostart(app('netlens')), true);
  assert.equal(needsAutostart(app('open-tunnel')), true);
  assert.equal(needsAutostart(app('strongroom')), false);
  assert.equal(needsAutostart(app('ai-hub')), false);
  assert.equal(needsAutostart(app('pdf-editor')), false);
  assert.equal(needsAutostart(app('halo')), true);
  assert.match(AUTOSTART_STEPS, /Autostart/);
});

test('copy has no engineering words', () => {
  const all = [
    appHealth(app('halo'), 'Halo', { accessibility: '', listeners: null }, null),
    appHealth(app('halo'), 'Halo', { accessibility: '', listeners: '' }, parseHealthRow([row({ app_id: 'halo', accessibility: 1, listener: 1 })], 'halo', NOW)),
  ].flatMap((h) => h.lines.flatMap((l) => [l.label, l.todo ?? '']));
  for (const text of [...all, AUTOSTART_STEPS]) assert.doesNotMatch(text, /Settings\.Secure|provider|share|null|component|SecurityException|uid/i, text);
});

test('the service table matches each app manifest and package', () => {
  const root = path.join(import.meta.dirname, '../../../..');
  const dirs: Record<string, string> = { deputy: 'deputy', clipboard: 'clipboard', halo: 'halo', inflow: 'inflow' };
  for (const [id, services] of Object.entries(SERVICES)) {
    const appDir = path.join(root, 'apps', dirs[id]);
    const appJson = JSON.parse(fs.readFileSync(path.join(appDir, 'app.json'), 'utf8')) as { expo: { android: { package: string } } };
    assert.equal(appJson.expo.android.package, ANDROID_PACKAGES[id as keyof typeof ANDROID_PACKAGES], id);
    const modules = path.join(appDir, 'modules');
    const tags = fs.readdirSync(modules)
      .map((m) => path.join(modules, m, 'android/src/main/AndroidManifest.xml'))
      .filter((f) => fs.existsSync(f))
      .flatMap((f) => fs.readFileSync(f, 'utf8').match(/<service\b[^>]*>/g) ?? []);
    const bound = (cls: string, perm: string) => tags.some((t) => t.includes(`android:name="${cls}"`) && t.includes(`android:permission="android.permission.${perm}"`));
    if (services.accessibility) assert.ok(bound(services.accessibility, 'BIND_ACCESSIBILITY_SERVICE'), `${id} accessibility`);
    if (services.listener) assert.ok(bound(services.listener, 'BIND_NOTIFICATION_LISTENER_SERVICE'), `${id} listener`);
  }
});

test('row edges: exact heartbeat bounds, non-finite numbers, lookalike ids and a mismatch shown as not sure', () => {
  const ok = (over: Record<string, unknown>) => parseHealthRow([row(over)], 'deputy', NOW) !== null;
  assert.equal(ok({ last_seen_at: Date.UTC(2024, 0, 1) }), true);
  assert.equal(ok({ last_seen_at: Date.UTC(2024, 0, 1) - 1 }), false);
  assert.equal(ok({ last_seen_at: NOW + 86_400_000 }), true);
  assert.equal(ok({ last_seen_at: NOW + 86_400_001 }), false);
  for (const v of [Number.NaN, Number.POSITIVE_INFINITY, 1.5, 2 ** 53]) assert.equal(ok({ last_seen_at: v }), false, String(v));
  for (const v of [Number.NaN, 0.5, -1]) assert.equal(ok({ accessibility: v }), false, String(v));
  for (const id of ['Deputy', 'deputy ', 'dеputy', 'deputy​', '']) assert.equal(ok({ app_id: id }), false, JSON.stringify(id));
  for (const s of ['Hub', ' hub', 'هب', '']) assert.equal(ok({ ai_source: s }), false, JSON.stringify(s));
  assert.equal(parseHealthRow([row()], 'halo', NOW), null);
  // Settings say off, the app says on: the screen says "not sure" and asks to open the app once.
  const h = appHealth(app('deputy'), 'Deputy', { accessibility: '', listeners: null }, parseHealthRow([row({ accessibility: 1 })], 'deputy', NOW));
  assert.deepEqual(h.lines[0], { label: 'Accessibility: not sure', tone: 'warn', todo: 'This phone and Deputy disagree. Open Deputy once, then come back here.', fix: 'accessibility' });
  assert.equal(h.needsLook, true);
});

test('the secure setting tolerates junk around entries and never matches a prefix or another package', () => {
  const cls = SERVICES.deputy!.accessibility!;
  assert.equal(serviceEnabled(`:${DEPUTY}::`, 'com.haroon.deputy', cls), true);
  assert.equal(serviceEnabled(`${DEPUTY}X`, 'com.haroon.deputy', cls), false);
  assert.equal(serviceEnabled(`com.haroon.deputyX/${cls}`, 'com.haroon.deputy', cls), false);
  assert.equal(serviceEnabled('com.haroon.deputy/.android.DeputyAccessibilityService', 'com.haroon.deputy', 'com.haroon.deputy.android.DeputyAccessibilityService'), true);
  assert.equal(serviceEnabled('', 'com.haroon.deputy', cls), false);
});

// The background update check now names packages from this native table (UpdateNotices.packageFor), so an app missing
// from it would never be announced: every installable id but the Store and the retired notch must be there.
test('the native sibling table covers every installable app with the same package', () => {
  const kt = fs.readFileSync(path.join(import.meta.dirname, '../../modules/store-installer/android/src/main/java/expo/modules/storeinstaller/applink/AppLinkTarget.kt'), 'utf8');
  const consts = Object.fromEntries([...kt.matchAll(/const val (\w+) = "([^"]+)"/g)].map((m) => [m[1]!, m[2]!]));
  const table = Object.fromEntries([...kt.matchAll(/"([a-z-]+)" to (\w+)/g)].map((m) => [m[1]!, consts[m[2]!]]));
  const expected = Object.fromEntries(Object.entries(ANDROID_PACKAGES).filter(([id]) => id !== 'store' && id !== 'notch'));
  assert.deepEqual(table, expected);
});

test("the background update check's pinned key is the Store's pinned key", () => {
  const kt = fs.readFileSync(path.join(import.meta.dirname, '../../modules/store-installer/android/src/main/java/expo/modules/storeinstaller/core/UpdateNotices.kt'), 'utf8');
  assert.equal(/const val SIGNING_CERT_SHA256 = "([0-9a-f]{64})"/.exec(kt)?.[1], SIGNING_CERT_SHA256);
});

// L2: Halo's accessibility service is the Notch, which is optional: off is not a missing setting. Halo reports null then.
test('L2: an optional feature that is off is not a warning', () => {
  const settings = { accessibility: '', listeners: HALO_LISTENER };
  const report = parseHealthRow([row({ app_id: 'halo', accessibility: null, listener: 1, ai_source: 'none' })], 'halo', NOW);
  assert.ok(report);
  for (const r of [report, null]) {
    const halo = appHealth(app('halo'), 'Halo', settings, r);
    assert.equal(halo.needsLook, false);
    assert.deepEqual([halo.lines[0].label, halo.lines[0].tone, halo.lines[0].fix], ['Notch: off', 'neutral', 'accessibility']);
    assert.match(halo.lines[0].todo ?? '', /^Only if you want the Notch.*tap Notch/);
  }
  assert.equal(appHealth(app('halo'), 'Halo', { ...settings, listeners: '' }, report).needsLook, true, 'the listener is still needed');
  assert.equal(appHealth(app('deputy'), 'Deputy', { accessibility: '', listeners: null }, null).needsLook, true, 'not optional');
});

test('a Notch that was on and went off is a warning, with the way back and the way to leave it off', () => {
  const settings = { accessibility: '', listeners: HALO_LISTENER };
  const report = parseHealthRow([row({ app_id: 'halo', accessibility: 0, listener: 1, ai_source: 'none' })], 'halo', NOW);
  const halo = appHealth(app('halo'), 'Halo', settings, report);
  assert.equal(halo.needsLook, true);
  assert.deepEqual([halo.lines[0].label, halo.lines[0].tone, halo.lines[0].fix], ['Notch: turned off', 'warn', 'accessibility']);
  assert.match(halo.lines[0].todo ?? '', /^It was on before\..*Downloaded apps, tap Notch.*open Halo and tap Keep it off\.$/);
  // Turned on since Halo last looked: the phone's own list wins.
  const on = appHealth(app('halo'), 'Halo', { ...settings, accessibility: `${app('halo').packageName}/${SERVICES.halo!.accessibility}` }, parseHealthRow([row({ app_id: 'halo', accessibility: 1, listener: 1, ai_source: 'none' })], 'halo', NOW));
  assert.equal(on.needsLook, false);
});

// S3: the Store cannot read Autostart, so it never says All set while that is unchecked and the steps were not opened.
test('S3: no All set while Autostart is unchecked', () => {
  assert.deepEqual(healthPill(app('netlens'), false, false), { label: 'Check Autostart', tone: 'neutral' });
  assert.deepEqual(healthPill(app('netlens'), false, true), { label: 'All set', tone: 'ok' });
  assert.deepEqual(healthPill(app('strongroom'), false, false), { label: 'All set', tone: 'ok' });
  assert.deepEqual(healthPill(app('halo'), true, true), { label: 'Needs a look', tone: 'warn' });
  const screen = fs.readFileSync(path.join(import.meta.dirname, '../HealthScreen.tsx'), 'utf8');
  assert.match(screen, /healthPill\(app, health\.needsLook, steps\.includes\(app\.id\)\)/);
  assert.match(screen, /Store cannot check Autostart on this phone\./);
});
