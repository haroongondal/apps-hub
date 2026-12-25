import { request as httpsRequest } from 'node:https';
import { Readable } from 'node:stream';
import { text as readText } from 'node:stream/consumers';
import { setTimeout as sleep } from 'node:timers/promises';

// A file bigger than one part goes up through the Worker's multipart routes under /admin/. 5 MiB is the smallest part R2
// takes (all equal except the last), so a lost connection costs little, and several at once get past the crawl one
// long connection falls into after packet loss.
export const PART_BYTES = 5 * 1024 * 1024;
const PARALLEL = 4;
/** Tries for each request, every one on a new connection. */
export const TRIES = 4;
// Not shorter: the kernel holds the last few hundred KB of a part after Node has handed them over, and nothing shows
// here while they leave. At 2 minutes a connection has to keep up about 4 KB/s.
const IDLE_MS = 120_000;

type Part = { partNumber: number; etag: string };
export type Send = (method: string, url: string, headers: Record<string, string>, body: Buffer, signal?: AbortSignal) => Promise<{ status: number; text: string }>;

function* slices(bytes: Buffer, size: number): Generator<Buffer> {
  for (let at = 0; at < bytes.length; at += size) yield bytes.subarray(at, at + size);
}

/** Fails when nothing moves for `idleMs` (up to twice that in mid-body, as Node's timer lets one round pass). No limit on the total. */
export const httpsSend = (method: string, url: string, headers: Record<string, string>, body: Buffer, signal?: AbortSignal, idleMs = IDLE_MS) =>
  new Promise<{ status: number; text: string }>((resolve, reject) => {
    const options = { method, headers: { ...headers, 'content-length': body.length }, agent: false, timeout: idleMs, signal };
    const req = httpsRequest(url, options, (res) => {
      readText(res).then((text) => resolve({ status: res.statusCode ?? 0, text }), reject);
    });
    req.on('timeout', () => req.destroy(new Error(`no data moved for ${idleMs / 1000} s`)));
    req.on('error', reject);
    // In small pieces: Node's idle timer sees one big TLS write as no progress until megabytes of it have left.
    Readable.from(slices(body, 16 * 1024)).pipe(req);
  });

export function makeUploader(api: string, token: string, send: Send = httpsSend, partBytes = PART_BYTES, pauseMs = 5_000) {
  async function call(what: string, method: string, path: string, headers: Record<string, string>, body: Buffer, signal?: AbortSignal): Promise<string> {
    for (let attempt = 1; ; attempt++) {
      try {
        const { status, text } = await send(method, `${api}/admin/${path}`, { authorization: `Bearer ${token}`, ...headers }, body, signal);
        if (status < 200 || status > 299) throw new Error(`${status} ${text}`);
        return text;
      } catch (e) {
        if (signal?.aborted) throw e;
        const { message, code } = e as NodeJS.ErrnoException;
        const why = `${method} ${what}: ${message || code}`; // no message when every address of the host failed
        if (attempt === TRIES) throw new Error(`${why} (gave up after ${TRIES} tries)`);
        console.log(`  ${why}, trying again`);
        await sleep(pauseMs * 2 ** (attempt - 1), undefined, { signal });
      }
    }
  }

  return async function upload(key: string, body: Buffer | string, contentType: string): Promise<void> {
    const bytes = typeof body === 'string' ? Buffer.from(body) : body;
    if (bytes.length <= partBytes) {
      await call(key, 'PUT', key, { 'content-type': contentType }, bytes);
      return;
    }
    const { uploadId: rawId } = JSON.parse(await call(key, 'POST', `${key}?uploads`, { 'content-type': contentType }, Buffer.alloc(0))) as { uploadId: string };
    // R2's id may hold +, / or =, which a bare query string would turn into something else.
    const uploadId = encodeURIComponent(rawId);
    const chunks = [...slices(bytes, partBytes)];
    const parts: Part[] = [];
    const stop = new AbortController();
    let last = 0;
    const lane = async () => {
      while (last < chunks.length && !stop.signal.aborted) {
        const n = ++last;
        const what = `${key} part ${n} of ${chunks.length}`;
        const part = JSON.parse(await call(what, 'PUT', `${key}?uploadId=${uploadId}&part=${n}`, {}, chunks[n - 1]!, stop.signal)) as Part;
        if (part.partNumber !== n) throw new Error(`PUT ${what}: the Worker answered for part ${part.partNumber}`);
        parts[n - 1] = part;
      }
    };
    try {
      await Promise.all(Array.from({ length: PARALLEL }, lane));
    } catch (e) {
      stop.abort(); // or the other parts would go on taking the line from the next try
      throw e;
    }
    await call(key, 'POST', `${key}?uploadId=${uploadId}`, { 'content-type': 'application/json' }, Buffer.from(JSON.stringify({ parts })));
  };
}
