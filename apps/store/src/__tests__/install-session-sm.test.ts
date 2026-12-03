// Seeded state machine of one Store session for a row, as App.tsx drives it: the manifest lists a release (sometimes newer,
// sometimes older, sometimes another key or no Android build), the phone has a copy or none (installed by Store, by hand, or
// signed with another key), the owner taps the row's button, the install lands or fails, the owner uninstalls by hand, and the
// mobile-data question is asked for one app or a queue. After every step: the row offers Install only when nothing is
// installed, Update only for an older copy on the Store's key, Reinstall only for the same version installed by someone else,
// never a button over a copy on another key or a newer copy, and the mobile-data question appears exactly on a metered
// network with its size never shown as 0 MB nor as the whole when a size is unknown.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SIGNING_CERT_SHA256, type StoreApp } from '@apps-hub/store-manifest';
import { meteredAsk } from '../download-size.ts';
import { STORE_PACKAGE, appStatus, rowPackage, type Installed } from '../status.ts';

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const IDS = ['netlens', 'inflow', 'store', 'ai-hub', 'unknown-app'];
const OTHER_KEY = 'b'.repeat(64);

function release(id: string, versionCode: number, sizeBytes: number | null): StoreApp {
  return {
    id,
    name: id,
    changelog: '',
    android: {
      packageName: id === 'unknown-app' ? 'com.example.unknown' : `pkg.${id}`,
      versionCode,
      versionName: `0.${versionCode}.0`,
      minSdk: 24,
      apkPath: `apps/${id}/${versionCode}.apk`,
      sha256: 'a'.repeat(64),
      signingCertSha256: SIGNING_CERT_SHA256,
      sizeBytes: sizeBytes as number,
    },
  };
}

function play(seed: number, steps: number): string | null {
  const rnd = mulberry32(seed);
  const int = (n: number) => Math.floor(rnd() * n);
  const id = IDS[int(IDS.length)];
  let listed = 1 + int(9);
  let app: StoreApp = release(id, listed, 1 + int(3e8));
  let have = null as Installed | null;
  const trail: string[] = [];
  for (let i = 0; i < steps; i++) {
    const ev = int(7);
    if (ev === 0) {
      // The manifest moves on (or a later fetch shows an older listing, or an entry with no Android build).
      listed = Math.max(1, listed + int(3) - 1);
      app = int(8) === 0 ? { ...app, android: undefined } : release(id, listed, int(4) === 0 ? null : int(3e8));
      trail.push(`listed ${app.android ? listed : 'none'}`);
    } else if (ev === 1) {
      // Installed by hand (another installer), possibly signed with another key or newer than the listing.
      have = { versionCode: Math.max(1, listed + int(3) - 1), versionName: int(5) === 0 ? null : 'x', installer: int(2) ? null : 'com.android.vending', signingCertSha256: int(4) === 0 ? [OTHER_KEY] : [SIGNING_CERT_SHA256] };
      trail.push(`by hand ${have.versionCode}${have.signingCertSha256[0] === OTHER_KEY ? ' other key' : ''}`);
    } else if (ev === 2) {
      have = null;
      trail.push('uninstalled');
    } else if (ev === 3 || ev === 4) {
      // The owner taps the row's button; App.tsx installs the listed release, and the installer reports SUCCESS or a failure.
      const s = appStatus(app, have);
      trail.push(`tap ${s.action}`);
      if (s.action !== null && app.android && ev === 3) {
        have = { versionCode: app.android.versionCode, versionName: app.android.versionName, installer: STORE_PACKAGE, signingCertSha256: [SIGNING_CERT_SHA256] };
      }
    } else if (ev === 5) {
      // Signing key lineage: a copy may list several certificates (a rotated key keeps the old one too).
      if (have) have = { ...have, signingCertSha256: [...have.signingCertSha256, int(2) ? SIGNING_CERT_SHA256 : OTHER_KEY] };
      trail.push('cert list grows');
    } else {
      trail.push('look');
    }

    const fail = (why: string) => `seed ${seed}: ${why} after ${trail.join(', ')}`;
    const s = appStatus(app, have);
    const r = app.android;
    if (!r) {
      if (s.action !== null || s.kind !== 'unavailable') return fail(`no build offers ${s.action}`);
      continue;
    }
    if (have === null) {
      if (s.action !== 'Install' || s.kind !== 'not-installed') return fail(`nothing installed shows ${s.kind}/${s.action}`);
      continue;
    }
    const ours = have.signingCertSha256.includes(SIGNING_CERT_SHA256);
    if (!ours) {
      if (s.action !== null || !s.differentKey || !s.warning) return fail(`another key offers ${s.action}`);
      continue;
    }
    if (s.differentKey) return fail('our key flagged as another');
    const byStore = rowPackage(app) === STORE_PACKAGE || have.installer === STORE_PACKAGE;
    if (have.versionCode < r.versionCode) {
      if (s.action !== 'Update' || s.kind !== 'update') return fail(`older copy shows ${s.kind}/${s.action}`);
    } else if (have.versionCode > r.versionCode) {
      if (s.action !== null) return fail(`a newer copy offers ${s.action}`);
    } else if (s.action !== (byStore ? null : 'Reinstall')) {
      return fail(`same version (by Store: ${byStore}) offers ${s.action}`);
    }
    if ((s.warning !== undefined) === byStore) return fail(`warning ${s.warning} with by Store ${byStore}`);
  }
  return null;
}

test('a Store row: 3000 seeded sessions offer only the button the installed copy allows', () => {
  for (let seed = 1; seed <= 3000; seed++) {
    if (play(seed, 40) === null) continue;
    let n = 1;
    while (play(seed, n) === null) n++;
    assert.fail(play(seed, n)!);
  }
});

test('the mobile-data question: asked exactly on a metered network, never 0 MB, and "at least" when a size is unknown', () => {
  const rnd = mulberry32(22);
  const int = (n: number) => Math.floor(rnd() * n);
  for (let i = 0; i < 20_000; i++) {
    const metered = int(3) > 0;
    const apps = Array.from({ length: int(5) }, (_, k) => ({ name: `App ${k}`, sizeBytes: [null, 0, 1, 499_999, 500_000, 59_000_000, 2e9][int(7)] }));
    const ask = meteredAsk(metered, apps);
    const why = JSON.stringify({ metered, apps });
    if (!metered || apps.length === 0) {
      assert.equal(ask, null, why);
      continue;
    }
    assert.ok(ask, why);
    assert.doesNotMatch(ask.message, /\b0 MB/, why);
    const unknown = apps.some((a) => a.sizeBytes === null || a.sizeBytes <= 0);
    const known = apps.length - apps.filter((a) => a.sizeBytes === null || a.sizeBytes <= 0).length;
    if (apps.length === 1) {
      assert.equal(ask.title, 'Download App 0?', why);
      assert.equal(/\d+ MB/.test(ask.message), !unknown, why);
    } else {
      assert.equal(ask.title, 'Download all updates?', why);
      assert.ok(ask.message.includes(`These ${apps.length} updates`), why);
      assert.equal(ask.message.includes('at least'), unknown && known > 0, why);
      assert.equal(/\d+ MB/.test(ask.message), known > 0, why);
    }
    assert.deepEqual([ask.confirm, ask.cancel], ['Download now', 'Wait for Wi-Fi']);
  }
});
