import { MANIFEST_PATH } from '@apps-hub/store-manifest';

interface StoredObject {
  body: ReadableStream;
  /** Size of the whole object, even when only a range was read. */
  size: number;
  httpMetadata?: { contentType?: string };
  /** R2's quoted ETag; the manifest's is the version a release writes against. */
  httpEtag?: string;
}

export interface PutOptions {
  httpMetadata?: { contentType?: string };
  /** R2 stores the object only when these HTTP conditions (If-Match, If-None-Match) hold, else put() returns null. */
  onlyIf?: Headers;
}

export interface GetOptions {
  range?: { offset: number; length: number };
}

export interface UploadedPart {
  partNumber: number;
  etag: string;
}

interface MultipartUpload {
  uploadPart(partNumber: number, value: ReadableStream): Promise<UploadedPart>;
  complete(parts: UploadedPart[]): Promise<unknown>;
}

export interface Bucket {
  get(key: string, options?: GetOptions): Promise<StoredObject | null>;
  head(key: string): Promise<{ size: number } | null>;
  /** null when `onlyIf` did not hold: nothing was stored. */
  put(key: string, value: ReadableStream, options?: PutOptions): Promise<{ httpEtag?: string } | null>;
  createMultipartUpload(key: string, options?: { httpMetadata?: { contentType?: string } }): Promise<MultipartUpload & { uploadId: string }>;
  resumeMultipartUpload(key: string, uploadId: string): MultipartUpload;
}

export interface Env {
  BUCKET: Bucket;
  STORE_TOKEN: string;
  RELEASE_TOKEN: string;
  SIGNING_KEY: string;
}

export const SIGNED_URL_TTL_S = 600;
const enc = new TextEncoder();

async function hmac(key: string, message: string): Promise<string> {
  const k = await crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(message)));
  return btoa(String.fromCharCode(...sig)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// Compares MACs of both inputs so timing never depends on the secret's bytes.
async function safeEqual(a: string, b: string, key: string): Promise<boolean> {
  return (await hmac(key, a)) === (await hmac(key, b));
}

async function authorized(req: Request, env: Env, ...tokens: string[]): Promise<boolean> {
  const presented = req.headers.get('authorization')?.replace(/^Bearer /, '') ?? '';
  for (const token of tokens) {
    if (token && token.length >= 32 && (await safeEqual(presented, token, env.SIGNING_KEY))) return true;
  }
  return false;
}

const isKey = (key: string) => /^[a-z0-9][a-z0-9/._-]*$/i.test(key) && !key.includes('..');
const status = (code: number, message: string) => new Response(message, { status: code });

export type ByteRange = { kind: 'range'; start: number; end: number } | { kind: 'unsatisfiable' } | { kind: 'ignore' };

/** One `bytes=a-b`, `bytes=a-` or `bytes=-n` range against an object of `size` bytes. Anything else is ignored (full body). */
export function parseRange(header: string | null, size: number): ByteRange {
  const m = /^bytes=(\d*)-(\d*)$/.exec((header ?? '').trim());
  if (!m || (m[1] === '' && m[2] === '')) return { kind: 'ignore' };
  let start: number;
  let end: number;
  if (m[1] === '') {
    const n = Number(m[2]);
    if (n === 0) return { kind: 'unsatisfiable' };
    start = Math.max(0, size - n);
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
    if (m[2] !== '' && Number(m[2]) < start) return { kind: 'ignore' };
  }
  if (start >= size) return { kind: 'unsatisfiable' };
  return { kind: 'range', start, end };
}

async function serve(env: Env, key: string, rangeHeader: string | null = null, cacheControl = 'private, no-store', withEtag = false): Promise<Response> {
  const type = (o: StoredObject) => o.httpMetadata?.contentType ?? 'application/octet-stream';
  if (rangeHeader) {
    const head = await env.BUCKET.head(key);
    if (!head) return status(404, 'not found');
    const range = parseRange(rangeHeader, head.size);
    if (range.kind === 'unsatisfiable') {
      return new Response(null, { status: 416, headers: { 'content-range': `bytes */${head.size}`, 'cache-control': cacheControl } });
    }
    if (range.kind === 'range') {
      const obj = await env.BUCKET.get(key, { range: { offset: range.start, length: range.end - range.start + 1 } });
      if (!obj) return status(404, 'not found');
      return new Response(obj.body, {
        status: 206,
        headers: {
          'content-type': type(obj),
          'content-length': String(range.end - range.start + 1),
          'content-range': `bytes ${range.start}-${range.end}/${head.size}`,
          'accept-ranges': 'bytes',
          'cache-control': cacheControl,
        },
      });
    }
  }
  const obj = await env.BUCKET.get(key);
  if (!obj) return status(404, 'not found');
  return new Response(obj.body, {
    headers: {
      'content-type': type(obj),
      'content-length': String(obj.size),
      'accept-ranges': 'bytes',
      'cache-control': cacheControl,
      // The version again in a header of our own: a proxy that compresses the reply may weaken the ETag (W/"…").
      ...(withEtag && obj.httpEtag ? { etag: obj.httpEtag, 'x-manifest-etag': obj.httpEtag } : {}),
    },
  });
}

// A quoted ETag as R2 gives it (`"<hex>"` or `"<hex>-<parts>"`); a weak or listed one is not a version.
const ETAG = /^"[0-9a-z-]{1,128}"$/i;

// Two releases of different apps both read, change and write the manifest. The write is conditional on the version the
// release read (If-Match: its ETag), or on there being none yet (If-None-Match: *), so the slower one gets 412 and
// re-reads instead of dropping the other's entry. A write with no condition is refused: it is how an entry got lost.
async function putManifest(req: Request, env: Env): Promise<Response> {
  const ifMatch = req.headers.get('if-match');
  const ifNoneMatch = req.headers.get('if-none-match');
  if ((ifMatch === null) === (ifNoneMatch === null)) return status(428, 'send If-Match with the ETag you read, or If-None-Match: * for the first manifest');
  if (ifMatch !== null && !ETAG.test(ifMatch)) return status(400, 'bad If-Match');
  if (ifNoneMatch !== null && ifNoneMatch !== '*') return status(400, 'bad If-None-Match');
  if (!req.body) return status(400, 'bad request');
  const stored = await env.BUCKET.put(MANIFEST_PATH, req.body, {
    httpMetadata: { contentType: 'application/json' },
    onlyIf: new Headers(ifMatch !== null ? { 'if-match': ifMatch } : { 'if-none-match': '*' }),
  });
  if (!stored) return status(412, 'the manifest changed since you read it');
  return new Response(null, { status: 204, headers: stored.httpEtag ? { etag: stored.httpEtag, 'x-manifest-etag': stored.httpEtag } : {} });
}

// Models are public and cached for a year, so the type is fixed (never the uploader's) and sniffing is off.
async function serveModel(env: Env, key: string): Promise<Response> {
  const obj = await env.BUCKET.get(key);
  if (!obj) return status(404, 'not found');
  return new Response(obj.body, {
    headers: {
      'content-type': 'application/octet-stream',
      'content-length': String(obj.size),
      'cache-control': 'public, max-age=31536000, immutable',
      'x-content-type-options': 'nosniff',
    },
  });
}

// Models are public by design: content-addressed, so the key is rebuilt from 64 hex chars and nothing else is reachable.
const MODEL_PATH = /^\/models\/([0-9a-f]{64})$/;

export async function handle(req: Request, env: Env, now = Date.now()): Promise<Response> {
  const url = new URL(req.url);
  const path = url.pathname;

  const model = req.method === 'GET' ? MODEL_PATH.exec(path) : null;
  if (model) return serveModel(env, `models/${model[1]}`);

  // Same floor as the tokens: a short key would make download links guessable.
  if (!(env.SIGNING_KEY?.length >= 32)) return status(500, 'not configured');

  if (req.method === 'GET' && path === `/${MANIFEST_PATH}`) {
    if (!(await authorized(req, env, env.STORE_TOKEN, env.RELEASE_TOKEN))) return status(401, 'unauthorized');
    return serve(env, MANIFEST_PATH, null, 'private, no-store', true);
  }

  if (req.method === 'POST' && path === '/sign') {
    if (!(await authorized(req, env, env.STORE_TOKEN, env.RELEASE_TOKEN))) return status(401, 'unauthorized');
    const body = (await req.json().catch(() => ({}))) as { path?: unknown };
    if (typeof body.path !== 'string' || !isKey(body.path) || !body.path.startsWith('apps/')) return status(400, 'bad path');
    const exp = Math.floor(now / 1000) + SIGNED_URL_TTL_S;
    const sig = await hmac(env.SIGNING_KEY, `${body.path}\n${exp}`);
    return Response.json({ url: `${url.origin}/f/${body.path}?exp=${exp}&sig=${sig}`, expiresAt: exp });
  }

  if (req.method === 'GET' && path.startsWith('/f/')) {
    const key = path.slice(3);
    const exp = Number(url.searchParams.get('exp'));
    const sig = url.searchParams.get('sig') ?? '';
    if (!isKey(key) || !(exp * 1000 > now)) return status(403, 'expired or invalid');
    if (!(await safeEqual(sig, await hmac(env.SIGNING_KEY, `${key}\n${exp}`), env.SIGNING_KEY))) return status(403, 'expired or invalid');
    return serve(env, key, req.headers.get('range'));
  }

  if (path.startsWith('/admin/')) {
    if (!(await authorized(req, env, env.RELEASE_TOKEN))) return status(401, 'unauthorized');
    const key = path.slice('/admin/'.length);
    if (!isKey(key)) return status(400, 'bad request');
    const uploadId = url.searchParams.get('uploadId');
    // An empty uploadId must not fall through to the whole-file PUT below and overwrite the key with one part.
    if (uploadId === '') return status(400, 'bad upload');
    // The manifest is written only whole and only on a condition, never in parts or blind.
    if (key === MANIFEST_PATH) return req.method === 'PUT' && !url.search ? putManifest(req, env) : status(400, 'bad request');

    // One request body is capped near 100 MB on Cloudflare, so a big APK goes up in parts:
    // POST ?uploads starts it, PUT ?uploadId&part=N sends a part, POST ?uploadId with {parts} finishes it.
    if (req.method === 'POST' && url.searchParams.has('uploads')) {
      const upload = await env.BUCKET.createMultipartUpload(key, {
        httpMetadata: { contentType: req.headers.get('content-type') ?? 'application/octet-stream' },
      });
      return Response.json({ uploadId: upload.uploadId });
    }
    if (req.method === 'PUT' && uploadId) {
      const part = Number(url.searchParams.get('part'));
      if (!Number.isInteger(part) || part < 1 || part > 10_000 || !req.body) return status(400, 'bad part');
      return Response.json(await env.BUCKET.resumeMultipartUpload(key, uploadId).uploadPart(part, req.body));
    }
    if (req.method === 'POST' && uploadId) {
      const body = (await req.json().catch(() => ({}))) as { parts?: unknown };
      const parts = body.parts;
      const valid =
        Array.isArray(parts) &&
        parts.length > 0 &&
        parts.every((p) => Number.isInteger(p?.partNumber) && p.partNumber >= 1 && typeof p?.etag === 'string');
      if (!valid) return status(400, 'bad parts');
      await env.BUCKET.resumeMultipartUpload(key, uploadId).complete(parts as UploadedPart[]);
      return new Response(null, { status: 204 });
    }
    if (req.method === 'PUT' && req.body) {
      await env.BUCKET.put(key, req.body, {
        httpMetadata: { contentType: req.headers.get('content-type') ?? 'application/octet-stream' },
      });
      return new Response(null, { status: 204 });
    }
    return status(400, 'bad request');
  }

  return status(404, 'not found');
}

export default { fetch: (req: Request, env: Env) => handle(req, env) };
