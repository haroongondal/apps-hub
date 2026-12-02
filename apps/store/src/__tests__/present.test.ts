import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SIGNING_CERT_SHA256, type StoreApp } from '@apps-hub/store-manifest';
import { STORE_PACKAGE, appStatus, type Installed } from '../status.ts';
import { downloadLabel, installFailure, listSummary, statusPill, versionLines } from '../present.ts';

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
const old = installed({ versionCode: 4, versionName: '0.1.0' });

const commit = '8b8db0d' + 'a'.repeat(33);
const withCommit: StoreApp = { ...app, android: { ...app.android!, commit } };

test('version lines add the short commit of the published build, and hide it when there is none', () => {
  assert.deepEqual(versionLines(withCommit, installed()), [
    { label: 'Installed', version: '0.2.0 (5)' },
    { label: 'Build from commit', version: '8b8db0d' },
  ]);
  assert.deepEqual(versionLines(withCommit, null).at(-1), { label: 'Build from commit', version: '8b8db0d' });
  assert.deepEqual(versionLines(withCommit, old).at(-1), { label: 'Available build from commit', version: '8b8db0d' });
  assert.equal(versionLines(withCommit, installed({ versionCode: 6 })).length, 1);
  assert.equal(versionLines(app, installed()).length, 1);
});

test('version lines say a build is a rollback, with the build it replaced, and only for the published build', () => {
  const rolled: StoreApp = { ...withCommit, android: { ...withCommit.android!, rolledBackFrom: { versionCode: 4, versionName: '0.3.0' } } };
  assert.deepEqual(versionLines(rolled, installed()), [
    { label: 'Installed', version: '0.2.0 (5)' },
    { label: 'Build from commit', version: '8b8db0d' },
    { label: 'Rolled back from', version: '0.3.0 (4)' },
  ]);
  assert.deepEqual(versionLines(rolled, old).slice(-2), [
    { label: 'Available build from commit', version: '8b8db0d' },
    { label: 'Rolled back from', version: '0.3.0 (4)' },
  ]);
  const noCommit: StoreApp = { ...app, android: { ...app.android!, rolledBackFrom: { versionCode: 4, versionName: '0.3.0' } } };
  assert.deepEqual(versionLines(noCommit, null).at(-1), { label: 'Rolled back from', version: '0.3.0 (4)' });
  assert.equal(versionLines(rolled, installed({ versionCode: 6 })).length, 1);
});

test('version lines show installed and, when newer, available', () => {
  assert.deepEqual(versionLines(app, null), [{ label: 'Available', version: '0.2.0 (5)' }]);
  assert.deepEqual(versionLines(app, installed()), [{ label: 'Installed', version: '0.2.0 (5)' }]);
  assert.deepEqual(versionLines(app, old), [
    { label: 'Installed', version: '0.1.0 (4)' },
    { label: 'Available', version: '0.2.0 (5)' },
  ]);
  assert.deepEqual(versionLines({ ...app, android: undefined }, null), []);
});

test('pill tone follows status; a foreign signing key is a warning', () => {
  assert.deepEqual(statusPill(appStatus(app, old)), { label: 'Update ready', tone: 'accent' });
  assert.deepEqual(statusPill(appStatus(app, installed())), { label: 'Installed', tone: 'ok' });
  assert.equal(statusPill(appStatus(app, installed({ signingCertSha256: ['0'.repeat(64)] }))).tone, 'warn');
  assert.equal(statusPill(appStatus(app, installed({ installer: null }))).tone, 'ok');
  assert.equal(statusPill(appStatus(app, null)).tone, 'neutral');
});

test('install failures: quiet on success, explained otherwise', () => {
  assert.equal(installFailure('SUCCESS', null), null);
  assert.match(installFailure('FAILURE_ABORTED', 'user')!, /cancelled.*Play Protect/);
  assert.match(installFailure('FAILURE_CONFLICT', 'x')!, /different key/);
  assert.match(installFailure('FAILURE_STORAGE', 'disk')!, /storage.*Android said: disk/);
  assert.equal(installFailure('FAILURE', null), 'Android stopped the install (FAILURE).');
});

test('list summary counts updates first', () => {
  assert.equal(listSummary([]), 'No apps published yet');
  assert.equal(listSummary([appStatus(app, old), appStatus(app, old)]), '2 updates ready to install');
  assert.equal(listSummary([appStatus(app, installed()), appStatus(app, null)]), 'Everything installed is up to date');
  assert.equal(listSummary([appStatus(app, null)]), '1 app ready to install');
});

test('downloadLabel shows megabytes when the size is known', () => {
  assert.equal(downloadLabel(12_400_000, 85_000_000), 'Downloading 12 of 85 MB');
  assert.equal(downloadLabel(500, -1), 'Downloading');
});

test('installFailure explains download errors and stays quiet for Store stages', () => {
  assert.match(installFailure('FAILURE_DOWNLOAD', 'Download failed: the server answered HTTP 403.')!, /HTTP 403.*try again/);
  assert.equal(installFailure('DOWNLOADED', null), null);
  assert.equal(installFailure('INSTALLING', null), null);
});

test('a newer copy installed elsewhere reads Installed, not Different key', () => {
  const newer = installed({ installer: 'com.android.shell', versionCode: 6 });
  assert.deepEqual(statusPill(appStatus(app, newer)), { label: 'Installed', tone: 'ok' });
  assert.deepEqual(statusPill(appStatus(app, installed({ signingCertSha256: [] }))), { label: 'Different key', tone: 'warn' });
});

// Java's own exception text has no full stop ("timeout", "Unable to resolve host …"), and it ran into the advice.
test('a download error without a full stop still reads as two sentences', () => {
  assert.equal(installFailure('FAILURE_DOWNLOAD', 'timeout'), 'timeout. Check your connection, then try again.');
  assert.equal(installFailure('FAILURE_DOWNLOAD', 'Download failed: the server answered HTTP 500.'), 'Download failed: the server answered HTTP 500. Check your connection, then try again.');
  assert.equal(installFailure('FAILURE_DOWNLOAD', '  '), 'The download stopped. Check your connection, then try again.');
});

// A file that fails the checks before install is a refusal, not a network problem: no "check your connection".
test('a refused download says Store deleted it and installed nothing', () => {
  const text = installFailure('FAILURE_VERIFY', 'The downloaded file is not signed with your release key.')!;
  assert.equal(text, 'The downloaded file is not signed with your release key. Store deleted it and installed nothing. Pull down to refresh, then try again.');
  assert.doesNotMatch(text, /connection/);
  assert.match(installFailure('FAILURE_VERIFY', null)!, /^The downloaded file did not pass Store’s checks\. Store deleted it/);
});

// A copy signed with another key is not the published build, whatever its versionCode, so the row must not say which
// commit it was built from or that it was rolled back.
test('a copy signed with another key gets no commit or rollback line', () => {
  const rolled = { ...app, android: { ...app.android!, commit: 'ab12'.repeat(10), rolledBackFrom: { versionCode: 4, versionName: '0.1.0' } } };
  const foreignKey = installed({ signingCertSha256: ['0'.repeat(64)] });
  assert.deepEqual(versionLines(rolled, foreignKey), [{ label: 'Installed', version: '0.2.0 (5)' }]);
  assert.deepEqual(versionLines(rolled, { ...foreignKey, versionCode: 4 }), [
    { label: 'Installed', version: '0.2.0 (4)' },
    { label: 'Available', version: '0.2.0 (5)' },
  ]);
  assert.deepEqual(versionLines(rolled, installed()).map((l) => l.label), ['Installed', 'Build from commit', 'Rolled back from']);
  assert.deepEqual(versionLines(rolled, null).map((l) => l.label), ['Available', 'Build from commit', 'Rolled back from']);
});

// A copy signed with another key cannot be updated from Store (its row says to uninstall it once), so the header must not
// call everything up to date while that row waits, older than the published build or not.
test('list summary does not call a copy signed with another key up to date', () => {
  const foreign = installed({ versionCode: 4, signingCertSha256: ['b'.repeat(64)] });
  assert.notEqual(listSummary([appStatus(app, installed()), appStatus(app, foreign)]), 'Everything installed is up to date');
  assert.equal(listSummary([appStatus(app, installed()), appStatus(app, foreign)]), '1 app is signed with a different key');
  assert.equal(listSummary([appStatus(app, foreign), appStatus(app, foreign)]), '2 apps are signed with a different key');
  assert.equal(listSummary([appStatus(app, old), appStatus(app, foreign)]), '1 update ready to install');
});
