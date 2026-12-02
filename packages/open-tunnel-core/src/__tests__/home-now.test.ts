import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { HOME_NOW_MAX_AGE_MS, HOME_NOW_READ, HOME_NOW_READ_AT_MS, homeTrusted, parseHomeNowRow, type HomeTrustInput } from '../home-now.ts';

// HomeNet owns the share; TunnelWall's reader must match HomeNet's own fixtures (HomeNowTest reads them too).
const homenet = (name: string): unknown =>
  JSON.parse(fs.readFileSync(new URL(`../../../core/fixtures/${name}`, import.meta.url), 'utf8'));

test("the reader asks for exactly HomeNet's home_now share", () => {
  const { authority, path, columns, maxRows } = HOME_NOW_READ;
  assert.deepEqual(homenet('home-now.share.json'), { authority, path, columns: [...columns], maxRows });
});

test("the age bound and HomeNet's package equal HomeNet's rules fixture", () => {
  assert.deepEqual(homenet('home-now.rules.json'), { maxAgeMs: HOME_NOW_MAX_AGE_MS, package: 'app.netlens' });
});

test("TunnelWall's manifest may see HomeNet, and the native reader asks AppLinkTarget before the query", () => {
  const app = '../../../../apps/open_tunnel_vpn/modules/open-tunnel-native/android/src/main/';
  const xml = fs.readFileSync(new URL(`${app}AndroidManifest.xml`, import.meta.url), 'utf8');
  assert.match(xml, /<package android:name="app\.netlens" \/>/);
  const kt = fs.readFileSync(new URL(`${app}java/expo/modules/opentunnelnative/HomeNowLink.kt`, import.meta.url), 'utf8');
  assert.match(kt, /AppLinkTarget\.trustedProvider\(context, HomeNowRead\.AUTHORITY, SiblingPackages\.HOMENET\)/);
  const trust = kt.indexOf('trustedProvider');
  const query = kt.indexOf('contentResolver.query');
  assert.ok(trust > 0 && query > trust, 'trust check comes before the query');
});

const t = 1_764_000_000_000;
const fresh = { onHome: true, since: t - 3_600_000, checkedAt: t - 60_000 };
const base: HomeTrustInput = { enabled: true, connected: true, wifi: true, reading: fresh, nowMs: t, networkSinceMs: 0 };

test('home Wi-Fi as HomeNet sees it: on, Wi-Fi, on_home=1 and a fresh check', () => {
  assert.equal(homeTrusted(base), true);
});

test('the switch off never trusts anything (Trusted Wi-Fi works as before)', () => {
  assert.equal(homeTrusted({ ...base, enabled: false }), false);
});

test('mobile data, no network or a missing reading is never home', () => {
  assert.equal(homeTrusted({ ...base, wifi: false }), false);
  assert.equal(homeTrusted({ ...base, connected: false }), false);
  assert.equal(homeTrusted({ ...base, reading: null }), false, 'not installed, not trusted, refused or timed out');
  assert.equal(homeTrusted({ ...base, reading: { ...fresh, onHome: false } }), false);
});

test('a check older than 30 minutes, from the future, or never made is not home', () => {
  assert.equal(homeTrusted({ ...base, reading: { ...fresh, checkedAt: t - HOME_NOW_MAX_AGE_MS } }), true);
  assert.equal(homeTrusted({ ...base, reading: { ...fresh, checkedAt: t - HOME_NOW_MAX_AGE_MS - 1 } }), false);
  assert.equal(homeTrusted({ ...base, reading: { ...fresh, checkedAt: t + 1 } }), false);
  assert.equal(homeTrusted({ ...base, reading: { onHome: true, since: 0, checkedAt: 0 } }), false);
  assert.equal(homeTrusted({ ...base, reading: { ...fresh, since: fresh.checkedAt + 1 } }), false, 'since after the check is a broken row');
});

test('rows parse strictly: on_home must be 0 or 1 and times whole non-negative numbers', () => {
  assert.deepEqual(parseHomeNowRow({ on_home: 1, since: 5, checked_at: 9 }), { onHome: true, since: 5, checkedAt: 9 });
  assert.deepEqual(parseHomeNowRow({ on_home: 0, since: 0, checked_at: 0 }), { onHome: false, since: 0, checkedAt: 0 });
  for (const bad of [null, 'x', [], {}, { on_home: 2, since: 1, checked_at: 1 }, { on_home: '1', since: 1, checked_at: 1 },
    { on_home: true, since: 1, checked_at: 1 }, { on_home: 1, since: -1, checked_at: 1 }, { on_home: 1, since: 1, checked_at: 1.5 },
    { on_home: 1, since: 1 }]) {
    assert.equal(parseHomeNowRow(bad), null, JSON.stringify(bad));
  }
});

test('TunnelWall waits about 10 seconds for HomeNet after a network change, no longer', () => {
  assert.equal(HOME_NOW_READ_AT_MS[0], 0);
  assert.ok(HOME_NOW_READ_AT_MS.every((ms, i) => i === 0 || ms > HOME_NOW_READ_AT_MS[i - 1]));
  assert.ok(HOME_NOW_READ_AT_MS[HOME_NOW_READ_AT_MS.length - 1] <= 10_000);
});

test('a check HomeNet made before TunnelWall saw this network appear is about the old one (overlapping Wi-Fis)', () => {
  assert.equal(homeTrusted({ ...base, networkSinceMs: fresh.checkedAt + 1 }), false);
  assert.equal(homeTrusted({ ...base, networkSinceMs: fresh.checkedAt }), true);
  assert.equal(homeTrusted({ ...base, networkSinceMs: 0 }), true, 'the first network after the watch started takes any fresh check');
});
