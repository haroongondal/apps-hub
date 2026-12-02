/**
 * VpnGateService test suite (node --test).
 * The Dart suite deliberately avoided the network; the TS port keeps that
 * rule but covers the fetcher seam: source ordering, fallback on failed or
 * empty sources, the VpnGateFetchException contract, and — against a local
 * loopback HTTP server — the default platform fetcher end to end.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

import {
  defaultVpnGateFetcher,
  VpnGateFetchException,
  VpnGateService,
} from '../vpngate-service.ts';
import { linesFromBytes, MAX_BODY_BYTES, MAX_LINE_BYTES, VpnGateBodyTooLargeError } from '../lines.ts';
import { VPN_GATE_SOURCES } from '../vpngate.ts';
import { csvRow, HEADER_LINE, ovpnConfig } from './fixtures.ts';

function fixtureBody(rows: readonly string[]): string {
  return ['*vpn_servers', HEADER_LINE, ...rows, '', '*'].join('\n') + '\n';
}

/** Builds an AbortSignal-aware fetcher from a canned per-URL reaction. */
function fetcherFrom(
  reactions: Record<string, AsyncIterable<Uint8Array> | Error>,
) {
  return async (url: string, request: { signal: AbortSignal }) => {
    void request;
    const reaction = reactions[url] ?? new Error(`unexpected source ${url}`);
    if (reaction instanceof Error) throw reaction;
    return reaction;
  };
}

function bodyFromText(text: string): AsyncIterable<Uint8Array> {
  return (async function* () {
    // Two chunks prove the line splitter stitches chunk boundaries together.
    const bytes = Buffer.from(text, 'utf8');
    const mid = Math.floor(bytes.length / 2);
    yield bytes.subarray(0, mid);
    yield bytes.subarray(mid);
  })();
}

const sourceA = 'https://www.vpngate.net/api/iphone/';
const sourceB = 'https://mirror.example/api/iphone/';

/** Delay raced against the abort signal: resolves, or rejects 'Aborted'. */
function abortableDelay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error('Aborted'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Streams `text` in two chunks `gapMs` apart, honouring the abort signal;
 * `stallAfterYields` hangs (until aborted) after that many chunks — the
 * streamless-platform shape where a download is long and can stall.
 */
function streamBody(
  text: string,
  gapMs: number,
  stallAfterYields?: number,
): (url: string, request: { signal: AbortSignal }) => Promise<AsyncIterable<Uint8Array>> {
  return async (_url, request) => {
    const bytes = Buffer.from(text, 'utf8');
    const mid = Math.floor(bytes.length / 2);
    let yielded = 0;
    return (async function* () {
      for (const part of [bytes.subarray(0, mid), bytes.subarray(mid)]) {
        if (yielded > 0) await abortableDelay(gapMs, request.signal);
        yield part;
        yielded += 1;
        if (stallAfterYields !== undefined && yielded >= stallAfterYields) {
          await abortableDelay(10_000, request.signal);
        }
      }
    })();
  };
}

const TWO_NODE_BODY = fixtureBody([
  csvRow({ ip: '219.100.37.110', ovpnConfig: ovpnConfig({ port: 1195 }) }),
  csvRow({
    host: 'public-vpn-9',
    ip: '219.100.37.9',
    ovpnConfig: ovpnConfig({ port: 443, proto: 'tcp' }),
  }),
]);

test('first source wins when it yields rows', async () => {
  const service = new VpnGateService({
    fetcher: fetcherFrom({ [sourceA]: bodyFromText(TWO_NODE_BODY) }),
    sources: [sourceA, sourceB],
  });
  const nodes = await service.fetchNodes();
  assert.equal(nodes.length, 2);
  assert.equal(nodes[0]!.ip, '219.100.37.110');
  assert.equal(nodes[1]!.port, 443);
});

test('falls back to the next source on failure or empty bodies', async () => {
  const service = new VpnGateService({
    fetcher: fetcherFrom({
      [sourceA]: bodyFromText(''), // empty body ⇒ failed source
      [sourceB]: bodyFromText(TWO_NODE_BODY),
    }),
    sources: [sourceA, sourceB],
  });
  const nodes = await service.fetchNodes();
  assert.equal(nodes.length, 2);
});

test('the default sources are HTTPS only, so a blocked 443 never falls back to cleartext', async () => {
  const asked: string[] = [];
  const service = new VpnGateService({
    fetcher: async (url) => {
      asked.push(url);
      throw new Error('port 443 blocked');
    },
  });
  await assert.rejects(service.fetchNodes(), VpnGateFetchException);
  assert.deepEqual(asked, [...VPN_GATE_SOURCES]);
  assert.ok(asked.length > 0);
  for (const url of asked) assert.equal(new URL(url).protocol, 'https:', url);
});

test('a body with zero usable rows is a failed source', async () => {
  const service = new VpnGateService({
    fetcher: fetcherFrom({
      [sourceA]: bodyFromText('*vpn_servers\n*\n'),
      [sourceB]: bodyFromText(TWO_NODE_BODY),
    }),
    sources: [sourceA, sourceB],
  });
  const nodes = await service.fetchNodes();
  assert.equal(nodes.length, 2);
});

test('all sources failing raises VpnGateFetchException with the cause', async () => {
  const service = new VpnGateService({
    fetcher: fetcherFrom({
      [sourceA]: new Error('dns dead'),
      [sourceB]: new Error('refused'),
    }),
    sources: [sourceA, sourceB],
  });
  await assert.rejects(
    service.fetchNodes(),
    (error: unknown) => {
      assert.ok(error instanceof VpnGateFetchException);
      assert.deepEqual(error.sourcesTried, [sourceA, sourceB]);
      assert.equal((error.cause as Error).message, 'refused');
      assert.match(error.message, /all 2 sources failed/);
      return true;
    },
  );
});

test('headers that never establish inside the connect deadline abort', async () => {
  const service = new VpnGateService({
    fetcher: async (_url, request) => {
      await abortableDelay(50, request.signal);
      return bodyFromText(TWO_NODE_BODY);
    },
    sources: [sourceA],
    connectTimeoutMs: 10,
  });
  await assert.rejects(service.fetchNodes(), VpnGateFetchException);
});

test('a slow-but-flowing body is not aborted while chunks keep arriving', async () => {
  const service = new VpnGateService({
    fetcher: streamBody(TWO_NODE_BODY, 5),
    sources: [sourceA],
    connectTimeoutMs: 1_000,
    receiveTimeoutMs: 20,
  });
  const nodes = await service.fetchNodes();
  assert.equal(nodes.length, 2);
});

test('a stalled body is aborted by the receive deadline', async () => {
  const service = new VpnGateService({
    fetcher: streamBody(TWO_NODE_BODY, 5, 1),
    sources: [sourceA],
    connectTimeoutMs: 1_000,
    receiveTimeoutMs: 20,
  });
  await assert.rejects(
    service.fetchNodes(),
    (error: unknown) => {
      assert.ok(error instanceof VpnGateFetchException);
      assert.equal((error.cause as Error).message, 'Aborted');
      return true;
    },
  );
});

test('default fetcher parses a real loopback HTTP body end to end', async () => {
  const server = http.createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/plain' });
    // Stream in two long-flap chunks so the reader + line splitter pipeline
    // is exercised, not just the buffered fallback.
    res.write(TWO_NODE_BODY.slice(0, 117));
    setTimeout(() => {
      res.end(TWO_NODE_BODY.slice(117));
    }, 30);
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const url = `http://127.0.0.1:${address.port}/api/iphone/`;

  const service = new VpnGateService({
    fetcher: defaultVpnGateFetcher(),
    sources: [url],
  });
  const nodes = await service.fetchNodes();
  assert.equal(nodes.length, 2);
  assert.match(nodes[0]!.ovpnConfigRaw, /data-ciphers/);

  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
});

async function collect(lines: AsyncIterable<string>): Promise<string[]> {
  const out: string[] = [];
  for await (const line of lines) out.push(line);
  return out;
}

function chunksOf(...parts: string[]): AsyncIterable<Uint8Array> {
  return (async function* () {
    for (const part of parts) yield new Uint8Array(Buffer.from(part, 'utf8'));
  })();
}

test('lines: a line at the cap passes, one byte over is refused, finished or not', async () => {
  const limits = { maxLineBytes: 8 };
  assert.deepEqual(await collect(linesFromBytes(chunksOf('1234', '5678\nab'), limits)), ['12345678', 'ab']);
  await assert.rejects(collect(linesFromBytes(chunksOf('12345', '6789\n'), limits)), VpnGateBodyTooLargeError);
  await assert.rejects(collect(linesFromBytes(chunksOf('12345', '6789'), limits)), VpnGateBodyTooLargeError);
  // The caps are bytes: four 2-byte Urdu letters fill an 8-byte line.
  assert.deepEqual(await collect(linesFromBytes(chunksOf('اردو\n'), limits)), ['اردو']);
  await assert.rejects(collect(linesFromBytes(chunksOf('اردوو\n'), limits)), VpnGateBodyTooLargeError);
});

test('lines: the body cap counts every byte, line breaks included', async () => {
  const limits = { maxBodyBytes: 6 };
  assert.deepEqual(await collect(linesFromBytes(chunksOf('ab\n', 'cd\n'), limits)), ['ab', 'cd']);
  await assert.rejects(collect(linesFromBytes(chunksOf('ab\n', 'cd\ne'), limits)), VpnGateBodyTooLargeError);
});

test('a source that never ends a line is refused near the line cap, aborted, and the next source is used', async () => {
  let pulled = 0;
  let aborted = false;
  const endless = (signal: AbortSignal) => (async function* () {
    signal.addEventListener('abort', () => { aborted = true; });
    const junk = new Uint8Array(4096).fill(0x41);
    while (true) {
      pulled++;
      yield junk;
    }
  })();
  const service = new VpnGateService({
    fetcher: async (url, request) => (url === sourceA ? endless(request.signal) : bodyFromText(TWO_NODE_BODY)),
    sources: [sourceA, sourceB],
  });
  const nodes = await service.fetchNodes();
  assert.equal(nodes.length, 2);
  assert.equal(pulled, MAX_LINE_BYTES / 4096 + 1);
  assert.ok(aborted, 'the refused download was not aborted');
});

test('a body over 16 MB fails every source, so the caller keeps its cached list', async () => {
  let pulled = 0;
  const huge = () => (async function* () {
    yield new Uint8Array(Buffer.from(fixtureBody([]).replace(/\n\*\n$/, '\n'), 'utf8'));
    const line = new Uint8Array(Buffer.from('x'.repeat(1023) + '\n', 'utf8'));
    const chunk = new Uint8Array(64 * 1024);
    for (let i = 0; i < chunk.length; i += line.length) chunk.set(line, i);
    while (true) {
      pulled++;
      yield chunk;
    }
  })();
  const service = new VpnGateService({ fetcher: async () => huge(), sources: [sourceA, sourceB] });
  await assert.rejects(service.fetchNodes(), (error: unknown) => {
    assert.ok(error instanceof VpnGateFetchException);
    assert.ok(error.cause instanceof VpnGateBodyTooLargeError);
    assert.match(error.message, /over 16777216 bytes/);
    return true;
  });
  assert.equal(pulled, 2 * (MAX_BODY_BYTES / (64 * 1024)));
});
