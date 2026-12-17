import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { CHANGED_PING, LINK_PERMISSION, assertRowShape, auditManifest, isShareAuthority } from '@apps-hub/app-link-contract';

import { SHIELD_SHARE, TUNNEL_HEALTH_SHARE } from '../shield-share.ts';

const read = (name: string): unknown => JSON.parse(fs.readFileSync(new URL(`../../fixtures/${name}`, import.meta.url), 'utf8'));
const APP = '../../../../apps/open_tunnel_vpn/';
const appFile = (rel: string) => fs.readFileSync(new URL(APP + rel, import.meta.url), 'utf8');
const NATIVE = 'modules/open-tunnel-native/android/src/main/';

test('shield share equals fixtures/shield.share.json (TunnelLinkProviderShareTest reads the same file)', () => {
  const { authority, path, columns, maxRows } = SHIELD_SHARE;
  assert.deepEqual(read('shield.share.json'), { authority, path, columns, maxRows });
});

test('health share equals fixtures/tunnel-health.share.json (TunnelLinkProviderShareTest reads the same file)', () => {
  const { authority, path, columns, maxRows } = TUNNEL_HEALTH_SHARE;
  assert.deepEqual(read('tunnel-health.share.json'), { authority, path, columns, maxRows });
});

test('both shares sit on the TunnelWall applink authority', () => {
  assert.ok(isShareAuthority(SHIELD_SHARE.authority));
  assert.equal(SHIELD_SHARE.authority, TUNNEL_HEALTH_SHARE.authority);
  assert.equal(SHIELD_SHARE.uri(), 'content://com.haroon.opentunnel.applink/shield');
  assert.equal(TUNNEL_HEALTH_SHARE.uri(), 'content://com.haroon.opentunnel.applink/health');
});

test('no shield column names the network: no Wi-Fi name, access point, address or location', () => {
  for (const c of SHIELD_SHARE.columns) assert.doesNotMatch(c, /ssid|bssid|ip|mac|addr|host|gateway|dns|name|lat|lon|loc/, c);
});

test('sample rows have exactly the share shape', () => {
  assertRowShape(SHIELD_SHARE, { on: 1, untrusted_now: 1, since: 1764000000000 });
  assertRowShape(TUNNEL_HEALTH_SHARE, { app_id: 'open-tunnel', accessibility: null, listener: null, ai_source: 'none', last_seen_at: null });
  assert.throws(() => assertRowShape(SHIELD_SHARE, { on: 1, untrusted_now: 1, since: 1, ssid: 'Home' }), /extra \[ssid\]/);
});

test('the module and app manifests follow the link rules', () => {
  const module = appFile(`${NATIVE}AndroidManifest.xml`);
  assert.deepEqual(auditManifest(module), []);
  assert.deepEqual(auditManifest(appFile('android/app/src/main/AndroidManifest.xml')), []);
  assert.match(module, /android:authorities="com\.haroon\.opentunnel\.applink"/);
  assert.match(module, new RegExp(`<permission android:name="${LINK_PERMISSION}" android:protectionLevel="signature"`));
  assert.match(module, new RegExp(`<uses-permission android:name="${LINK_PERMISSION}"`));
  assert.doesNotMatch(module, /grantUriPermissions|grant-uri-permission/);
});

test('the Kotlin ping is the contract CHANGED ping: Halo only, guarded by the link permission, no extras', () => {
  const kotlin = appFile(`${NATIVE}java/expo/modules/opentunnelnative/TunnelLinkStore.kt`);
  assert.match(kotlin, new RegExp(`"${CHANGED_PING.action.replaceAll('.', '\\.')}"`));
  assert.equal(CHANGED_PING.targetPackage, 'com.haroon.halo');
  assert.match(kotlin, /Intent\(CHANGED_ACTION\)\.setPackage\(SiblingPackages\.HALO\)/);
  assert.match(kotlin, /AppLinkTarget\.trustedReceiver\(context, intent\)/);
  assert.match(kotlin, /sendBroadcast\(intent, AppLinkGuard\.PERMISSION\)/);
  assert.doesNotMatch(kotlin, /putExtra/);
});

test('the provider serves shield to Halo, Inflow and Deputy only, after AppLinkCaller, and only while Shields is on', () => {
  const provider = appFile(`${NATIVE}java/expo/modules/opentunnelnative/TunnelLinkProvider.kt`);
  const caller = provider.indexOf('AppLinkCaller.allowed(ctx)');
  const reader = provider.indexOf('ShieldLink.shieldReader(ctx.packageManager.getPackagesForUid(Binder.getCallingUid()))');
  assert.ok(caller > 0 && reader > caller, 'the reader check comes after AppLinkCaller');
  assert.match(provider, /if \(reader\) ShieldLink\.shieldRows\(TunnelLinkStore\.shield\(ctx\), TunnelLinkStore\.networkWatched\) else emptyList\(\)/);
  assert.equal(provider.split('ShieldLink.shieldRows(').length - 1, 1);
  const link = appFile(`${NATIVE}java/expo/modules/opentunnelnative/ShieldLink.kt`);
  assert.match(link, /SHIELD_READERS = setOf\("com\.haroon\.halo", "com\.haroon\.inflow", "com\.haroon\.deputy"\)/);
  // shieldRows serves a row only while Shields is on (ShieldLinkTest).
  assert.match(link, /if \(state\?\.on == true\) listOf\(/);
});

test('Inflow and Deputy keep the same shield reader, bound to this share', () => {
  const root = new URL('../../../../', import.meta.url);
  const kt = (rel: string) => fs.readFileSync(new URL(rel, root), 'utf8');
  const inflow = kt('apps/inflow/modules/inflow-core/android/src/main/java/expo/modules/inflowcore/core/ShieldRead.kt');
  const deputy = kt('apps/deputy/modules/deputy-agent/android/src/main/java/expo/modules/deputyagent/core/ShieldRead.kt');
  assert.equal(deputy.replace(/^package .*\n/, ''), inflow.replace(/^package .*\n/, ''));
  assert.match(inflow, new RegExp(`const val AUTHORITY = "${SHIELD_SHARE.authority.replaceAll('.', '\\.')}"`));
  assert.match(inflow, new RegExp(`const val URI = "content://\\$AUTHORITY/${SHIELD_SHARE.path}"`));
  assert.match(inflow, new RegExp(`val COLUMNS = listOf\\(${SHIELD_SHARE.columns.map((c) => `"${c}"`).join(', ')}\\)`));
  assert.match(inflow, new RegExp(`const val MAX_ROWS = ${SHIELD_SHARE.maxRows}\\b`));
  assert.match(inflow, /const val TIMEOUT_MS = 2_000L/);
});

test('the shield rows in the cross-app flow fixture fit the share Inflow, Deputy and Halo read', () => {
  const flow = JSON.parse(fs.readFileSync(new URL('../../../app-link-contract/fixtures/flows/shield.json', import.meta.url), 'utf8'));
  assert.deepEqual(flow.columns, [...SHIELD_SHARE.columns]);
  for (const c of flow.cases) {
    assert.ok(c.rows.length <= SHIELD_SHARE.maxRows, c.name);
    for (const row of c.rows) assertRowShape(SHIELD_SHARE, row);
    assert.equal(c.showLine, c.rows.length === 1 && c.rows[0].on === 1 && c.rows[0].untrusted_now === 1, c.name);
  }
});
