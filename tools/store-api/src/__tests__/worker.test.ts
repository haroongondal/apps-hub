import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { handle, parseRange, SIGNED_URL_TTL_S, type Bucket, type Env, type PutOptions } from '../index.ts';

type Stored = { bytes: ArrayBuffer; type?: string; etag: string };

// As R2: the ETag is the MD5 of the bytes (quoted in httpEtag), and onlyIf's If-Match / If-None-Match: * decide the put.
const etagOf = (bytes: ArrayBuffer) => `"${createHash('md5').update(new Uint8Array(bytes)).digest('hex')}"`;
function conditionHolds(current: { etag: string } | undefined, onlyIf?: Headers): boolean {
  const ifMatch = onlyIf?.get('if-match');
  const ifNoneMatch = onlyIf?.get('if-none-match');
  if (ifMatch != null && current?.etag !== ifMatch) return false;
  if (ifNoneMatch === '*' && current) return false;
  return true;
}

function fakeBucket(): Bucket & { data: Map<string, Stored> } {
  const data = new Map<string, Stored>();
  const uploads = new Map<string, { type?: string; parts: Map<number, ArrayBuffer> }>();
  const multipart = (key: string, id: string) => ({
    async uploadPart(partNumber: number, value: ReadableStream) {
      uploads.get(id)!.parts.set(partNumber, await new Response(value).arrayBuffer());
      return { partNumber, etag: `e${partNumber}` };
    },
    async complete(parts: { partNumber: number; etag: string }[]) {
      const up = uploads.get(id)!;
      const chunks = parts.map((p) => new Uint8Array(up.parts.get(p.partNumber)!));
      const bytes = await new Blob(chunks).arrayBuffer();
      data.set(key, { bytes, type: up.type, etag: etagOf(bytes) });
    },
  });
  return {
    data,
    async createMultipartUpload(key: string, options?: { httpMetadata?: { contentType?: string } }) {
      const uploadId = `u${uploads.size + 1}`;
      uploads.set(uploadId, { type: options?.httpMetadata?.contentType, parts: new Map() });
      return { uploadId, ...multipart(key, uploadId) };
    },
    resumeMultipartUpload: (key: string, uploadId: string) => multipart(key, uploadId),
    async get(key: string, options?: { range?: { offset: number; length: number } }) {
      const o = data.get(key);
      if (!o) return null;
      const r = options?.range;
      const bytes = r ? o.bytes.slice(r.offset, r.offset + r.length) : o.bytes;
      return { body: new Blob([bytes]).stream(), size: o.bytes.byteLength, httpMetadata: { contentType: o.type }, httpEtag: o.etag };
    },
    async head(key: string) {
      const o = data.get(key);
      return o ? { size: o.bytes.byteLength } : null;
    },
    async put(key: string, value: ReadableStream, options?: PutOptions) {
      const bytes = await new Response(value).arrayBuffer();
      if (!conditionHolds(data.get(key), options?.onlyIf)) return null;
      const etag = etagOf(bytes);
      data.set(key, { bytes, type: options?.httpMetadata?.contentType, etag });
      return { httpEtag: etag };
    },
  };
}

const STORE = 's'.repeat(40);
const RELEASE = 'r'.repeat(40);
const env = (): Env & { BUCKET: ReturnType<typeof fakeBucket> } => ({
  BUCKET: fakeBucket(),
  STORE_TOKEN: STORE,
  RELEASE_TOKEN: RELEASE,
  SIGNING_KEY: 'k'.repeat(40),
});
const req = (method: string, path: string, token?: string, body?: BodyInit, headers: Record<string, string> = {}) =>
  new Request(`https://store.example${path}`, {
    method,
    body,
    headers: token ? { authorization: `Bearer ${token}`, ...headers } : headers,
  });
// The first manifest: written only while there is none.
const FIRST = { 'if-none-match': '*' };

test('upload needs the release token; store token is rejected', async () => {
  const e = env();
  assert.equal((await handle(req('PUT', '/admin/manifest.json', STORE, '{}', FIRST), e)).status, 401);
  assert.equal((await handle(req('PUT', '/admin/manifest.json', RELEASE, '{"a":1}', FIRST), e)).status, 204);
  assert.equal((await handle(req('PUT', '/admin/../x', RELEASE, 'x'), e)).status, 404);
});

test('manifest is readable with either token, not without', async () => {
  const e = env();
  await handle(req('PUT', '/admin/manifest.json', RELEASE, '{"a":1}', FIRST), e);
  assert.equal((await handle(req('GET', '/manifest.json'), e)).status, 401);
  assert.equal((await handle(req('GET', '/manifest.json', 'wrong'), e)).status, 401);
  const res = await handle(req('GET', '/manifest.json', STORE), e);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { a: 1 });
  assert.equal(res.headers.get('cache-control'), 'private, no-store');
});

test('signed URL downloads until it expires and rejects tampering', async () => {
  const e = env();
  await handle(req('PUT', '/admin/apps/netlens/android/2.apk', RELEASE, 'APK'), e);
  const now = 1_800_000_000_000;
  const signed = await handle(req('POST', '/sign', STORE, JSON.stringify({ path: 'apps/netlens/android/2.apk' })), e, now);
  const { url } = (await signed.json()) as { url: string };
  const path = new URL(url).pathname + new URL(url).search;

  const ok = await handle(req('GET', path), e, now + 1000);
  assert.equal(ok.status, 200);
  assert.equal(await ok.text(), 'APK');
  assert.equal(ok.headers.get('cache-control'), 'private, no-store');
  assert.equal((await handle(req('GET', path), e, now + SIGNED_URL_TTL_S * 1000 + 1)).status, 403);
  assert.equal((await handle(req('GET', path.replace('2.apk', '3.apk')), e, now)).status, 403);
});

test('sign refuses paths outside apps/ and unauthenticated callers', async () => {
  const e = env();
  assert.equal((await handle(req('POST', '/sign', STORE, JSON.stringify({ path: 'manifest.json' })), e)).status, 400);
  assert.equal((await handle(req('POST', '/sign', undefined, JSON.stringify({ path: 'apps/x' })), e)).status, 401);
});

test('short or missing tokens never authorize', async () => {
  const e = { ...env(), STORE_TOKEN: '' };
  assert.equal((await handle(req('GET', '/manifest.json', ''), e)).status, 401);
});

const SHA = 'ab'.repeat(32);

test('models route serves a stored model without any token', async () => {
  const e = env();
  await handle(req('PUT', `/admin/models/${SHA}`, RELEASE, 'ONNX'), e);
  const res = await handle(req('GET', `/models/${SHA}`), e);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-length'), '4');
  assert.equal(res.headers.get('cache-control'), 'public, max-age=31536000, immutable');
  assert.equal(await res.text(), 'ONNX');
  // a public read must not depend on signing config
  assert.equal((await handle(req('GET', `/models/${SHA}`), { ...e, SIGNING_KEY: '' })).status, 200);
});

test('models are served as opaque bytes whatever type the uploader gave', async () => {
  const e = env();
  const put = new Request(`https://store.example/admin/models/${SHA}`, {
    method: 'PUT',
    body: '<script>alert(1)</script>',
    headers: { authorization: `Bearer ${RELEASE}`, 'content-type': 'text/html' },
  });
  await handle(put, e);
  const res = await handle(req('GET', `/models/${SHA}`), e);
  assert.equal(res.headers.get('content-type'), 'application/octet-stream');
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
});

test('models route 404s for a missing model', async () => {
  assert.equal((await handle(req('GET', `/models/${SHA}`), env())).status, 404);
});

test('models route refuses anything but 64 lowercase hex', async () => {
  const e = env();
  const asked: string[] = [];
  const get = e.BUCKET.get.bind(e.BUCKET);
  e.BUCKET.get = (key: string) => (asked.push(key), get(key));
  for (const k of ['apps/netlens/android/2.apk', 'manifest.json', `models/${SHA}`]) {
    await e.BUCKET.put(k, new Blob(['SECRET']).stream());
  }
  asked.length = 0;
  const bad = [
    `/models/${SHA.toUpperCase()}`,
    `/models/${SHA.slice(1)}`,
    `/models/${SHA}0`,
    `/models/${SHA}/x`,
    `/models/${SHA}/`,
    `/models/${SHA}.onnx`,
    `/models/${SHA}%00`,
    `/models/%61${SHA.slice(1)}`,
    `/models/${SHA}%2F..%2Fmanifest.json`,
    `/models/..%2Fapps%2Fnetlens%2Fandroid%2F2.apk`,
    `/models//${SHA}`,
    `//models/${SHA}`,
    `/Models/${SHA}`,
    `/models/`,
    `/models`,
    `/models/apps/netlens/android/2.apk`,
  ];
  for (const p of bad) assert.equal((await handle(req('GET', p), e)).status, 404, p);
  // the URL parser reroutes these to /manifest.json, which still needs a token
  for (const p of ['/models/../manifest.json', '/models/%2e%2e/manifest.json']) {
    assert.equal((await handle(req('GET', p), e)).status, 401, p);
  }
  // a query string is not part of the key
  assert.equal((await handle(req('GET', `/models/${SHA}?x=../manifest.json`), e)).status, 200);
  assert.deepEqual([...new Set(asked)], [`models/${SHA}`]);
});

test('models route is GET only and never writes', async () => {
  const e = env();
  const before = new Map(e.BUCKET.data);
  for (const m of ['PUT', 'POST', 'DELETE', 'PATCH']) {
    const res = await handle(req(m, `/models/${SHA}`, undefined, 'X'), e);
    assert.ok([401, 404].includes(res.status), `${m} ${res.status}`);
    assert.equal((await handle(req(m, `/models/${SHA}`, RELEASE, 'X'), e)).status, 404, m);
  }
  assert.deepEqual(e.BUCKET.data, before);
});

test('apps keys stay private', async () => {
  const e = env();
  await handle(req('PUT', '/admin/apps/netlens/android/2.apk', RELEASE, 'APK'), e);
  for (const p of ['/models/apps/netlens/android/2.apk', '/models/../apps/netlens/android/2.apk', '/apps/netlens/android/2.apk']) {
    assert.equal((await handle(req('GET', p), e)).status, 404, p);
  }
  assert.equal((await handle(req('GET', '/manifest.json'), e)).status, 401);
});

test('a big file goes up in parts and reads back whole; only the release token may do it', async () => {
  const e = env();
  const key = '/admin/apps/design-editor/android/22.apk';
  assert.equal((await handle(req('POST', `${key}?uploads`, STORE), e)).status, 401);
  const started = await handle(req('POST', `${key}?uploads`, RELEASE), e);
  const { uploadId } = (await started.json()) as { uploadId: string };

  const parts = [];
  for (const [n, text] of [[1, 'AAAA'], [2, 'BB']] as const) {
    const res = await handle(req('PUT', `${key}?uploadId=${uploadId}&part=${n}`, RELEASE, text), e);
    assert.equal(res.status, 200);
    parts.push(await res.json());
  }
  assert.equal((await handle(req('PUT', `${key}?uploadId=${uploadId}&part=0`, RELEASE, 'x'), e)).status, 400);
  assert.equal((await handle(req('POST', `${key}?uploadId=${uploadId}`, RELEASE, JSON.stringify({ parts: [] })), e)).status, 400);
  assert.equal((await handle(req('POST', `${key}?uploadId=${uploadId}`, RELEASE, JSON.stringify({ parts })), e)).status, 204);
  assert.equal(new TextDecoder().decode(e.BUCKET.data.get('apps/design-editor/android/22.apk')!.bytes), 'AAAABB');
});

test('parseRange reads one range and ignores the rest', () => {
  assert.deepEqual(parseRange('bytes=2-5', 10), { kind: 'range', start: 2, end: 5 });
  assert.deepEqual(parseRange('bytes=4-', 10), { kind: 'range', start: 4, end: 9 });
  assert.deepEqual(parseRange('bytes=4-99', 10), { kind: 'range', start: 4, end: 9 });
  assert.deepEqual(parseRange('bytes=-3', 10), { kind: 'range', start: 7, end: 9 });
  assert.deepEqual(parseRange('bytes=10-', 10), { kind: 'unsatisfiable' });
  assert.deepEqual(parseRange('bytes=0-1,3-4', 10), { kind: 'ignore' });
  assert.deepEqual(parseRange('bytes=5-2', 10), { kind: 'ignore' });
  assert.deepEqual(parseRange('items=1-2', 10), { kind: 'ignore' });
  assert.deepEqual(parseRange(null, 10), { kind: 'ignore' });
});

async function signedGet(e: Env, key: string, range?: string) {
  const signed = (await (await handle(req('POST', '/sign', STORE, JSON.stringify({ path: key })), e, 1_000_000)).json()) as { url: string };
  const u = new URL(signed.url);
  return handle(new Request(signed.url, { headers: range ? { range } : {} }), e, 1_000_000 + 1000).then((r) => ({ r, u }));
}

test('a signed download answers a Range request with 206 and Content-Range', async () => {
  const e = env();
  await handle(req('PUT', '/admin/apps/x/a.apk', RELEASE, '0123456789'), e);
  const full = (await signedGet(e, 'apps/x/a.apk')).r;
  assert.equal(full.status, 200);
  assert.equal(full.headers.get('accept-ranges'), 'bytes');
  assert.equal(await full.text(), '0123456789');

  const part = (await signedGet(e, 'apps/x/a.apk', 'bytes=4-')).r;
  assert.equal(part.status, 206);
  assert.equal(part.headers.get('content-range'), 'bytes 4-9/10');
  assert.equal(part.headers.get('content-length'), '6');
  assert.equal(await part.text(), '456789');

  const mid = (await signedGet(e, 'apps/x/a.apk', 'bytes=2-3')).r;
  assert.equal(mid.status, 206);
  assert.equal(mid.headers.get('content-range'), 'bytes 2-3/10');
  assert.equal(await mid.text(), '23');
});

test('a Range past the end gets 416 with the size; a multi-range gets the whole file', async () => {
  const e = env();
  await handle(req('PUT', '/admin/apps/x/a.apk', RELEASE, '0123456789'), e);
  const past = (await signedGet(e, 'apps/x/a.apk', 'bytes=10-')).r;
  assert.equal(past.status, 416);
  assert.equal(past.headers.get('content-range'), 'bytes */10');
  const multi = (await signedGet(e, 'apps/x/a.apk', 'bytes=0-1,4-5')).r;
  assert.equal(multi.status, 200);
  assert.equal(await multi.text(), '0123456789');
});

test('a Range request still needs a valid signature and a real file', async () => {
  const e = env();
  const bad = await handle(new Request('https://store.example/f/apps/x/a.apk?exp=9999999999&sig=nope', { headers: { range: 'bytes=1-' } }), e, 1000);
  assert.equal(bad.status, 403);
  assert.equal((await signedGet(e, 'apps/x/missing.apk', 'bytes=1-')).r.status, 404);
});

test('a signed URL is bound to its exact key; encoded, dotted or doubled paths never reach another file', async () => {
  const e = env();
  await handle(req('PUT', '/admin/apps/netlens/android/2.apk', RELEASE, 'APK'), e);
  await handle(req('PUT', '/admin/manifest.json', RELEASE, '{"secret":1}', FIRST), e);
  const now = 1_800_000_000_000;
  const signed = await handle(req('POST', '/sign', STORE, JSON.stringify({ path: 'apps/netlens/android/2.apk' })), e, now);
  const u = new URL(((await signed.json()) as { url: string }).url);
  const q = u.search;
  for (const p of [
    `/f/apps/netlens/android/../../../manifest.json${q}`,
    `/f/apps%2F..%2F..%2Fmanifest.json${q}`,
    `/f//apps/netlens/android/2.apk${q}`,
    `/f/apps/netlens/android/2.apk/${q}`,
    `/f/APPS/netlens/android/2.apk${q}`,
    `/f/apps/netlens/android/2.apk${q.replace(/sig=[^&]+/, 'sig=')}`,
    `/f/apps/netlens/android/2.apk${q.replace(/exp=\d+/, 'exp=99999999999')}`,
  ]) {
    assert.equal((await handle(req('GET', p), e, now)).status, 403, p);
  }
  for (const path of ['apps/../manifest.json', 'apps/a\nb', '/apps/x', 'apps/%2e%2e/manifest.json', 'apps/x/../../manifest.json', '']) {
    assert.equal((await handle(req('POST', '/sign', STORE, JSON.stringify({ path })), e, now)).status, 400, JSON.stringify(path));
  }
  assert.equal((await handle(req('POST', '/sign', STORE, '{not json'), e, now)).status, 400);
  assert.equal((await handle(req('POST', '/sign', STORE, JSON.stringify({ path: 5 })), e, now)).status, 400);
});

test('only a Bearer token of the right kind opens the manifest; a raw or near-miss token does not', async () => {
  const e = env();
  await handle(req('PUT', '/admin/manifest.json', RELEASE, '{"a":1}', FIRST), e);
  const raw = (h: string) => new Request('https://store.example/manifest.json', { headers: { authorization: h } });
  for (const h of [`Bearer ${STORE}x`, `Bearer ${STORE.slice(1)}`, `Basic ${STORE}`, `Bearer  ${STORE}`, 'Bearer ']) {
    assert.equal((await handle(raw(h), e)).status, 401, h);
  }
  assert.equal((await handle(raw(`Bearer ${STORE}`), e)).status, 200);
});

test('a short signing key is treated as not configured, so download links cannot be guessed', async () => {
  const e = { ...env(), SIGNING_KEY: 'k'.repeat(31) };
  assert.equal((await handle(req('POST', '/sign', STORE, JSON.stringify({ path: 'apps/x' })), e)).status, 500);
  assert.equal((await handle(req('GET', '/manifest.json', STORE), e)).status, 500);
});

test('an empty uploadId is refused, never written as the whole file', async () => {
  const e = env();
  await handle(req('PUT', '/admin/apps/x/android/3.apk', RELEASE, 'WHOLE'), e);
  assert.equal((await handle(req('PUT', '/admin/apps/x/android/3.apk?uploadId=&part=1', RELEASE, 'PART'), e)).status, 400);
  assert.equal((await handle(req('POST', '/admin/apps/x/android/3.apk?uploadId=', RELEASE, JSON.stringify({ parts: [{ partNumber: 1, etag: 'e1' }] })), e)).status, 400);
  assert.equal(new TextDecoder().decode(e.BUCKET.data.get('apps/x/android/3.apk')!.bytes), 'WHOLE');
});

// Two releases of different apps both read the manifest, change it and write it back. Without a condition the slower
// write dropped the faster one's entry; now a write must name the version it read.
test('the manifest is written only over the version the release read', async () => {
  const e = env();
  const put = (body: string, headers: Record<string, string>) => handle(req('PUT', '/admin/manifest.json', RELEASE, body, headers), e);
  const read = async () => {
    const res = await handle(req('GET', '/manifest.json', RELEASE), e);
    return { etag: res.headers.get('etag'), body: await res.text() };
  };

  // No manifest yet: only If-None-Match: * writes it, and only once.
  assert.equal((await put('{"v":0}', { 'if-match': '"abc"' })).status, 412);
  const first = await put('{"v":1}', FIRST);
  assert.equal(first.status, 204);
  assert.equal((await put('{"v":"again"}', FIRST)).status, 412);
  const v1 = await read();
  assert.equal(v1.body, '{"v":1}');
  assert.match(v1.etag ?? '', /^"[0-9a-f]{32}"$/);
  assert.equal(first.headers.get('etag'), v1.etag);
  // The same version in the Worker's own header, which a compressing proxy leaves alone.
  assert.equal(first.headers.get('x-manifest-etag'), v1.etag);
  assert.equal((await handle(req('GET', '/manifest.json', RELEASE), e)).headers.get('x-manifest-etag'), v1.etag);

  // Release A and release B both read v1; A writes first; B's write over v1 is refused and changes nothing.
  assert.equal((await put('{"v":"A"}', { 'if-match': v1.etag! })).status, 204);
  const b = await put('{"v":"B"}', { 'if-match': v1.etag! });
  assert.equal(b.status, 412);
  const v2 = await read();
  assert.equal(v2.body, '{"v":"A"}');
  // B reads again and writes over what A wrote.
  assert.equal((await put('{"v":"A+B"}', { 'if-match': v2.etag! })).status, 204);
  assert.equal((await read()).body, '{"v":"A+B"}');
});

test('a manifest write without exactly one condition, or in parts, is refused and changes nothing', async () => {
  const e = env();
  await handle(req('PUT', '/admin/manifest.json', RELEASE, '{"keep":1}', FIRST), e);
  const { etag } = { etag: (await handle(req('GET', '/manifest.json', RELEASE), e)).headers.get('etag')! };
  const cases: [string, string, Record<string, string>, number][] = [
    ['PUT', '/admin/manifest.json', {}, 428],
    ['PUT', '/admin/manifest.json', { 'if-match': etag, 'if-none-match': '*' }, 428],
    ['PUT', '/admin/manifest.json', { 'if-match': '*' }, 400],
    ['PUT', '/admin/manifest.json', { 'if-match': `W/${etag}` }, 400],
    ['PUT', '/admin/manifest.json', { 'if-match': `${etag}, "x"` }, 400],
    ['PUT', '/admin/manifest.json', { 'if-none-match': etag }, 400],
    ['POST', '/admin/manifest.json?uploads', { 'if-match': etag }, 400],
    ['PUT', '/admin/manifest.json?uploadId=u1&part=1', { 'if-match': etag }, 400],
    ['POST', '/admin/manifest.json?uploadId=u1', { 'if-match': etag }, 400],
    ['PUT', '/admin/manifest.json?x=1', { 'if-match': etag }, 400],
  ];
  for (const [method, path, headers, code] of cases) {
    const res = await handle(req(method, path, RELEASE, method === 'PUT' || method === 'POST' ? '{"lost":1}' : undefined, headers), e);
    assert.equal(res.status, code, `${method} ${path} ${JSON.stringify(headers)}`);
  }
  // A write with the right version but no body would leave an empty manifest.
  assert.equal((await handle(req('PUT', '/admin/manifest.json', RELEASE, undefined, { 'if-match': etag }), e)).status, 400);
  assert.equal(new TextDecoder().decode(e.BUCKET.data.get('manifest.json')!.bytes), '{"keep":1}');
  // The Store token still cannot write it, even with the right version.
  assert.equal((await handle(req('PUT', '/admin/manifest.json', STORE, '{}', { 'if-match': etag }), e)).status, 401);
});

test('an APK upload stays an unconditional write', async () => {
  const e = env();
  assert.equal((await handle(req('PUT', '/admin/apps/netlens/android/2-abc.apk', RELEASE, 'one'), e)).status, 204);
  assert.equal((await handle(req('PUT', '/admin/apps/netlens/android/2-abc.apk', RELEASE, 'two'), e)).status, 204);
  assert.equal(new TextDecoder().decode(e.BUCKET.data.get('apps/netlens/android/2-abc.apk')!.bytes), 'two');
});

// ST3 (Wave 29): the Worker stores the manifest as the release tool wrote it and never reads its fields, so an app's new
// one-line description is served byte for byte, as is a manifest without one.
test('a manifest with an app description is served exactly as written', async () => {
  const e = env();
  const body = JSON.stringify({
    schemaVersion: 1,
    generatedAt: '2026-12-03T00:00:00.000Z',
    apps: [
      { id: 'store', name: 'Store', description: 'Installs your apps and keeps them up to date.', changelog: '' },
      { id: 'halo', name: 'Halo', changelog: '' },
    ],
  });
  assert.equal((await handle(req('PUT', '/admin/manifest.json', RELEASE, body, FIRST), e)).status, 204);
  const res = await handle(req('GET', '/manifest.json', STORE), e);
  assert.equal(res.status, 200);
  assert.equal(await res.text(), body);
});
