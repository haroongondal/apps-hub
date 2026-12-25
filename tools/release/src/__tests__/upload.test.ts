import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer as createTlsServer } from 'node:https';
import { createServer, type AddressInfo, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { httpsSend, makeUploader, PART_BYTES, TRIES, type Send } from '../upload.ts';

function fakeStore(uploadId = 'u1') {
  const calls: string[] = [];
  const parts = new Map<number, Uint8Array>();
  const done: Uint8Array[] = [];
  const send: Send = async (method, input, headers, body) => {
    const url = new URL(input);
    calls.push(`${method} ${url.pathname}${url.search}`);
    assert.equal(headers.authorization, 'Bearer tok');
    if (url.searchParams.has('uploads')) return { status: 200, text: JSON.stringify({ uploadId }) };
    if (url.searchParams.has('part')) {
      const n = Number(url.searchParams.get('part'));
      parts.set(n, body);
      return { status: 200, text: JSON.stringify({ partNumber: n, etag: `e${n}` }) };
    }
    if (url.searchParams.has('uploadId')) {
      const { parts: list } = JSON.parse(body.toString()) as { parts: { partNumber: number }[] };
      for (const p of list) done.push(parts.get(p.partNumber)!);
      return { status: 204, text: '' };
    }
    done.push(body);
    return { status: 204, text: '' };
  };
  return { calls, done, send };
}

test('a file within one part is a single PUT', async () => {
  const s = fakeStore();
  await makeUploader('https://s.example', 'tok', s.send, 8)('manifest.json', 'tiny', 'application/json');
  assert.deepEqual(s.calls, ['PUT /admin/manifest.json']);
});

test('a bigger file goes up in equal parts and arrives whole', async () => {
  const s = fakeStore();
  const data = Buffer.from('0123456789ABCDEFGHIJ'); // 20 bytes, 8-byte parts: 8 + 8 + 4
  await makeUploader('https://s.example', 'tok', s.send, 8)('apps/x/android/1.apk', data, 'application/octet-stream');
  assert.deepEqual(s.calls, [
    'POST /admin/apps/x/android/1.apk?uploads',
    'PUT /admin/apps/x/android/1.apk?uploadId=u1&part=1',
    'PUT /admin/apps/x/android/1.apk?uploadId=u1&part=2',
    'PUT /admin/apps/x/android/1.apk?uploadId=u1&part=3',
    'POST /admin/apps/x/android/1.apk?uploadId=u1',
  ]);
  assert.equal(Buffer.concat(s.done).toString(), data.toString());
  assert.deepEqual(s.done.map((p) => p.length), [8, 8, 4]);
});

test('a refused request says which one', async (t) => {
  t.mock.method(console, 'log', () => {});
  const send: Send = async () => ({ status: 413, text: 'nope' });
  await assert.rejects(makeUploader('https://s.example', 'tok', send, 8, 0)('k.apk', 'x', 'a/b'), /PUT k\.apk: 413 nope/);
});

test('an uploadId with +, / , = or & reaches the Worker exactly as R2 gave it', async () => {
  const odd = 'A+b/C=d&part=9 e';
  const s = fakeStore(odd);
  const seen: (string | null)[] = [];
  const send: Send = async (method, input, headers, body) => {
    seen.push(new URL(input).searchParams.get('uploadId'));
    return s.send(method, input, headers, body);
  };
  await makeUploader('https://s.example', 'tok', send, 8)('apps/x/android/1.apk', Buffer.from('0123456789'), 'application/octet-stream');
  assert.deepEqual(seen, [null, odd, odd, odd]);
  assert.equal(Buffer.concat(s.done).toString(), '0123456789');
});

const partOf = (url: string) => Number(new URL(url).searchParams.get('part'));

test('parts are the smallest R2 takes', () => {
  assert.equal(PART_BYTES, 5 * 1024 * 1024);
});

test('four parts go up at once, and parts that finish out of order are listed in order', async () => {
  const s = fakeStore();
  let flying = 0;
  let most = 0;
  let list: unknown;
  const send: Send = async (method, url, headers, body) => {
    const n = partOf(url);
    if (n) {
      most = Math.max(most, ++flying);
      await new Promise((r) => setTimeout(r, 40 - n * 5)); // the later the part, the sooner it is done
      flying--;
    } else if (body.length) list = JSON.parse(body.toString());
    return s.send(method, url, headers, body);
  };
  await makeUploader('https://s.example', 'tok', send, 2)('k.apk', Buffer.from('aabbccddeeffg'), 'a/b');
  assert.equal(most, 4);
  assert.notDeepEqual(s.calls.slice(1, 5).map((c) => c.at(-1)), ['1', '2', '3', '4'], 'the parts did finish out of order');
  assert.deepEqual(list, { parts: [1, 2, 3, 4, 5, 6, 7].map((n) => ({ partNumber: n, etag: `e${n}` })) });
  assert.equal(Buffer.concat(s.done).toString(), 'aabbccddeeffg');
});

test('a part that fails and then passes is the only one sent again', async (t) => {
  t.mock.method(console, 'log', () => {});
  const s = fakeStore();
  const tries: number[] = [];
  const send: Send = async (method, url, headers, body) => {
    const n = partOf(url);
    if (n) tries.push(n);
    if (n === 2 && tries.filter((x) => x === 2).length === 1) throw new Error('socket hang up');
    if (n === 2 && tries.filter((x) => x === 2).length === 2) return { status: 503, text: 'busy' };
    return s.send(method, url, headers, body);
  };
  await makeUploader('https://s.example', 'tok', send, 8, 0)('k.apk', Buffer.from('0123456789ABCDEFGHIJ'), 'a/b');
  assert.deepEqual(tries.sort(), [1, 2, 2, 2, 3]);
  assert.equal(Buffer.concat(s.done).toString(), '0123456789ABCDEFGHIJ');
});

test('a part that keeps failing ends the upload, stops the other parts and never finishes the file', async (t) => {
  t.mock.method(console, 'log', () => {});
  const s = fakeStore();
  let tries = 0;
  let stopped = 0;
  const send: Send = (method, url, headers, body, signal) => {
    const n = partOf(url);
    if (!n) return s.send(method, url, headers, body);
    if (n === 2) return Promise.reject(new Error(`socket hang up ${++tries}`));
    return new Promise((_, reject) => signal!.addEventListener('abort', () => (stopped++, reject(new Error('stopped')))));
  };
  await assert.rejects(
    makeUploader('https://s.example', 'tok', send, 2, 0)('k.apk', Buffer.from('aabbccddeeffg'), 'a/b'),
    new RegExp(`^Error: PUT k\\.apk part 2 of 7: socket hang up ${TRIES} \\(gave up after ${TRIES} tries\\)$`),
  );
  assert.equal(tries, TRIES);
  assert.equal(stopped, 3, 'the other three connections were closed');
  assert.deepEqual(s.calls, ['POST /admin/k.apk?uploads'], 'the file was not finished');
});

test('an answer for another part is refused', async () => {
  const s = fakeStore();
  const send: Send = async (method, url, headers, body) => (partOf(url) === 2 ? { status: 200, text: '{"partNumber":1,"etag":"e1"}' } : s.send(method, url, headers, body));
  await assert.rejects(makeUploader('https://s.example', 'tok', send, 8)('k.apk', Buffer.from('0123456789'), 'a/b'), /part 2 of 2: the Worker answered for part 1/);
});

test('a connection where nothing moves is dropped, and each try opens a new one', async (t) => {
  t.mock.method(console, 'log', () => {});
  const sockets: Socket[] = [];
  const silent = createServer((c) => void sockets.push(c.on('error', () => {}))); // takes the connection, never says a word
  await new Promise<void>((r) => silent.listen(0, r));
  t.after(() => silent.close());
  t.after(() => sockets.forEach((c) => c.destroy()));
  const send: Send = (method, url, headers, body, signal) => httpsSend(method, url, headers, body, signal, 50);
  const upload = makeUploader(`https://localhost:${(silent.address() as AddressInfo).port}`, 'tok', send, 8, 0);
  await assert.rejects(upload('k.apk', 'tiny', 'a/b'), /PUT k\.apk: no data moved for 0\.05 s/);
  assert.equal(sockets.length, TRIES);
});

// localhost is ::1 and 127.0.0.1 here; when every address fails, Node's error has an empty message and only a code.
test('a host that refuses on every address still gives a reason', async (t) => {
  t.mock.method(console, 'log', () => {});
  await assert.rejects(makeUploader('https://localhost:1', 'tok', httpsSend, 8, 0)('k.apk', 'tiny', 'a/b'), /PUT k\.apk: .*ECONNREFUSED/);
});

test('an upload that is slow but moving outlives the idle limit', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'upload-tls-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const [key, cert] = [join(dir, 'k.pem'), join(dir, 'c.pem')];
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '2', '-subj', '/CN=localhost'], { stdio: 'ignore' });
  let got = 0;
  const server = createTlsServer({ key: readFileSync(key), cert: readFileSync(cert) }, (req, res) => {
    // About 8 MB a second. The body must dwarf the few MB the kernel buffers, or Node sees it all leave at once.
    req.on('data', (c: Buffer) => {
      got += c.length;
      req.pause();
      setTimeout(() => req.resume(), Math.max(0, got / 8000 - (Date.now() - start)));
    });
    req.on('end', () => res.end('ok'));
  });
  await new Promise<void>((r) => server.listen(0, r));
  t.after(() => server.close());
  t.mock.method(process, 'emitWarning', () => {});
  process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0'; // only for this test's own self-signed server
  t.after(() => void delete process.env.NODE_TLS_REJECT_UNAUTHORIZED);
  const start = Date.now();
  const res = await httpsSend('PUT', `https://localhost:${(server.address() as AddressInfo).port}/`, {}, Buffer.alloc(40_000_000), undefined, 1500);
  assert.deepEqual(res, { status: 200, text: 'ok' });
  assert.equal(got, 40_000_000);
  // Node lets one silent round of the timer pass, so only an upload of several rounds shows that progress is seen.
  assert.ok(Date.now() - start > 4000, 'it took several times the limit');
});
