import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SIGNING_CERT_SHA256, type StoreApp } from '@apps-hub/store-manifest';
import { STORE_PACKAGE, appStatus, rowPackage, type Installed } from '../status.ts';

const app: StoreApp = {
  id: 'netlens',
  name: 'NetLens',
  changelog: '',
  android: {
    packageName: 'app.netlens',
    versionCode: 5,
    versionName: '0.2.0',
    minSdk: 24,
    apkPath: 'apps/netlens/android/5.apk',
    sha256: 'a'.repeat(64),
    signingCertSha256: SIGNING_CERT_SHA256,
    sizeBytes: 1,
  },
};
const installed = (over: Partial<Installed> = {}): Installed => ({
  versionCode: 5,
  versionName: '0.2.0',
  installer: STORE_PACKAGE,
  signingCertSha256: [SIGNING_CERT_SHA256],
  ...over,
});

test('not installed / up to date / update available', () => {
  assert.equal(appStatus(app, null).kind, 'not-installed');
  assert.deepEqual(appStatus(app, installed()), { kind: 'installed', label: 'Installed v0.2.0 (5)', action: null, warning: undefined });
  const s = appStatus(app, installed({ versionCode: 4, versionName: '0.1.0' }));
  assert.equal(s.kind, 'update');
  assert.equal(s.action, 'Update');
  assert.equal(s.warning, undefined);
});

test('foreign signing key blocks updating and explains the fix', () => {
  const s = appStatus(app, installed({ versionCode: 1, signingCertSha256: ['0'.repeat(64)] }));
  assert.equal(s.action, null);
  assert.match(s.warning ?? '', /different key/);
});

test('installed by another source offers a one-time reinstall', () => {
  const s = appStatus(app, installed({ installer: 'com.android.shell' }));
  assert.equal(s.action, 'Reinstall');
  assert.match(s.warning ?? '', /Not installed by Store/);
});

test('apps without an Android build are unavailable', () => {
  assert.equal(appStatus({ ...app, android: undefined }, null).kind, 'unavailable');
});

// Android refuses an APK with a lower versionCode over a higher one (a rollback is a new, higher release), so a
// Reinstall button over a newer copy could only fail, with a message about the phone being incompatible.
test('a newer copy installed elsewhere is not offered a Reinstall that would be a downgrade', () => {
  const newer = installed({ installer: 'com.android.shell', versionCode: 6, versionName: '0.3.0' });
  const s = appStatus(app, newer);
  assert.equal(s.kind, 'installed');
  assert.equal(s.action, null);
  assert.match(s.warning ?? '', /Not installed by Store/);
  assert.equal(appStatus(app, installed({ versionCode: 6 })).action, null);
});

// Installs go to the package compiled in for the id. The row must read the same package, or a manifest that names
// another app's package shows that app's version (and progress) on this row while the button installs a different one.
test('a row reads the compiled-in package for its id, never the manifest claim', () => {
  const lying: StoreApp = { ...app, android: { ...app.android!, packageName: 'com.haroon.deputy' } };
  assert.equal(rowPackage(lying), 'app.netlens');
  assert.equal(rowPackage({ ...app, id: 'not-known-yet' }), 'app.netlens');
  assert.equal(rowPackage({ ...app, id: 'not-known-yet', android: undefined }), null);
  // The Store's own row: the foreign-installer warning keys off the id, not the manifest's package.
  const store: StoreApp = { ...app, id: 'store', android: { ...app.android!, packageName: 'app.netlens' } };
  assert.equal(appStatus(store, installed({ installer: null })).warning, undefined);
});
