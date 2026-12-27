// Wave 26 (ux-audit ST1 and ST2): "Needs a look" on the Store list, and Open for apps that are up to date.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ANDROID_PACKAGES, SIGNING_CERT_SHA256, type StoreApp } from '@apps-hub/store-manifest';
import type { HealthAppId } from '@apps-hub/app-link-contract';
import { appHealth, needsLookIds, needsLookNotice, type HealthApp } from '../health.ts';
import { STORE_PACKAGE, appStatus, openablePackage, type Installed } from '../status.ts';
import { descriptionLine, descriptions } from '../present.ts';

const NOW = Date.UTC(2026, 11, 3);
const src = (f: string) => fs.readFileSync(path.join(import.meta.dirname, '..', '..', f), 'utf8');
const app = (id: HealthAppId): HealthApp => ({ id, packageName: ANDROID_PACKAGES[id] });
const DEPUTY = 'com.haroon.deputy/expo.modules.deputyagent.android.DeputyAccessibilityService';
const names = { deputy: 'Deputy', halo: 'Halo', inflow: 'Inflow', netlens: 'HomeNet' };

test('ST1: an app needs a look exactly when Setup and health shows it so', () => {
  const apps = [app('deputy'), app('halo'), app('netlens')];
  const settings = { accessibility: DEPUTY, listeners: '' };
  const reports = [null, null, null];
  const ids = needsLookIds(apps, settings, reports, names);
  assert.deepEqual(ids, ['halo'], 'Deputy is on, HomeNet needs nothing, Halo has notification access off');
  for (const [i, a] of apps.entries()) assert.equal(ids.includes(a.id), appHealth(a, names[a.id as keyof typeof names], settings, reports[i]).needsLook);
  assert.deepEqual(needsLookIds(apps, { accessibility: null, listeners: null }, reports, names), ['deputy'], 'the Notch is optional');
});

test('ST1: the top notice counts the apps and names them in plain words', () => {
  assert.equal(needsLookNotice([], names), null);
  assert.deepEqual(needsLookNotice(['halo'], names), {
    title: '1 app needs a setting',
    body: 'Halo is missing a setting on this phone. Open Setup and health to see what to turn on.',
  });
  assert.deepEqual(needsLookNotice(['deputy', 'halo', 'inflow'], names), {
    title: '3 apps need a setting',
    body: 'Deputy, Halo and Inflow are missing a setting on this phone. Open Setup and health to see what to turn on.',
  });
});

test('ST1: the list uses the same health read as Setup and health, and Open goes there', () => {
  const appSrc = src('App.tsx');
  assert.match(appSrc, /import \{ HealthScreen, readHealth, type Snapshot \} from '\.\/src\/HealthScreen';/);
  assert.match(appSrc, /\{lookIds\.includes\(item\.id\) && <Pill label="Needs a look" tone="warn" \/>\}/);
  assert.match(appSrc, /<Notice tone="warn" title=\{look\.title\} action=\{<Button label="Open"[^>]*onPress=\{\(\) => setShowHealth\(true\)\}/);
  assert.equal(src('src/HealthScreen.tsx').match(/StoreInstaller\.queryHealth\(/g)?.length, 1, 'one health reader');
});

const release = (id: string, pkg: string): StoreApp => ({
  id,
  name: id,
  changelog: '',
  android: { packageName: pkg, versionCode: 5, versionName: '1.0', minSdk: 24, apkPath: 'x.apk', sha256: 'a'.repeat(64), signingCertSha256: SIGNING_CERT_SHA256, sizeBytes: 1 },
});
const copy = (over: Partial<Installed> = {}): Installed => ({ versionCode: 5, versionName: '1.0', installer: STORE_PACKAGE, signingCertSha256: [SIGNING_CERT_SHA256], ...over });

test('ST2: Open shows only for an up-to-date copy signed with the Store key, of a known app other than Store', () => {
  const deputy = release('deputy', 'com.haroon.deputy');
  const open = (a: StoreApp, i: Installed | null) => openablePackage(a, appStatus(a, i));
  assert.equal(open(deputy, copy()), 'com.haroon.deputy');
  assert.equal(open(deputy, copy({ versionCode: 6 })), 'com.haroon.deputy', 'a newer copy than the release still opens');
  assert.equal(open(deputy, null), null, 'not installed: Install');
  assert.equal(open(deputy, copy({ versionCode: 4 })), null, 'update waiting: Update');
  assert.equal(open(deputy, copy({ signingCertSha256: ['b'.repeat(64)] })), null, 'another key');
  assert.equal(open(deputy, copy({ installer: 'com.android.vending' })), null, 'Reinstall offered instead');
  assert.equal(open(release('store', STORE_PACKAGE), copy()), null, 'never Store itself');
  assert.equal(open(release('unknown-app', 'com.evil.app'), copy()), null, 'only ids this Store knows');
  assert.equal(open({ ...release('deputy', 'com.evil.app') }, copy()), 'com.haroon.deputy', 'the package comes from the Store table, not the manifest');
});

test('ST2: Open goes through the native check and says what to do when it fails', () => {
  const appSrc = src('App.tsx');
  assert.match(appSrc, /if \(!StoreInstaller\.openApp\(openPkg\)\) report\(openPkg, \{ title: 'Could not open', body: `\$\{item\.name\} did not open\. Open it from your home screen\.` \}\);/);
  const opener = fs.readFileSync(path.join(import.meta.dirname, '../../modules/store-installer/android/src/main/java/expo/modules/storeinstaller/Opener.kt'), 'utf8');
  assert.match(opener, /Launch\.allowed\(packageName, SiblingPackages\.ALL\.values, context\.packageName\)/);
  assert.match(opener, /AppLinkTarget\.trustedActivity\(context, intent, requireLinkPermission = false\)/);
});

// Wave 27 cross-app pass: an empty state that says what to do offers it.
test('Setup and health with no apps installed offers Show the apps', () => {
  assert.match(src('src/HealthScreen.tsx'), /title="No apps installed yet"[^\n]*action=\{<Button label="Show the apps" variant="secondary" onPress=\{onBack\} \/>\}/);
});

// ST3 (Wave 29): the manifest's one-line description under each app's name, on the list and in Setup and health.
test('ST3: an app with a description shows it; one from an older manifest shows no line', () => {
  assert.equal(descriptionLine({ description: 'Installs your apps and keeps them up to date.' }), 'Installs your apps and keeps them up to date.');
  assert.equal(descriptionLine({}), null);
  assert.equal(descriptionLine({ description: undefined }), null);
  assert.equal(descriptionLine({ description: '   ' }), null);
  assert.deepEqual(descriptions([{ id: 'store', description: 'Installs your apps.' }, { id: 'halo' }, { id: 'deputy', description: '' }]), { store: 'Installs your apps.' });
});

test('ST3: the list row shows the description first, and Setup and health shows it under each app', () => {
  const appSrc = src('App.tsx');
  assert.match(appSrc, /const description = descriptionLine\(item\);/);
  assert.match(appSrc, /subtitle=\{\[\s*description \? \(\s*<Text key="about" variant="meta">\s*\{description\}\s*<\/Text>\s*\) : null,/);
  assert.match(appSrc, /<HealthScreen names=\{names\} about=\{about\}/);
  const health = src('src/HealthScreen.tsx');
  assert.match(health, /\{about\[app\.id\] && \(\s*<Text variant="meta" tone="muted">\s*\{about\[app\.id\]\}/);
  for (const f of [appSrc, health]) assert.doesNotMatch(f, /from 'react-native'.*\bText\b/, 'Text comes from @apps-hub/ui');
});

// S3: an app that says All set no longer lists the keep-running steps; one tap brings them back.
test('S3: keep-running steps show for an app that needs a look, else behind a button', () => {
  const health = src('src/HealthScreen.tsx');
  assert.match(health, /needsAutostart\(app\) &&\s*\(health\.needsLook \|\| steps\.includes\(app\.id\) \? \(/);
  assert.match(health, /<Button label=\{`Show how to keep \$\{name\} running`\}[^>]*onPress=\{\(\) => setSteps\(\(s\) => \[\.\.\.s, app\.id\]\)\}/);
});
