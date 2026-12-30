import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { SIGNING_CERT_SHA256, emptyManifest, upsertAndroidRelease } from '@apps-hub/store-manifest';
import { APPS } from '../apps.ts';

// The Store shows the manifest's `changelog` as plain text, and `pnpm release <id> -m "..."` is the only way in.
// The 2.0.0 notes live in docs/release-notes/2.0.0/<id>.md, ready for -m "$(cat docs/release-notes/2.0.0/<id>.md)".
const VERSION = '2.0.0';
const root = new URL('../../../../', import.meta.url);
const notePath = (id: string, version = VERSION) => new URL(`docs/release-notes/${version}/${id}.md`, root);
const readJson = (path: string) => JSON.parse(readFileSync(new URL(path, root), 'utf8'));

// Apps outside the Store: note id -> name, folder, the file that states the version, and that version once it is past 2.0.0.
const OTHER_APPS: Record<string, { name: string; dir: string; versionFile: string; version?: string }> = {
  sieve: { name: 'Sieve', dir: 'apps/sieve', versionFile: 'apps/sieve/src/manifest.json' },
  'strongroom-extension': { name: 'Strongroom for Chrome', dir: 'apps/strongroom-extension', versionFile: 'apps/strongroom-extension/src/manifest.json', version: '2.1.1' },
  'autonomous-browsing': { name: 'Autonomous Browsing', dir: 'apps/autonomous-browsing', versionFile: 'apps/autonomous-browsing/package.json' },
  'pdf-editor-desktop': { name: 'PDF Editor for Mac', dir: 'apps/pdf-editor-desktop', versionFile: 'apps/pdf-editor-desktop/package.json' },
  'design-editor-mac': { name: 'Design Editor for Mac', dir: 'apps/design-editor', versionFile: 'apps/design-editor/package.json' },
};

const ALL_NOTES: Record<string, string> = {
  ...Object.fromEntries(Object.entries(APPS).map(([id, app]) => [id, app.name])),
  ...Object.fromEntries(Object.entries(OTHER_APPS).map(([id, app]) => [id, app.name])),
};

// app.json starts a version line and `nextVersionName` counts on from the last release, so it is at or past the first noted version.
test(`every Store app has a ${VERSION} note and its app.json has a version from ${VERSION} on`, () => {
  for (const [id, app] of Object.entries(APPS)) {
    assert.ok(existsSync(notePath(id)), `missing docs/release-notes/${VERSION}/${id}.md`);
    const version: string = readJson(`${app.dir}/app.json`).expo.version;
    assert.match(version, /^\d+\.\d+\.\d+$/, `${app.dir}/app.json`);
    assert.ok(version.localeCompare(VERSION, 'en', { numeric: true }) >= 0, `${app.dir}/app.json says ${version}`);
  }
});

test('every app outside the Store states its version and has a note for it', () => {
  for (const [id, app] of Object.entries(OTHER_APPS)) {
    const version = app.version ?? VERSION;
    assert.ok(existsSync(notePath(id, version)), `missing docs/release-notes/${version}/${id}.md`);
    assert.equal(readFileSync(notePath(id, version), 'utf8').split('\n')[0], `${app.name} ${version}`, id);
    assert.equal(readJson(app.versionFile).version, version, app.versionFile);
  }
});

test('every folder in apps/ is covered by a note, and no note is left over', () => {
  const covered = new Set([...Object.values(APPS).map((a) => a.dir), ...Object.values(OTHER_APPS).map((a) => a.dir)]);
  const dirs = readdirSync(new URL('apps/', root), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => `apps/${d.name}`);
  assert.deepEqual(dirs.filter((d) => !covered.has(d)), []);
  const notes = readdirSync(new URL(`docs/release-notes/${VERSION}/`, root)).map((f) => f.replace(/\.md$/, ''));
  assert.deepEqual(notes.filter((n) => !(n in ALL_NOTES)), []);
});

test('each note is plain text the Store can show: name and version first, the three parts, no emoji or headings', () => {
  for (const [id, name] of Object.entries(ALL_NOTES)) {
    const text = readFileSync(notePath(id), 'utf8');
    const lines = text.split('\n');
    assert.equal(lines[0], `${name} ${VERSION}`, id);
    for (const part of ["What's new", 'What changed', 'What you need to do']) assert.ok(lines.includes(part), `${id}: "${part}"`);
    assert.doesNotMatch(text, /\p{Extended_Pictographic}/u, `${id}: emoji`);
    assert.ok(!lines.some((l) => l.startsWith('#')), `${id}: a Markdown heading shows as # in the Store`);
    assert.doesNotMatch(text, /\b(harness|JVM|Gradle|Kotlin|refactor|wave \d+)\b/i, `${id}: internal detail`);
    assert.ok(!lines.some((l) => l.length > 0 && l === l.toUpperCase() && /[A-Z]{2}/.test(l)), `${id}: an all-caps line`);
  }
});

test('each Store note is a valid changelog in the manifest the release tool writes', () => {
  for (const [id, app] of Object.entries(APPS)) {
    const changelog = readFileSync(notePath(id), 'utf8').trim();
    const manifest = upsertAndroidRelease(emptyManifest(), { id, name: app.name, changelog }, {
      packageName: app.android.packageName, versionCode: 2, versionName: VERSION, minSdk: 24,
      apkPath: `apps/${id}/android/2.apk`, sha256: 'a'.repeat(64), signingCertSha256: SIGNING_CERT_SHA256, sizeBytes: 10,
    });
    assert.equal(manifest.apps[0].changelog, changelog, id);
  }
});
