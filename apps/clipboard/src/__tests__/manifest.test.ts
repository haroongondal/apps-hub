import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const app = join(import.meta.dirname, '..', '..');
const manifest = (variant: string) => readFileSync(join(app, 'android', 'app', 'src', variant, 'AndroidManifest.xml'), 'utf8');
const granted = (xml: string) =>
  [...xml.matchAll(/<uses-permission\b[^>]*>/g)].map((m) => m[0]).filter((t) => !/tools:node="remove"/.test(t)).map((t) => t.match(/android:name="([^"]+)"/)![1]);
const INTERNET = 'android.permission.INTERNET';

// Clipboard holds everything the owner copies; with no INTERNET a bad dependency can't send it anywhere. The merged release manifest is checked with :app:processReleaseMainManifest.
test('release has no INTERNET: main never asks for it and release removes what libraries merge in', () => {
  assert.ok(!granted(manifest('main')).includes(INTERNET));
  assert.match(manifest('release'), /<uses-permission android:name="android\.permission\.INTERNET" tools:node="remove"\/>/);
  assert.deepEqual(granted(manifest('release')), []);
});

test('only debug builds get INTERNET, for the Metro dev server', () => {
  for (const variant of ['debug', 'debugOptimized']) assert.ok(granted(manifest(variant)).includes(INTERNET), variant);
});

test('backup stays off', () => {
  assert.match(manifest('main'), /android:allowBackup="false"/);
});

// Saved image clips are served by a FileProvider of our own: not exported, only files/clips/, read grants per paste. It must never be widened (a wider path would expose clips.db or the thumbnails).
const moduleDir = join(app, 'modules', 'clipboard-core', 'android', 'src', 'main');
const moduleManifest = readFileSync(join(moduleDir, 'AndroidManifest.xml'), 'utf8');
const imageProvider = moduleManifest.match(/<provider\b(?:(?!\/>)[\s\S])*?clipimages[\s\S]*?<\/provider>/)?.[0] ?? '';

test('the image provider is not exported and grants only per-URI read access', () => {
  assert.match(imageProvider, /android:name="expo\.modules\.clipboardcore\.android\.ClipImageProvider"/);
  assert.match(imageProvider, /android:authorities="com\.haroon\.clipboard\.clipimages"/);
  assert.match(imageProvider, /android:exported="false"/);
  assert.match(imageProvider, /android:grantUriPermissions="true"/);
  assert.doesNotMatch(imageProvider, /readPermission|writePermission/);
  assert.match(imageProvider, /@xml\/clip_image_paths/);
});

test('the image provider serves only files/clips/ and nothing else', () => {
  const paths = readFileSync(join(moduleDir, 'res', 'xml', 'clip_image_paths.xml'), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
  const entries = [...paths.matchAll(/<([a-z-]+)\b([^>]*)\/>/g)];
  assert.equal(entries.length, 1);
  assert.equal(entries[0]![1], 'files-path');
  assert.match(entries[0]![2]!, /path="clips\/"/);
});

test('no other provider in the module manifest is exported without the link permission', () => {
  const providers = [...moduleManifest.matchAll(/<provider\b[\s\S]*?(?:\/>|<\/provider>)/g)].map((m) => m[0]);
  assert.equal(providers.length, 2);
  for (const p of providers) {
    if (/clipimages/.test(p)) continue;
    assert.match(p, /android:readPermission="com\.haroon\.permission\.AUTOPILOT"/);
  }
});
