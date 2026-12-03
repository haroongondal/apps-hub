// The manifest write against the real Store Worker (tools/store-api) on an in-memory bucket that keeps R2's conditional put.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { describe, it } from 'node:test';
import { MANIFEST_PATH, SIGNING_CERT_SHA256, emptyManifest, upsertAndroidRelease, type AndroidRelease, type StoreManifest } from '@apps-hub/store-manifest';
import { handle, type Bucket, type Env } from '../../../store-api/src/index.ts';
import { makeManifestApi, publishManifest, PUBLISH_ATTEMPTS, type Fetch } from '../publish.ts';

const RELEASE = 'r'.repeat(40);
const etagOf = (b: Uint8Array) => `"${createHash('md5').update(b).digest('hex')}"`;

function worker() {
  const data = new Map<string, Uint8Array>();
  const bucket = {
    async get(key: string) {
      const o = data.get(key);
      return o ? { body: new Blob([o]).stream(), size: o.length, httpEtag: etagOf(o) } : null;
    },
    async head(key: string) {
      const o = data.get(key);
      return o ? { size: o.length } : null;
    },
    async put(key: string, value: ReadableStream, options?: { onlyIf?: Headers }) {
      const bytes = new Uint8Array(await new Response(value).arrayBuffer());
      const current = data.get(key);
      const ifMatch = options?.onlyIf?.get('if-match');
      if (ifMatch != null && (!current || etagOf(current) !== ifMatch)) return null;
      if (options?.onlyIf?.get('if-none-match') === '*' && current) return null;
      data.set(key, bytes);
      return { httpEtag: etagOf(bytes) };
    },
  } as unknown as Bucket;
  const env: Env = { BUCKET: bucket, STORE_TOKEN: 's'.repeat(40), RELEASE_TOKEN: RELEASE, SIGNING_KEY: 'k'.repeat(40) };
  const requests: string[] = [];
  const fetchFn: Fetch = async (url, init) => {
    requests.push(`${init.method} ${new URL(url).pathname}`);
    return handle(new Request(url, init), env);
  };
  const stored = (): StoreManifest => JSON.parse(Buffer.from(data.get(MANIFEST_PATH)!).toString());
  return { data, fetchFn, requests, stored, api: makeManifestApi('https://store.example', RELEASE, fetchFn) };
}

const entry = (pkg: string, versionCode: number): AndroidRelease => ({
  packageName: pkg,
  versionCode,
  versionName: '1.0.0',
  minSdk: 24,
  apkPath: `apps/x/android/${versionCode}-${'c'.repeat(16)}.apk`,
  sha256: 'c'.repeat(64),
  signingCertSha256: SIGNING_CERT_SHA256,
  sizeBytes: 10,
  commit: 'a'.repeat(40),
});
const releaseOf = (id: string, pkg: string, versionCode: number) => (live: StoreManifest) =>
  upsertAndroidRelease(live, { id, name: id, changelog: '' }, entry(pkg, versionCode));
const codes = (m: StoreManifest) => Object.fromEntries(m.apps.map((a) => [a.id, a.android?.versionCode]));

describe('publishManifest', () => {
  it('keeps both entries when two releases of different apps publish at once', async () => {
    const w = worker();
    await publishManifest(w.api, (m) => releaseOf('deputy', 'com.haroon.deputy', 4)(releaseOf('netlens', 'app.netlens', 7)(m)));
    // Both releases read the same manifest; netlens writes first; deputy's write over the old version must not drop it.
    const a = await w.api.read();
    const b = await w.api.read();
    assert.equal(await w.api.write(releaseOf('netlens', 'app.netlens', 8)(a.manifest), a.etag), 'ok');
    assert.equal(await w.api.write(releaseOf('deputy', 'com.haroon.deputy', 5)(b.manifest), b.etag), 'conflict');
    assert.deepEqual(codes(w.stored()), { netlens: 8, deputy: 4 });
    // What the release tool does on that conflict: read again and apply its entry to what is there now.
    // Here a halo release also publishes right after deputy's first read, so deputy conflicts once more and reads a third time.
    let reads = 0;
    const racing = {
      read: async () => {
        const r = await w.api.read();
        if (++reads === 1) await publishManifest(w.api, releaseOf('halo', 'com.haroon.halo', 2));
        return r;
      },
      write: w.api.write,
    };
    await publishManifest(racing, releaseOf('deputy', 'com.haroon.deputy', 5));
    assert.equal(reads, 2);
    assert.deepEqual(codes(w.stored()), { netlens: 8, deputy: 5, halo: 2 });
  });

  it('a field this tool does not know survives a publish', async () => {
    const w = worker();
    await publishManifest(w.api, releaseOf('netlens', 'app.netlens', 2));
    // A later tool wrote fields this one does not know: at the top, on an app and in its Android entry. Publishing another
    // app must keep them all (a tool that dropped unknown keys would wipe, say, every description).
    const later = w.stored() as unknown as Record<string, unknown> & { apps: Record<string, unknown>[] };
    const first = later.apps[0]!;
    const seeded = { ...later, futureTop: 'top', apps: [{ ...first, futureApp: [1, 2], android: { ...(first.android as object), futureAndroid: true } }] };
    const { etag } = await w.api.read();
    assert.equal(await w.api.write(seeded as unknown as StoreManifest, etag), 'ok');
    await publishManifest(w.api, releaseOf('halo', 'com.haroon.halo', 2));
    const after = w.stored() as unknown as Record<string, unknown> & { apps: (Record<string, unknown> & { android: Record<string, unknown> })[] };
    assert.equal(after.futureTop, 'top');
    const netlens = after.apps.find((a) => a.id === 'netlens')!;
    assert.deepEqual(netlens.futureApp, [1, 2]);
    assert.equal(netlens.android.futureAndroid, true);
    assert.deepEqual(codes(after as unknown as StoreManifest), { netlens: 2, halo: 2 });
  });

  it('writes the first manifest only while there is none', async () => {
    const w = worker();
    const a = await w.api.read();
    const b = await w.api.read();
    assert.equal(a.etag, null);
    assert.equal(await w.api.write(releaseOf('netlens', 'app.netlens', 2)(a.manifest), a.etag), 'ok');
    assert.equal(await w.api.write(releaseOf('halo', 'com.haroon.halo', 2)(b.manifest), b.etag), 'conflict');
    assert.deepEqual(codes(w.stored()), { netlens: 2 });
  });

  it('gives up after a few conflicts, and a change that throws writes nothing', async () => {
    const w = worker();
    await publishManifest(w.api, releaseOf('netlens', 'app.netlens', 2));
    let writes = 0;
    const busy = { read: w.api.read, write: async () => (writes++, 'conflict' as const) };
    await assert.rejects(publishManifest(busy, releaseOf('halo', 'com.haroon.halo', 2)), /kept changing/);
    assert.equal(writes, PUBLISH_ATTEMPTS);
    // Another release of the same app took this versionCode meanwhile: upsert refuses, and nothing is written.
    const before = w.requests.length;
    await assert.rejects(publishManifest(w.api, releaseOf('netlens', 'app.netlens', 2)), /must exceed/);
    assert.deepEqual(w.requests.slice(before), ['GET /manifest.json']);
    assert.deepEqual(codes(w.stored()), { netlens: 2 });
  });

  it('refuses to release through a Worker that sends no ETag (it would take any write blind)', async () => {
    const old: Fetch = async () => new Response(JSON.stringify(emptyManifest()), { status: 200 });
    await assert.rejects(makeManifestApi('https://store.example', RELEASE, old).read(), /sent no ETag\. Deploy tools\/store-api/);
  });

  it('publishes through a proxy that weakens the ETag when it compresses the reply (W/"…")', async () => {
    // Cloudflare may turn a strong ETag into a weak one on a compressed reply; the If-Match the tool sends must still be the version.
    const w = worker();
    await publishManifest(w.api, releaseOf('netlens', 'app.netlens', 2));
    const weakening: Fetch = async (url, init) => {
      const res = await w.fetchFn(url, init);
      const etag = res.headers.get('etag');
      if (init.method !== 'GET' || !etag) return res;
      const headers = new Headers(res.headers);
      headers.set('etag', `W/${etag}`);
      return new Response(res.body, { status: res.status, headers });
    };
    const api = makeManifestApi('https://store.example', RELEASE, weakening);
    await publishManifest(api, releaseOf('halo', 'com.haroon.halo', 2));
    assert.deepEqual(codes(w.stored()), { netlens: 2, halo: 2 });
    // Without the Worker's own header the weak ETag alone still names the version once its W/ is taken off.
    const bare: Fetch = async (url, init) => {
      const res = await weakening(url, init);
      const headers = new Headers(res.headers);
      headers.delete('x-manifest-etag');
      return new Response(res.body, { status: res.status, headers });
    };
    await publishManifest(makeManifestApi('https://store.example', RELEASE, bare), releaseOf('deputy', 'com.haroon.deputy', 3));
    assert.deepEqual(codes(w.stored()), { netlens: 2, halo: 2, deputy: 3 });
  });

  it('prefers the Worker\'s x-manifest-etag and refuses a version that is not one quoted tag', async () => {
    const w = worker();
    await publishManifest(w.api, releaseOf('netlens', 'app.netlens', 2));
    const res = await w.fetchFn('https://store.example/manifest.json', { method: 'GET', headers: { authorization: `Bearer ${RELEASE}` } });
    assert.equal(res.headers.get('x-manifest-etag'), res.headers.get('etag'));
    const odd = (etag: string): Fetch => async () => new Response(JSON.stringify(emptyManifest()), { status: 200, headers: { etag } });
    for (const etag of ['W/', 'W/W/"a"', '"a", "b"', '*', 'abc']) {
      await assert.rejects(makeManifestApi('https://store.example', RELEASE, odd(etag)).read(), /ETag/, etag);
    }
  });

  it('a write the Worker refuses for another reason is an error, not a conflict', async () => {
    const refusing: Fetch = async () => new Response('unauthorized', { status: 401 });
    await assert.rejects(makeManifestApi('https://store.example', RELEASE, refusing).write(emptyManifest(), '"x"'), /PUT manifest: 401/);
  });
});
