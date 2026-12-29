import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DESCRIPTION_MAX,
  DescriptionSchema,
  SIGNING_CERT_SHA256,
  StoreAppSchema,
  androidPackageFor,
  StoreManifestSchema,
  AndroidReleaseSchema,
  emptyManifest,
  nextVersionCode,
  nextVersionName,
  upsertAndroidRelease,
  type AndroidRelease,
  type StoreManifest,
} from '../index.ts';

const release = (versionCode: number): AndroidRelease => ({
  packageName: 'app.netlens',
  versionCode,
  versionName: '0.1.0',
  minSdk: 24,
  apkPath: `apps/netlens/android/${versionCode}.apk`,
  sha256: 'a'.repeat(64),
  signingCertSha256: SIGNING_CERT_SHA256,
  sizeBytes: 1000,
});
const app = { id: 'netlens', name: 'NetLens', changelog: 'first' };

test('nextVersionCode starts above the in-repo default and increments', () => {
  const m = emptyManifest();
  assert.equal(nextVersionCode(m, 'netlens'), 2);
  assert.equal(nextVersionCode(upsertAndroidRelease(m, app, release(2)), 'netlens'), 3);
});

test('every release gets a higher version name; app.json only starts a new line', () => {
  const m = emptyManifest();
  const out = (versionName: string) => upsertAndroidRelease(m, app, { ...release(2), versionName });
  assert.equal(nextVersionName(m, 'netlens', '2.0.0'), '2.0.0', 'the first release');
  assert.equal(nextVersionName(out('2.0.0'), 'netlens', '2.0.0'), '2.0.1');
  assert.equal(nextVersionName(out('2.0.9'), 'netlens', '2.0.0'), '2.0.10');
  assert.equal(nextVersionName(out('2.0.7'), 'netlens', '2.1.0'), '2.1.0', 'app.json is ahead');
  assert.equal(nextVersionName(out('2.1.0'), 'netlens', '2.1.0'), '2.1.1');
  assert.equal(nextVersionName(out('2.1.3'), 'netlens', '2.0.0'), '2.1.4', 'an old commit built again');
  assert.equal(nextVersionName(out('2.10.0'), 'netlens', '2.9.0'), '2.10.1', 'numbers, not text');
  assert.throws(() => nextVersionName(out('2.0.0'), 'netlens', 'two'), /version "two"/);
});

test('upsert replaces the existing entry and keeps other apps', () => {
  let m = upsertAndroidRelease(emptyManifest(), app, release(2));
  m = upsertAndroidRelease(m, { id: 'store', name: 'Store', changelog: '' }, { ...release(2), packageName: 'com.haroon.store' });
  m = upsertAndroidRelease(m, { ...app, changelog: 'second' }, release(3));
  assert.equal(m.apps.length, 2);
  assert.equal(m.apps[0].android?.versionCode, 3);
  assert.equal(m.apps[0].changelog, 'second');
});

test('upsert rejects a non-monotonic versionCode', () => {
  const m = upsertAndroidRelease(emptyManifest(), app, release(5));
  assert.throws(() => upsertAndroidRelease(m, app, release(5)), /must exceed/);
});

test('schema rejects bad hashes and wrong schemaVersion', () => {
  const ok = upsertAndroidRelease(emptyManifest(), app, release(2));
  assert.equal(StoreManifestSchema.safeParse(ok).success, true);
  assert.equal(StoreManifestSchema.safeParse({ ...ok, schemaVersion: 2 }).success, false);
  const bad = { ...ok, apps: [{ ...ok.apps[0], android: { ...release(2), sha256: 'XYZ' } }] };
  assert.equal(StoreManifestSchema.safeParse(bad).success, false);
});

test('androidPackageFor returns the compiled-in package for a release id, never the manifest claim', () => {
  const lying = StoreAppSchema.parse({ id: 'netlens', name: 'HomeNet', changelog: '', android: { ...release(2), packageName: 'com.haroon.deputy' } });
  assert.equal(androidPackageFor(lying.id), 'app.netlens');
  assert.equal(androidPackageFor('store'), 'com.haroon.store');
  for (const id of ['evil', 'constructor', '__proto__', 'hasownproperty']) assert.equal(androidPackageFor(id), undefined);
});

const sha = 'ab12'.repeat(10);

test('commit is optional: old manifests without it still parse', () => {
  const m = upsertAndroidRelease(emptyManifest(), app, release(2));
  assert.equal(m.apps[0].android?.commit, undefined);
  assert.equal(StoreManifestSchema.safeParse(JSON.parse(JSON.stringify(m))).success, true);
});

test('commit accepts a 40-hex sha and rejects short, uppercase and garbage values', () => {
  const parse = (commit: unknown) => StoreManifestSchema.safeParse({
    ...emptyManifest(),
    apps: [{ id: 'netlens', name: 'NetLens', changelog: '', android: { ...release(2), commit } }],
  }).success;
  assert.equal(parse(sha), true);
  for (const bad of ['abc1234', sha.toUpperCase(), 'g'.repeat(40), `${sha}0`, '', 123]) assert.equal(parse(bad), false, String(bad));
});

test('upsertAndroidRelease keeps the commit and it survives a JSON round trip', () => {
  const m = upsertAndroidRelease(emptyManifest(), app, { ...release(2), commit: sha });
  assert.equal(m.apps[0].android?.commit, sha);
  const again = StoreManifestSchema.parse(JSON.parse(JSON.stringify(m)));
  assert.equal(again.apps[0].android?.commit, sha);
  const next = upsertAndroidRelease(again, app, { ...release(3), commit: 'cd34'.repeat(10) });
  assert.equal(next.apps[0].android?.commit, 'cd34'.repeat(10));
});

test('rolledBackFrom is optional, survives a round trip, and the next normal release clears it', () => {
  const from = { versionCode: 41, versionName: '0.3.0', commit: sha };
  const m = upsertAndroidRelease(emptyManifest(), app, { ...release(42), commit: 'cd34'.repeat(10), rolledBackFrom: from });
  assert.deepEqual(StoreManifestSchema.parse(JSON.parse(JSON.stringify(m))).apps[0].android?.rolledBackFrom, from);
  assert.equal(upsertAndroidRelease(m, app, release(43)).apps[0].android?.rolledBackFrom, undefined);
  assert.equal(upsertAndroidRelease(emptyManifest(), app, release(2)).apps[0].android?.rolledBackFrom, undefined);
});

test('rolledBackFrom rejects a bad shape, and a reader without the field still parses and drops it', () => {
  const parse = (rolledBackFrom: unknown) => AndroidReleaseSchema.safeParse({ ...release(2), rolledBackFrom }).success;
  assert.equal(parse({ versionCode: 41, versionName: '0.3.0' }), true);
  for (const bad of [{ versionCode: 0, versionName: 'x' }, { versionCode: 41 }, { versionCode: 41, versionName: 'x', commit: 'abc' }, 'x']) {
    assert.equal(parse(bad), false, JSON.stringify(bad));
  }
  // A reader from before this field (simulated by omitting it) still parses a manifest that has it. Since Wave 29 the
  // schemas are loose, so it carries the field through untouched instead of dropping it.
  const old = AndroidReleaseSchema.omit({ rolledBackFrom: true }).parse({ ...release(2), rolledBackFrom: { versionCode: 1, versionName: 'x' } });
  assert.deepEqual((old as Record<string, unknown>).rolledBackFrom, { versionCode: 1, versionName: 'x' });
});

test('fields a newer release tool adds are kept, not refused, so an older Store keeps working and a publish keeps them', () => {
  const m = upsertAndroidRelease(emptyManifest(), app, release(2));
  const future = { ...m, extra: 1, apps: [{ ...m.apps[0], badge: 'new', android: { ...m.apps[0].android, abi: ['arm64-v8a'] } }] };
  const parsed = StoreManifestSchema.parse(future) as unknown as typeof future;
  assert.equal(parsed.extra, 1);
  assert.equal(parsed.apps[0].badge, 'new');
  assert.deepEqual(parsed.apps[0].android.abi, ['arm64-v8a']);
});

test('malformed versions, sizes and ids are refused', () => {
  const parseRelease = (over: Record<string, unknown>) => AndroidReleaseSchema.safeParse({ ...release(2), ...over }).success;
  for (const versionCode of [0, -1, 1.5, '3', Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53]) assert.equal(parseRelease({ versionCode }), false, String(versionCode));
  for (const sizeBytes of [0, -1, 0.5]) assert.equal(parseRelease({ sizeBytes }), false, String(sizeBytes));
  for (const sha256 of ['A'.repeat(64), 'a'.repeat(63), `${'a'.repeat(64)}\n`, ' '.repeat(64)]) assert.equal(parseRelease({ sha256 }), false, JSON.stringify(sha256));
  for (const id of ['', 'NetLens', 'net lens', 'netlens/../x', 'نیٹ', 'net\u200blens']) assert.equal(StoreAppSchema.safeParse({ id, name: 'x', changelog: '' }).success, false, id);
});

test('Urdu, Arabic, RTL and emoji in names and changelogs parse unchanged', () => {
  const text = 'اردو: نئی تازہ کاری \u202eabc\u202c 🚀';
  const parsed = StoreAppSchema.parse({ id: 'netlens', name: text, changelog: text, android: release(2) });
  assert.equal(parsed.name, text);
  assert.equal(parsed.changelog, text);
});

test('a big manifest of many apps parses', () => {
  const apps = Array.from({ length: 500 }, (_, i) => ({ id: `app-${i}`, name: `App ${i}`, changelog: 'x'.repeat(10_000), android: release(i + 2) }));
  assert.equal(StoreManifestSchema.parse({ ...emptyManifest(), apps }).apps.length, 500);
});

test('upsert never goes back: an equal or lower versionCode is refused for a rollback too', () => {
  const m = upsertAndroidRelease(emptyManifest(), app, release(42));
  assert.throws(() => upsertAndroidRelease(m, app, { ...release(41), rolledBackFrom: { versionCode: 42, versionName: '2.0.0' } }), /must exceed published 42/);
  assert.equal(nextVersionCode(m, 'netlens'), 43);
  assert.equal(nextVersionCode(m, 'store'), 2);
});
// The release tool writes one entry per id. Two would show two rows for one app, and the release tool would update
// only the first, leaving the other one's older build installable from the Store for ever.
test('a manifest with the same app id twice is refused', () => {
  const m = upsertAndroidRelease(emptyManifest(), app, release(3));
  const twice = { ...m, apps: [m.apps[0], { ...m.apps[0], android: release(2) }] };
  assert.equal(StoreManifestSchema.safeParse(twice).success, false);
  assert.equal(StoreManifestSchema.safeParse({ ...m, apps: [m.apps[0], { ...m.apps[0], id: 'store' }] }).success, true);
});


// Edges a hand-run mutation pass (Wave 19) found untested: each fails if its schema rule is loosened.
test('an Android release with an empty package name, an empty APK path or a signer that is not hex is refused', () => {
  const ok = release(2);
  assert.equal(AndroidReleaseSchema.safeParse(ok).success, true);
  const bad: [string, Partial<AndroidRelease>][] = [
    ['empty package name', { packageName: '' }],
    ['empty APK path', { apkPath: '' }],
    ['signer in capitals', { signingCertSha256: SIGNING_CERT_SHA256.toUpperCase() }],
    ['signer one char short', { signingCertSha256: SIGNING_CERT_SHA256.slice(1) }],
    ['signer with a colon list', { signingCertSha256: SIGNING_CERT_SHA256.match(/../g)!.join(':') }],
    ['signer empty', { signingCertSha256: '' }],
  ];
  for (const [what, change] of bad) {
    assert.equal(AndroidReleaseSchema.safeParse({ ...ok, ...change }).success, false, what);
    const manifest = { schemaVersion: 1, generatedAt: new Date(0).toISOString(), apps: [{ ...app, android: { ...ok, ...change } }] };
    assert.equal(StoreManifestSchema.safeParse(manifest).success, false, `${what} in a manifest`);
  }
});

// ST3 (Wave 29): an optional one-line description per app.
test('a manifest written before descriptions still parses, with no description', () => {
  const old = JSON.parse(JSON.stringify(upsertAndroidRelease(emptyManifest(), app, release(2))));
  assert.equal('description' in old.apps[0], false);
  const parsed = StoreManifestSchema.parse(old);
  assert.equal(parsed.apps[0].description, undefined);
  assert.equal('description' in parsed.apps[0], false);
});

test('a description is trimmed and kept; up to 120 characters is fine', () => {
  assert.equal(DescriptionSchema.parse('  Scans your home network.  '), 'Scans your home network.');
  assert.equal(DescriptionSchema.parse('x'.repeat(DESCRIPTION_MAX)).length, DESCRIPTION_MAX);
  assert.equal(DescriptionSchema.parse(`  ${'x'.repeat(DESCRIPTION_MAX)}  `).length, DESCRIPTION_MAX, 'counted after trimming');
  assert.equal(DescriptionSchema.parse('Liest arabische und urdu Texte: اردو'), 'Liest arabische und urdu Texte: اردو');
  const m = upsertAndroidRelease(emptyManifest(), { ...app, description: ' Finds what is on your Wi-Fi. ' }, release(2));
  assert.equal(m.apps[0].description, 'Finds what is on your Wi-Fi.');
});

test('a description that is empty, too long or carries control or invisible characters is refused', () => {
  const bad = [
    '', '   ', 'x'.repeat(DESCRIPTION_MAX + 1),
    'Two\nlines', 'Tab\there', 'Ends with a break\n', 'Nul\u0000byte', 'Bell\u0007', 'Del\u007f',
    'Right\u202eto left', 'Zero\u200bwidth', 'Soft\u00adhyphen', 'Line\u2028separator', 'Para\u2029separator',
    // Wave 29 review: invisible or unreadable characters outside Cc and Cf.
    'Hangul\u3164filler', 'Braille\u2800blank', 'Grapheme\u034fjoiner', 'Lone\ud800surrogate', 'Private\ue000use',
    'Unassigned\u{e0080}here', 'Variation\ufe0fselector', `Stacked e${'\u0301'.repeat(100)}`, `Four e${'\u0301'.repeat(4)}`,
  ];
  for (const d of bad) {
    assert.equal(DescriptionSchema.safeParse(d).success, false, JSON.stringify(d));
    assert.throws(() => upsertAndroidRelease(emptyManifest(), { ...app, description: d }, release(2)), JSON.stringify(d));
    const m = upsertAndroidRelease(emptyManifest(), app, release(2));
    assert.equal(StoreManifestSchema.safeParse({ ...m, apps: [{ ...m.apps[0], description: d }] }).success, false, JSON.stringify(d));
  }
  for (const d of [42, null, ['a']]) assert.equal(DescriptionSchema.safeParse(d).success, false, String(d));
});

test('a release keeps the published description unless it brings a new one', () => {
  let m = upsertAndroidRelease(emptyManifest(), { ...app, description: 'First line.' }, release(2));
  m = upsertAndroidRelease(m, app, release(3));
  assert.equal(m.apps[0].description, 'First line.');
  m = upsertAndroidRelease(m, { ...app, description: 'Second line.' }, release(4));
  assert.equal(m.apps[0].description, 'Second line.');
});

test('up to three combining marks in a row are fine (Urdu and Arabic vowel marks), four are not', () => {
  const urdu = 'ب\u0650\u0651';
  assert.equal(DescriptionSchema.parse(`Café and ${urdu}`), `Café and ${urdu}`);
  assert.equal(DescriptionSchema.parse(`e${'\u0301'.repeat(3)}`), `e${'\u0301'.repeat(3)}`);
  assert.equal(DescriptionSchema.safeParse(`e${'\u0301'.repeat(4)}`).success, false);
});

test('a release whose description is undefined keeps the published one', () => {
  const m = upsertAndroidRelease(emptyManifest(), { ...app, description: 'First line.' }, release(2));
  const next = upsertAndroidRelease(m, { ...app, description: undefined }, release(3));
  assert.equal(next.apps[0].description, 'First line.');
  const none = upsertAndroidRelease(emptyManifest(), { ...app, description: undefined }, release(2));
  assert.equal('description' in none.apps[0], false, 'no key at all when neither has one');
});

test('fields this package does not know survive a parse and an upsert; known fields stay strict', () => {
  const m = upsertAndroidRelease(emptyManifest(), app, release(2));
  const future = { ...m, futureTop: 1, apps: [{ ...m.apps[0], futureApp: { x: 1 }, android: { ...m.apps[0].android!, futureAndroid: 'y' } }] };
  const parsed = StoreManifestSchema.parse(future) as Record<string, unknown> & StoreManifest;
  assert.equal(parsed.futureTop, 1);
  const kept = upsertAndroidRelease(parsed, { id: 'store', name: 'Store', changelog: '' }, { ...release(2), packageName: 'com.haroon.store' });
  const netlens = kept.apps.find((a) => a.id === 'netlens') as unknown as Record<string, unknown> & { android: Record<string, unknown> };
  assert.deepEqual(netlens.futureApp, { x: 1 });
  assert.equal(netlens.android.futureAndroid, 'y');
  assert.equal((kept as Record<string, unknown>).futureTop, 1);
  assert.equal(StoreManifestSchema.safeParse({ ...future, schemaVersion: 2 }).success, false);
  assert.equal(StoreManifestSchema.safeParse({ ...future, apps: [{ ...future.apps[0], android: { ...future.apps[0].android, sha256: 'XYZ' } }] }).success, false);
});
