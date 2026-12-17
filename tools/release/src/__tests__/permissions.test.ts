import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateRawSync } from 'node:zlib';
import { APPS } from '../apps.ts';

// Each Android app's release permission set, worked out from source the way the manifest merger does it:
// the app's main manifest, its release overlay, its local Expo modules (apps/<app>/modules), every package
// autolinking reaches from its package.json (dependencies, dev dependencies at the top, required peers), and
// the Maven libraries its build.gradle files name. A permission any of them adds is dropped only by a
// tools:node="remove" in the app's main or release manifest. The result must equal the app's line under
// "Android permissions" in AGENTS.md, so a new permission (often one a library brings in) fails here until
// someone has looked at it and written it down. The merged APK is still checked with aapt2 at release time.

const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const PREFIX = 'android.permission.';
const short = (name: string) => (name.startsWith(PREFIX) ? name.slice(PREFIX.length) : name);

// What each Maven library's own manifest asks for. A library not listed here fails the test: read its
// AndroidManifest.xml (inside the AAR) and add it. ics-openvpn.aar is committed, so it is read directly.
const MAVEN: Record<string, string[]> = {
  'androidx.work:work-runtime-ktx': ['WAKE_LOCK', 'ACCESS_NETWORK_STATE', 'RECEIVE_BOOT_COMPLETED', 'FOREGROUND_SERVICE'],
  'androidx.biometric:biometric': ['USE_BIOMETRIC', 'USE_FINGERPRINT'],
  'com.journeyapps:zxing-android-embedded': ['CAMERA'],
  'androidx.appcompat:appcompat': [],
  'androidx.autofill:autofill': [],
  'androidx.sqlite:sqlite': [],
  'androidx.health.connect:connect-client': [],
  'androidx.media3:media3-transformer': [],
  'androidx.media3:media3-effect': [],
  'androidx.media3:media3-inspector': [],
  'androidx.camera:camera-core': [],
  'androidx.camera:camera-camera2': [],
  'androidx.camera:camera-lifecycle': [],
  'androidx.camera:camera-view': [],
  'com.facebook.fresco:animated-gif': [],
  'com.facebook.fresco:webpsupport': [],
  'com.facebook.fresco:animated-webp': [],
  'com.squareup.okhttp3:okhttp': [],
  'org.jetbrains.kotlinx:kotlinx-serialization-json': [],
  'org.jetbrains.kotlinx:kotlinx-coroutines-core': [],
  'org.bouncycastle:bcprov-jdk18on': [],
  'com.google.zxing:core': [],
  'org.eclipse.angus:angus-mail': [],
  'net.zetetic:sqlcipher-android': [],
  'dev.ffmpegkit-maintained:ffmpeg-kit-min': [],
  'com.microsoft.onnxruntime:onnxruntime-android': [],
  'cz.adaptech.tesseract4android:tesseract4android': [],
  'com.wireguard.android:tunnel': [],
  'com.celzero:firestack': [],
};

const attrsOf = (tag: string) => Object.fromEntries([...tag.matchAll(/([\w:]+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));
const usesPermissions = (xml: string) =>
  [...xml.replace(/<!--[\s\S]*?-->/g, '').matchAll(/<uses-permission(?:-sdk-23)?\b[^>]*>/g)].map((m) => attrsOf(m[0]));

/** The text of one entry in a zip (an AAR), from its central directory. */
function unzipEntry(zip: Buffer, name: string): string {
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  let at = zip.readUInt32LE(end + 16);
  for (let i = 0; i < zip.readUInt16LE(end + 10); i++) {
    const method = zip.readUInt16LE(at + 10);
    const size = zip.readUInt32LE(at + 20);
    const nameLength = zip.readUInt16LE(at + 28);
    const next = at + 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
    if (zip.toString('utf8', at + 46, at + 46 + nameLength) === name) {
      const local = zip.readUInt32LE(at + 42);
      const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      const data = zip.subarray(start, start + size);
      return (method === 8 ? inflateRawSync(data) : data).toString('utf8');
    }
    at = next;
  }
  throw new Error(`${name} is not in the archive`);
}

type Pkg = { dependencies?: Record<string, string>; devDependencies?: Record<string, string>; peerDependencies?: Record<string, string>; peerDependenciesMeta?: Record<string, { optional?: boolean }> };

/** The package folder that `from` resolves `name` to, walking up the node_modules folders like Node does. */
function resolvePackage(name: string, from: string): string | null {
  for (let dir = from; ; dir = dirname(dir)) {
    const candidate = join(dir, 'node_modules', name, 'package.json');
    if (existsSync(candidate)) return realpathSync(dirname(candidate));
    if (dirname(dir) === dir) return null;
  }
}

/** Every package folder autolinking can reach from the app (expo-modules-autolinking's recursive scan). */
function linkedPackages(appDir: string): string[] {
  const seen = new Set<string>();
  const visit = (dir: string, depth: number) => {
    const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as Pkg;
    const names = new Set(Object.keys(pkg.dependencies ?? {}));
    if (depth === 0) for (const n of Object.keys(pkg.devDependencies ?? {})) names.add(n);
    for (const n of Object.keys(pkg.peerDependencies ?? {})) if (!pkg.peerDependenciesMeta?.[n]?.optional) names.add(n);
    for (const name of names) {
      const found = resolvePackage(name, dir);
      if (found === null || seen.has(found)) continue;
      seen.add(found);
      visit(found, depth + 1);
    }
  };
  visit(appDir, 0);
  const modules = join(appDir, 'modules');
  if (existsSync(modules)) for (const m of readdirSync(modules)) seen.add(realpathSync(join(modules, m)));
  return [...seen];
}

/** The Maven coordinates (group:artifact) and local AAR files a build.gradle adds as implementation or api. */
function mavenDependencies(gradle: string): { coordinates: string[]; files: string[] } {
  const body = gradle.replace(/\/\/.*$/gm, '');
  const coordinates = [...body.matchAll(/^\s*(?:implementation|api)\s*\(?\s*["']([^:"'$]+):([^:"'$]+):[^"']*["']/gm)].map((m) => `${m[1]}:${m[2]}`);
  const files = [...body.matchAll(/^\s*(?:implementation|api)\s*\(?\s*files\(\s*["']([^"']+)["']/gm)].map((m) => m[1]);
  return { coordinates, files };
}

function mergedPermissions(appDir: string): { permissions: Set<string>; unknownLibraries: string[] } {
  const android = join(appDir, 'android', 'app');
  const main = readFileSync(join(android, 'src', 'main', 'AndroidManifest.xml'), 'utf8');
  const releasePath = join(android, 'src', 'release', 'AndroidManifest.xml');
  const appManifests = [main, existsSync(releasePath) ? readFileSync(releasePath, 'utf8') : ''];
  const removed = new Set(appManifests.flatMap(usesPermissions).filter((p) => p['tools:node'] === 'remove').map((p) => p['android:name']));
  const added = new Set(appManifests.flatMap(usesPermissions).filter((p) => p['tools:node'] !== 'remove').map((p) => p['android:name']));
  const unknownLibraries: string[] = [];
  const gradleFiles: { file: string; dir: string }[] = [{ file: join(android, 'build.gradle'), dir: android }];
  for (const dir of linkedPackages(appDir)) {
    const manifest = join(dir, 'android', 'src', 'main', 'AndroidManifest.xml');
    if (!existsSync(manifest)) continue;
    for (const p of usesPermissions(readFileSync(manifest, 'utf8'))) added.add(p['android:name']);
    // Our own modules' Maven libraries; an npm package's own Maven libraries are left to the release-time aapt2 check.
    if (!dir.includes(`${sep}node_modules${sep}`)) gradleFiles.push({ file: join(dir, 'android', 'build.gradle'), dir: join(dir, 'android') });
  }
  for (const { file, dir } of gradleFiles) {
    if (!existsSync(file)) continue;
    const { coordinates, files } = mavenDependencies(readFileSync(file, 'utf8'));
    for (const c of coordinates) {
      if (c.startsWith('com.facebook.react:') || c.startsWith('org.jetbrains.kotlin:')) continue;
      const known = MAVEN[c];
      if (known === undefined) unknownLibraries.push(c);
      else for (const p of known) added.add(PREFIX + p);
    }
    for (const f of files) {
      const aar = readFileSync(join(dir, f));
      for (const p of usesPermissions(unzipEntry(aar, 'AndroidManifest.xml'))) added.add(p['android:name']);
    }
  }
  return { permissions: new Set([...added].filter((p) => !removed.has(p)).map(short)), unknownLibraries };
}

/** The app's line under "## Android permissions" in AGENTS.md: `- <dir>: `A`, `B` (why), …`. */
function documented(agents: string, dir: string): string[] | null {
  const section = agents.split(/^## Android permissions\b/m)[1]?.split(/^## /m)[0] ?? '';
  const line = section.split('\n').find((l) => l.startsWith(`- \`${dir}\`:`));
  return line === undefined ? null : [...line.slice(`- \`${dir}\`:`.length).matchAll(/`([^`]+)`/g)].map((m) => m[1]);
}

const agents = readFileSync(join(ROOT, 'AGENTS.md'), 'utf8');
const androidApps = Object.entries(APPS).filter(([, app]) => existsSync(join(ROOT, app.dir, 'android', 'app', 'src', 'main', 'AndroidManifest.xml')));

test('every Android app is covered', () => {
  assert.ok(androidApps.length >= 11, `found ${androidApps.length}`);
});

for (const [id, app] of androidApps) {
  test(`${id}: the release permissions are exactly the ones AGENTS.md lists`, () => {
    const { permissions, unknownLibraries } = mergedPermissions(join(ROOT, app.dir));
    assert.deepEqual(unknownLibraries, [], `${id}: read these libraries' manifests and add them to MAVEN`);
    const listed = documented(agents, app.dir);
    assert.ok(listed, `${id}: AGENTS.md has no "- \`${app.dir}\`:" line under "## Android permissions"`);
    assert.deepEqual([...permissions].sort(), [...listed].sort(), `${id}: merged permissions differ from AGENTS.md`);
  });
}

// A runtime permission nobody asks for is only something a later bug could start using without the owner noticing.
// Each one an app holds must be named in its own code (outside tests), where it is checked or asked for.
const RUNTIME = [
  'READ_SMS', 'RECEIVE_SMS', 'READ_CONTACTS', 'READ_MEDIA_IMAGES', 'READ_MEDIA_VIDEO', 'READ_MEDIA_AUDIO', 'READ_MEDIA_VISUAL_USER_SELECTED',
  'CAMERA', 'RECORD_AUDIO', 'ACCESS_FINE_LOCATION', 'ACCESS_COARSE_LOCATION', 'ACCESS_BACKGROUND_LOCATION', 'POST_NOTIFICATIONS',
  'BLUETOOTH_CONNECT', 'BLUETOOTH_SCAN', 'NEARBY_WIFI_DEVICES', 'READ_PHONE_STATE', 'READ_CALENDAR', 'READ_CALL_LOG', 'BODY_SENSORS',
  'health.READ_STEPS', 'health.READ_SLEEP', 'health.READ_HEART_RATE',
];
// Asked for under another name: an Expo call, or Health Connect's per-record permission.
const ASKED_AS: Record<string, string> = {
  RECORD_AUDIO: 'requestRecordingPermissionsAsync',
  CAMERA: 'requestCameraPermissionsAsync',
  'health.READ_STEPS': 'getReadPermission(StepsRecord::class)',
  'health.READ_SLEEP': 'getReadPermission(SleepSessionRecord::class)',
  'health.READ_HEART_RATE': 'getReadPermission(HeartRateRecord::class)',
};
// Declared but never asked for, on purpose.
const NEVER_ASKED: Record<string, string[]> = {
  // Declaring it makes "Select photos" leave READ_MEDIA_IMAGES denied, so Deputy never works from a partial grant.
  'apps/deputy': ['READ_MEDIA_VISUAL_USER_SELECTED'],
};

function ownCode(appDir: string): string {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      // The app's own android/ is prebuild glue; modules keep their Kotlin under android/src/main.
      if (entry.isDirectory() && (['node_modules', 'build', 'ios', '__tests__', 'test', '.expo'].includes(entry.name) || path === join(appDir, 'android'))) continue;
      if (entry.isDirectory()) walk(path);
      else if (/\.(kt|java|ts|tsx)$/.test(entry.name)) out.push(readFileSync(path, 'utf8'));
    }
  };
  walk(appDir);
  return out.join('\n');
}

for (const [id, app] of androidApps) {
  test(`${id}: every runtime permission it holds is asked for or checked in its own code`, () => {
    const dir = join(ROOT, app.dir);
    const code = ownCode(dir);
    const unasked = [...mergedPermissions(dir).permissions]
      .filter((p) => RUNTIME.includes(p) && !(NEVER_ASKED[app.dir] ?? []).includes(p))
      .filter((p) => !new RegExp(`\\b${p.replace('health.', '')}\\b`).test(code) && !(ASKED_AS[p] && code.includes(ASKED_AS[p])));
    assert.deepEqual(unasked, [], `${id}: holds these runtime permissions but never asks for them; remove them`);
  });
}

// The ics-openvpn keep-alive job is persisted (setPersisted(true)), which JobScheduler refuses without
// RECEIVE_BOOT_COMPLETED; dropping the permission would make every OpenVPN connect throw.
test('open-tunnel keeps RECEIVE_BOOT_COMPLETED for the ics-openvpn keep-alive job even with its boot receiver removed', () => {
  const dir = join(ROOT, APPS['open-tunnel'].dir);
  assert.ok(mergedPermissions(dir).permissions.has('RECEIVE_BOOT_COMPLETED'));
  assert.match(readFileSync(join(dir, 'android/app/src/main/AndroidManifest.xml'), 'utf8'), /<receiver android:name="de\.blinkt\.openvpn\.OnBootReceiver" tools:node="remove"\/>/);
});
