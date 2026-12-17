import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { CHANGED_PING, LINK_PERMISSION, appHealthShare, assertRowShape, auditManifest, isShareAuthority } from '@apps-hub/app-link-contract';

import { HOME_NOW_MAX_AGE_MS, HOME_NOW_SHARE, NEW_DEVICES_SHARE, WHO_IS_HOME_SHARE } from '../home-shares.ts';

const read = (name: string): unknown => JSON.parse(fs.readFileSync(new URL(`../../fixtures/${name}`, import.meta.url), 'utf8'));

test('who-is-home share equals fixtures/who-is-home.share.json (HomeLinkProviderShareTest reads the same file)', () => {
  const { authority, path, columns, maxRows } = WHO_IS_HOME_SHARE;
  assert.deepEqual(read('who-is-home.share.json'), { authority, path, columns, maxRows });
});

test('new-devices share equals fixtures/new-devices.share.json (HomeLinkProviderShareTest reads the same file)', () => {
  const { authority, path, columns, maxRows } = NEW_DEVICES_SHARE;
  assert.deepEqual(read('new-devices.share.json'), { authority, path, columns, maxRows });
});

test('home-now share equals fixtures/home-now.share.json (HomeNowTest and TunnelWall read the same file)', () => {
  const { authority, path, columns, maxRows } = HOME_NOW_SHARE;
  assert.deepEqual(read('home-now.share.json'), { authority, path, columns, maxRows });
  assert.deepEqual(HOME_NOW_SHARE.types, { on_home: 'int', since: 'long', checked_at: 'long' });
});

test('home-now: a check older than 30 minutes answers 0, and the rules fixture says so for HomeNet and TunnelWall', () => {
  assert.equal(HOME_NOW_MAX_AGE_MS, 30 * 60_000);
  assert.deepEqual(read('home-now.rules.json'), { maxAgeMs: HOME_NOW_MAX_AGE_MS, package: 'app.netlens' });
});

test('every share uses the HomeNet applink authority', () => {
  assert.ok(isShareAuthority(WHO_IS_HOME_SHARE.authority));
  assert.equal(WHO_IS_HOME_SHARE.authority, NEW_DEVICES_SHARE.authority);
  assert.equal(HOME_NOW_SHARE.authority, WHO_IS_HOME_SHARE.authority);
  assert.equal(HOME_NOW_SHARE.uri(), 'content://com.haroon.netlens.applink/home_now');
  assert.equal(WHO_IS_HOME_SHARE.uri(), 'content://com.haroon.netlens.applink/who_is_home');
  assert.equal(NEW_DEVICES_SHARE.uri(), 'content://com.haroon.netlens.applink/new_devices');
});

test('no column names a network detail: no address, MAC, hostname, port or scan field', () => {
  const columns = [...WHO_IS_HOME_SHARE.columns, ...NEW_DEVICES_SHARE.columns, ...HOME_NOW_SHARE.columns];
  for (const c of columns) assert.doesNotMatch(c, /ip|mac|host|port|ssid|bssid|gateway|subnet|scan|addr|name|router|udn|uuid|wifi|network/, c);
});

test('sample rows have exactly the share shape', () => {
  const rows = read('home-share-rows.sample.json') as { who_is_home: unknown[]; new_devices: unknown[]; home_now: unknown[] };
  for (const row of rows.who_is_home) assertRowShape(WHO_IS_HOME_SHARE, row);
  for (const row of rows.new_devices) assertRowShape(NEW_DEVICES_SHARE, row);
  for (const row of rows.home_now) assertRowShape(HOME_NOW_SHARE, row);
  assert.throws(() => assertRowShape(HOME_NOW_SHARE, { on_home: 1, since: 1, checked_at: 1, gateway: '192.168.1.1' }), /extra \[gateway\]/);
  assert.throws(() => assertRowShape(WHO_IS_HOME_SHARE, { person: 'Sara', present: 1, last_seen_at: 1, ip: '192.168.1.2' }), /extra \[ip\]/);
});

test('the netlens-core manifest follows the link rules and the provider serves health from it', () => {
  const xml = fs.readFileSync(new URL('../../../../apps/netlens/modules/netlens-core/android/src/main/AndroidManifest.xml', import.meta.url), 'utf8');
  assert.deepEqual(auditManifest(xml), []);
  const health = appHealthShare('netlens');
  assert.match(xml, new RegExp(`android:authorities="${health.authority.replaceAll('.', '\\.')}"`));
  assert.equal(health.authority, WHO_IS_HOME_SHARE.authority);
  assert.doesNotMatch(xml, /grantUriPermissions|grant-uri-permission/);
});

const kotlin = (file: string): string =>
  fs.readFileSync(new URL(`../../../../apps/netlens/modules/netlens-core/android/src/main/java/expo/modules/netlenscore/${file}`, import.meta.url), 'utf8');

test("HomeNet's health row has the netlens health share's shape", () => {
  const health = appHealthShare('netlens');
  assertRowShape(health, { app_id: 'netlens', accessibility: null, listener: null, ai_source: 'none', last_seen_at: 1764000000000 });
  assertRowShape(health, { app_id: 'netlens', accessibility: null, listener: null, ai_source: 'none', last_seen_at: null });
  assert.match(kotlin('HomeRules.kt'), /arrayOf\("netlens", null, null, "none", lastSeenAt\)/);
});

test('the CHANGED ping is the contract ping: Halo only, the link permission, no extras', () => {
  const rules = kotlin('HomeRules.kt');
  assert.match(rules, new RegExp(`const val ACTION = "${CHANGED_PING.action}"`));
  assert.match(rules, new RegExp(`const val TARGET_PACKAGE = "${CHANGED_PING.targetPackage}"`));
  const work = kotlin('HomeWatchWork.kt');
  const send = work.match(/sendBroadcast\(([^\n]*)\)/)?.[1] ?? '';
  assert.equal(send, 'intent, AppLinkGuard.PERMISSION');
  assert.match(work, /val intent = Intent\(ChangedPing\.ACTION\)\.setPackage\(ChangedPing\.TARGET_PACKAGE\)/);
  assert.match(work, /trusted = \{ AppLinkTarget\.trustedReceiver\(context, intent\) \}/);
  assert.equal(LINK_PERMISSION, 'com.haroon.permission.AUTOPILOT');
  const ping = work.slice(work.indexOf('fun ping('), work.indexOf('\n  }\n', work.indexOf('fun ping(')));
  assert.match(ping, /sendBroadcast/);
  assert.doesNotMatch(ping, /putExtra|setData|setClipData/);
});

test('the HomeNet rows in the cross-app flow fixture fit the shares Halo and Inflow read and carry no address', () => {
  const flow = JSON.parse(fs.readFileSync(new URL('../../../app-link-contract/fixtures/flows/homenet.json', import.meta.url), 'utf8'));
  assert.deepEqual(flow.whoIsHome.columns, [...WHO_IS_HOME_SHARE.columns]);
  assert.deepEqual(flow.newDevices.columns, [...NEW_DEVICES_SHARE.columns]);
  for (const row of flow.whoIsHome.rows) assertRowShape(WHO_IS_HOME_SHARE, row);
  for (const row of flow.newDevices.rows) assertRowShape(NEW_DEVICES_SHARE, row);
  const said = JSON.stringify([flow.whoIsHome.rows, flow.newDevices.rows]);
  assert.doesNotMatch(said, /\d{1,3}(\.\d{1,3}){3}|([0-9a-f]{2}:){5}[0-9a-f]{2}/i);
});
