// Seeded state machine over the whole release path: `pnpm release` (releaseAndroid with a fake build, the real uploader, the
// manifest publish main.ts does) against the real Store Worker (tools/store-api) on an in-memory bucket, the Store's own client
// (apps/store/src/api.ts) reading the manifest and signing a download, and the install checks (App.tsx's gates, then
// ApkVerifier's rules on the downloaded bytes). Releases run two at a time, interleaved request by request; requests fail before
// or after the Worker acts; the stored manifest is sometimes damaged (bad JSON, a foreign signing key, another package, a wrong
// hash, a missing file). After every step: nothing installs unless its bytes are a build of that app's compiled package with the
// release key and match the manifest's hash; a manifest a release wrote always points at the bytes it lists; the Store token can
// read and sign only; a release reported as published stays in the manifest until a later release of the same app replaces it
// (two releases of different apps at once both keep their entries: the manifest write is conditional on the version read).
// Prints the seed.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { ANDROID_PACKAGES, MANIFEST_PATH, SIGNING_CERT_SHA256, androidPackageFor, emptyManifest, nextVersionCode, type StoreManifest } from '@apps-hub/store-manifest';
import { handle, SIGNED_URL_TTL_S, type Bucket, type Env } from '../../../store-api/src/index.ts';
import { fetchManifest as storeFetchManifest, signUrl } from '../../../../apps/store/src/api.ts';
import { APPS } from '../apps.ts';
import { makeManifestApi, publishManifest, type Fetch } from '../publish.ts';
import { releaseAndroid } from '../release-android.ts';
import { makeUploader, type Send } from '../upload.ts';

const tmp = mkdtempSync(join(tmpdir(), 'release-flow-'));
after(() => rmSync(tmp, { recursive: true, force: true }));

function rng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (n: number) => Math.floor(next() * n);
  return { int, chance: (p: number) => next() < p, pick: <T>(xs: readonly T[]): T => xs[int(xs.length)]! };
}
type Rng = ReturnType<typeof rng>;

const IDS = ['netlens', 'deputy', 'halo'] as const;
const FOREIGN_CERT = 'f'.repeat(64);
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const etagOf = (b: Uint8Array) => `"${createHash('md5').update(b).digest('hex')}"`;

// A fake APK: what Android would read from it (package, signer) and some payload.
const apkBytes = (pkg: string, cert: string, payload: string) => Buffer.from(`APK|${pkg}|${cert}|${payload}`);
function readApk(b: Uint8Array): { pkg: string | null; certs: string[] } {
  const parts = Buffer.from(b).toString().split('|');
  return parts.length === 4 && parts[0] === 'APK' ? { pkg: parts[1]!, certs: [parts[2]!] } : { pkg: null, certs: [] };
}

function memoryBucket(): Bucket & { data: Map<string, Uint8Array> } {
  const data = new Map<string, Uint8Array>();
  const uploads = new Map<string, Map<number, Uint8Array>>();
  const bytesOf = async (s: ReadableStream) => new Uint8Array(await new Response(s).arrayBuffer());
  const multipart = (key: string, id: string) => ({
    async uploadPart(partNumber: number, value: ReadableStream) {
      const up = uploads.get(id);
      if (!up) throw new Error('no such upload');
      up.set(partNumber, await bytesOf(value));
      return { partNumber, etag: `e${partNumber}` };
    },
    async complete(parts: { partNumber: number; etag: string }[]) {
      const up = uploads.get(id);
      if (!up || parts.some((p) => !up.has(p.partNumber))) throw new Error('incomplete upload');
      data.set(key, Buffer.concat(parts.map((p) => up.get(p.partNumber)!)));
      uploads.delete(id);
    },
  });
  return {
    data,
    async createMultipartUpload(key) {
      const uploadId = `u${Math.random().toString(36).slice(2)}`;
      uploads.set(uploadId, new Map());
      return { uploadId, ...multipart(key, uploadId) };
    },
    resumeMultipartUpload: (key, uploadId) => multipart(key, uploadId),
    async get(key, options) {
      const o = data.get(key);
      if (!o) return null;
      const r = options?.range;
      return { body: new Blob([r ? o.slice(r.offset, r.offset + r.length) : o]).stream(), size: o.length, httpEtag: etagOf(o) };
    },
    async head(key) {
      const o = data.get(key);
      return o ? { size: o.length } : null;
    },
    // As R2: the ETag is the MD5 of the bytes, and a put whose If-Match / If-None-Match: * fails stores nothing (null).
    async put(key, value, options) {
      const bytes = await bytesOf(value);
      const current = data.get(key);
      const ifMatch = options?.onlyIf?.get('if-match');
      if (ifMatch != null && (!current || etagOf(current) !== ifMatch)) return null;
      if (options?.onlyIf?.get('if-none-match') === '*' && current) return null;
      data.set(key, bytes);
      return { httpEtag: etagOf(bytes) };
    },
  };
}

// Releases interleave request by request: each request waits here until the scheduler picks it.
function scheduler(r: Rng) {
  const waiting: (() => void)[] = [];
  let live = 0;
  return {
    wait: () => new Promise<void>((resolve) => waiting.push(resolve)),
    spawn<T>(p: () => Promise<T>): Promise<T> {
      live++;
      return p().finally(() => live--);
    },
    // Lets every live task run until it waits for the network or ends, then lets one waiting request go.
    async tick(): Promise<boolean> {
      const until = Date.now() + 5000; // the Worker's HMAC and the hash run off the main thread
      while (waiting.length < live && Date.now() < until) await new Promise((res) => setImmediate(res));
      if (waiting.length < live) throw new Error('a release neither waits nor ends');
      if (!waiting.length) return false;
      waiting.splice(r.int(waiting.length), 1)[0]!();
      return true;
    },
    get live() {
      return live;
    },
  };
}

// One release root per app id, as releaseAndroid reads it: app.json and the Expo template's build.gradle.
const root = join(tmp, 'root');
for (const id of IDS) {
  mkdirSync(join(root, APPS[id]!.dir, 'android/app'), { recursive: true });
  writeFileSync(join(root, APPS[id]!.dir, 'app.json'), JSON.stringify({ expo: { version: '1.0.0' } }));
  copyFileSync(new URL('./expo-template.build.gradle', import.meta.url), join(root, APPS[id]!.dir, 'android/app/build.gradle'));
}

async function run(seed: number, steps: number) {
  const r = rng(seed);
  const log: string[] = [];
  const fail = (what: string): never => assert.fail(`seed=${seed}: ${what}\n${log.slice(-30).join('\n')}`);
  let now = 1_800_000_000_000;
  const STORE = `store-token-${seed}`.padEnd(40, 's');
  const RELEASE = `release-token-${seed}`.padEnd(40, 'r');
  const env: Env & { BUCKET: ReturnType<typeof memoryBucket> } = { BUCKET: memoryBucket(), STORE_TOKEN: STORE, RELEASE_TOKEN: RELEASE, SIGNING_KEY: `signing-${seed}`.padEnd(40, 'k') };
  const serve = (req: Request) => handle(req, env, now);
  const sched = scheduler(r);
  const genuine = new Set<string>(); // sha256 of every APK a release built: right package, release key
  let builds = 0;
  let unreadable = false; // the stored manifest was made unreadable by something other than a release
  const released = new Set<string>(); // every Android entry a release wrote
  const tampered = new Set<string>(); // keys whose bytes something other than a release replaced
  const canon = (o: object) => JSON.stringify(o, Object.keys(o).sort());
  const counts = { published: 0, refused: 0, installs: 0, blocked: 0, damaged: 0, repaired: 0 };
  let lastGood: Uint8Array | undefined;

  // The release tool's network: sometimes the request never reaches the Worker, sometimes its answer never comes back.
  const send: Send = async (method, url, headers, body) => {
    await sched.wait();
    const fault = r.chance(0.04) ? r.pick(['before', 'after', '500'] as const) : null;
    if (fault === 'before') throw new Error('socket hang up');
    if (fault === '500') return { status: 503, text: 'unavailable' };
    const res = await serve(new Request(url, { method, headers, body: method === 'GET' ? undefined : body }));
    if (fault === 'after') throw new Error('socket hang up after the request was sent');
    return { status: res.status, text: await res.text() };
  };
  const upload = makeUploader('https://store.example', RELEASE, send, 96, 0);
  // As main.ts: the manifest is read with its version and written only over it, through the same faulty network.
  const fetchFn: Fetch = async (url, init) => {
    await sched.wait();
    const fault = r.chance(0.04) ? r.pick(['before', 'after', '500'] as const) : null;
    if (fault === 'before') throw new Error('socket hang up');
    if (fault === '500') return new Response('unavailable', { status: 503 });
    const res = await serve(new Request(url, init));
    if (fault === 'after') throw new Error('socket hang up after the request was sent');
    return res;
  };
  const manifestApi = makeManifestApi('https://store.example', RELEASE, fetchFn);
  const fetchManifest = async (): Promise<StoreManifest> => (await manifestApi.read()).manifest;
  const publish = (change: (live: StoreManifest) => StoreManifest) => publishManifest(manifestApi, change);
  // What each app's latest release reported as published; dropped when something other than a release edits the manifest.
  const expected = new Map<string, string>();
  const expectedCode = new Map<string, number>();
  let epoch = 0; // bumped by every damage or repair
  function checkPublished() {
    const raw = env.BUCKET.data.get(MANIFEST_PATH);
    if (unreadable || !raw || expected.size === 0) return;
    const m = JSON.parse(Buffer.from(raw).toString()) as StoreManifest;
    for (const [id, entry] of expected) {
      const live = m.apps.find((a) => a.id === id)?.android;
      if (!live) return fail(`${id}'s published release is missing from the manifest`);
      if (live.versionCode < expectedCode.get(id)! || (live.versionCode === expectedCode.get(id) && canon(live) !== entry)) {
        fail(`${id}'s published release v${expectedCode.get(id)} was replaced by v${live.versionCode} that is not newer`);
      }
    }
  }

  async function release(id: (typeof IDS)[number]) {
    const n = ++builds;
    const startEpoch = epoch;
    const pkg = APPS[id]!.android.packageName;
    const start = await fetchManifest();
    const versionCode = nextVersionCode(start, id);
    const apk = join(tmp, `s${seed}-b${n}.apk`);
    const bytes = apkBytes(pkg, SIGNING_CERT_SHA256, `${id} build ${n} at ${versionCode} ${'x'.repeat(r.int(200))}`);
    writeFileSync(apk, bytes);
    genuine.add(sha(bytes));
    log.push(`release ${n}: ${id} v${versionCode}`);
    const build = {
      assembleRelease: () => apk,
      inspectApk: () => ({ packageName: pkg, versionCode, versionName: '1.0.0', minSdk: 24, signers: [SIGNING_CERT_SHA256] }),
      sha256File: async (p: string) => sha(readFileSync(p)),
    };
    const manifest = await releaseAndroid({ root, id, fetchManifest, versionCode, changelog: '', commit: 'a'.repeat(40), build, upload, publish });
    const entry = manifest.apps.find((a) => a.id === id)!.android!;
    released.add(canon(entry));
    if (epoch === startEpoch && !(expectedCode.get(id)! > entry.versionCode)) {
      expected.set(id, canon(entry));
      expectedCode.set(id, entry.versionCode);
    }
    log.push(`release ${n}: ${id} v${versionCode} published`);
    counts.published++;
  }

  // Something other than a release changes the stored manifest (a bad hand edit, a damaged object).
  function damage() {
    epoch++;
    expected.clear();
    expectedCode.clear();
    const raw = env.BUCKET.data.get(MANIFEST_PATH);
    if (unreadable && r.chance(0.5)) {
      // The owner puts back the manifest from before it broke.
      if (lastGood) env.BUCKET.data.set(MANIFEST_PATH, lastGood);
      else env.BUCKET.data.delete(MANIFEST_PATH);
      unreadable = false;
      counts.repaired++;
      log.push('manifest repaired');
      return;
    }
    if (!unreadable) lastGood = raw;
    let m = emptyManifest();
    try {
      if (raw) m = JSON.parse(Buffer.from(raw).toString()) as StoreManifest;
    } catch {}
    const app = m.apps.length ? r.pick(m.apps) : null;
    const kind = r.int(7);
    if (kind === 0 || !app?.android) {
      env.BUCKET.data.set(MANIFEST_PATH, Buffer.from('{"schemaVersion":1,"apps":[{"id":'));
      unreadable = true;
    }
    else if (kind === 1) app.android.signingCertSha256 = FOREIGN_CERT;
    else if (kind === 2) app.android.packageName = 'com.evil.app';
    else if (kind === 3) app.android.sha256 = sha(Buffer.from(`other ${r.int(1e9)}`));
    else if (kind === 4) {
      // The listed file is replaced by an app signed with another key, or by another of the owner's apps; the hash in the
      // manifest is updated to match, or left as it was.
      const other = r.chance(0.5) ? apkBytes(app.android.packageName, FOREIGN_CERT, 'evil') : apkBytes(ANDROID_PACKAGES.store, SIGNING_CERT_SHA256, 'not this app');
      env.BUCKET.data.set(app.android.apkPath, other);
      tampered.add(app.android.apkPath);
      if (r.chance(0.5)) app.android.sha256 = sha(other);
    } else if (kind === 5) app.android.apkPath = 'apps/missing/android/1.apk';
    else {
      m.apps.push({ ...app, name: 'twice' });
      unreadable = true;
    }
    if (kind !== 0 && app?.android) env.BUCKET.data.set(MANIFEST_PATH, Buffer.from(JSON.stringify(m)));
    counts.damaged++;
    log.push(`manifest damaged (${kind})`);
  }

  // The Store, as App.tsx and the installer run it: the gates, a signed download, then ApkVerifier's rules on the bytes.
  async function storeInstalls() {
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => serve(new Request(input, init))) as typeof fetch;
    try {
      const creds = { apiUrl: 'https://store.example/', token: STORE };
      let m: StoreManifest;
      try {
        m = await storeFetchManifest(creds);
      } catch (e) {
        const msg = (e as Error).message;
        if (!/could not be read|Manifest request failed \(HTTP 404\)/.test(msg)) fail(`the Store failed to read the manifest: ${msg}`);
        if (!unreadable && env.BUCKET.data.has(MANIFEST_PATH)) fail(`a manifest a release wrote did not parse: ${msg}`);
        counts.blocked++;
        return;
      }
      for (const app of m.apps) {
        const rel = app.android;
        if (!rel) continue;
        // App.tsx install(): the pinned key and the compiled package, never the manifest's.
        const pkg = androidPackageFor(app.id);
        // An entry exactly as a release wrote it, over bytes nothing else replaced, must install.
        const genuineEntry = released.has(canon(rel)) && !tampered.has(rel.apkPath);
        if (rel.signingCertSha256 !== SIGNING_CERT_SHA256 || !pkg) {
          if (genuineEntry) fail(`a release-written entry for ${app.id} was blocked at the gate`);
          counts.blocked++;
          continue;
        }
        const url = await signUrl(creds, rel.apkPath);
        // A resumed download: the file in ranges.
        const chunks: Uint8Array[] = [];
        let at = 0;
        let status = 0;
        for (;;) {
          const res = await fetch(url, { headers: { range: `bytes=${at}-${at + 9 + r.int(100)}` } });
          status = res.status;
          if (res.status !== 206) break;
          const part = new Uint8Array(await res.arrayBuffer());
          chunks.push(part);
          at += part.length;
          const total = Number(res.headers.get('content-range')!.split('/')[1]);
          if (at >= total) break;
        }
        const bytes = Buffer.concat(chunks);
        const apk = readApk(bytes);
        const why =
          status !== 206 ? `HTTP ${status}` :
          sha(bytes) !== rel.sha256 ? 'hash' :
          apk.pkg === null ? 'unreadable' :
          apk.pkg !== pkg ? 'package' :
          JSON.stringify(apk.certs) !== JSON.stringify([SIGNING_CERT_SHA256]) ? 'signer' : null;
        if (why === null) {
          // An install: only ever a genuine build of this very app.
          if (!genuine.has(sha(bytes))) fail(`installed ${app.id} from bytes no release built`);
          if (apk.pkg !== ANDROID_PACKAGES[app.id as keyof typeof ANDROID_PACKAGES]) fail(`installed another package for ${app.id}`);
          counts.installs++;
        } else {
          if (genuineEntry) fail(`a release-written entry for ${app.id} v${rel.versionCode} failed its install check: ${why}`);
          counts.blocked++;
        }
      }
    } finally {
      globalThis.fetch = realFetch;
    }
  }

  // The Store token reads and signs only; a signed link opens only its own file, and only until it expires.
  async function storeTokenLimits() {
    const put = await serve(new Request(`https://store.example/admin/${MANIFEST_PATH}`, { method: 'PUT', headers: { authorization: `Bearer ${STORE}` }, body: '{}' }));
    if (put.status !== 401) fail(`the Store token wrote the manifest (${put.status})`);
    const sign = (path: string) => serve(new Request('https://store.example/sign', { method: 'POST', headers: { authorization: `Bearer ${STORE}` }, body: JSON.stringify({ path }) }));
    for (const path of [MANIFEST_PATH, '../manifest.json', 'apps/../manifest.json', 'models/x']) if ((await sign(path)).status !== 400) fail(`the Store token signed ${path}`);
    const key = r.pick([...env.BUCKET.data.keys()].filter((k) => k.startsWith('apps/')).concat(['apps/none.apk']));
    const { url } = (await (await sign(key)).json()) as { url: string };
    const other = url.replace(/\/f\/[^?]+/, `/f/${MANIFEST_PATH}`);
    if ((await serve(new Request(other))).status !== 403) fail('a signed link opened another file');
    now += (SIGNED_URL_TTL_S + 1) * 1000;
    if ((await serve(new Request(url))).status !== 403) fail('a signed link still worked after it expired');
  }

  const running = new Set<Promise<void>>();
  for (let step = 0; step < steps; step++) {
    const k = r.int(10);
    if (k < 3 && sched.live < 2) {
      const p: Promise<void> = sched.spawn(() => release(r.pick(IDS))).catch((e: Error) => {
        // A failed release: the network gave up (twice losing the answer to the request that finishes the file leaves "incomplete
        // upload"), or another release took its versionCode, or it could not read the manifest.
        if (!/socket hang up|unavailable|503|incomplete upload|another release|must exceed|GET manifest|kept changing|Expected|Invalid|JSON|listed twice/i.test(e.message)) fail(`a release failed oddly: ${e.message}`);
        log.push(`release failed: ${e.message.split('\n')[0]}`);
        counts.refused++;
      });
      running.add(p);
      void p.finally(() => running.delete(p));
    } else if (k < 7) {
      await sched.tick();
    } else if (k === 7 && r.chance(0.3)) {
      damage();
    } else if (k === 8) {
      await storeInstalls();
    } else {
      await storeTokenLimits();
    }
    checkPublished();
  }
  while (sched.live > 0) await sched.tick();
  await Promise.all(running);
  await storeInstalls();
  checkPublished();
  return counts;
}

test('releases, a damaged manifest and the Store: nothing installs without hash, package and signer, and a published release installs', async () => {
  const quiet = console.log;
  console.log = () => {};
  const total = { published: 0, refused: 0, installs: 0, blocked: 0, damaged: 0, repaired: 0 };
  try {
    for (let seed = 1; seed <= 150; seed++) {
      const c = await run(seed, 60);
      for (const k of Object.keys(total) as (keyof typeof total)[]) total[k] += c[k];
    }
  } finally {
    console.log = quiet;
  }
  console.log(JSON.stringify(total));
  for (const k of ['published', 'refused', 'installs', 'blocked', 'damaged'] as const) assert.ok(total[k] > 20, `only ${total[k]} ${k}: ${JSON.stringify(total)}`);
});
