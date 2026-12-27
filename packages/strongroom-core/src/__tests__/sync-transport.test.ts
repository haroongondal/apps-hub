import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { fetchTransport, SyncAuthError, SyncHttpError, SyncOfflineError } from '../sync/transport.ts';

type Sent = { url: string; method: string; auth: string | null; body: unknown };

function fakeFetch(reply: (s: Sent) => { status: number; body?: unknown }) {
  const sent: Sent[] = [];
  const fn = async (...[input, init]: Parameters<typeof fetch>): Promise<Response> => {
    const headers = new Headers(init?.headers);
    const s = { url: String(input), method: init?.method ?? 'GET', auth: headers.get('authorization'), body: init?.body ? JSON.parse(String(init.body)) : undefined };
    sent.push(s);
    const r = reply(s);
    return new Response(r.body === undefined ? 'not json' : JSON.stringify(r.body), { status: r.status });
  };
  return { sent, fn };
}

const TOKEN = new Uint8Array(32).fill(1);
const BEARER = `Bearer ${btoa(String.fromCharCode(...TOKEN))}`;
const PAGE = { header: '{}', headerRev: 1, records: [], latestRev: 0, more: false };
const ACCOUNT = { header: '{}', loginHash: 'l', recoveryHash: 'r', readHash: 'd' };

test('fetchTransportSpeaksTheProtocol', async () => {
  const f = fakeFetch((s) => (s.url.endsWith('/v1/prelogin') ? { status: 404, body: { error: 'none' } } : s.method === 'POST' ? { status: 409, body: { conflicts: [{ id: 'a', rev: 4 }] } } : { status: 200, body: s.method === 'PUT' ? { headerRev: 2 } : PAGE }));
  const t = fetchTransport('https://vault.example/', f.fn);
  assert.equal(await t.prelogin(), null);
  assert.deepEqual(await t.pull(TOKEN, 7), PAGE);
  assert.deepEqual(await t.push(TOKEN, { upserts: [{ id: 'a', baseRev: 0, ciphertext: 'AA==' }] }), { conflicts: [{ id: 'a', rev: 4 }] });
  assert.deepEqual(await t.putAccount({ setupToken: 's'.repeat(32) }, ACCOUNT), { headerRev: 2 });
  assert.deepEqual(await t.putAccount(TOKEN, { ...ACCOUNT, ifRev: 1 }), { headerRev: 2 });
  assert.deepEqual(f.sent, [
    { url: 'https://vault.example/v1/prelogin', method: 'GET', auth: null, body: undefined },
    { url: 'https://vault.example/v1/records?since=7&limit=100', method: 'GET', auth: BEARER, body: undefined }, // the phone's page size too
    { url: 'https://vault.example/v1/records', method: 'POST', auth: BEARER, body: { upserts: [{ id: 'a', baseRev: 0, ciphertext: 'AA==' }] } },
    { url: 'https://vault.example/v1/account', method: 'PUT', auth: `Bearer ${'s'.repeat(32)}`, body: ACCOUNT },
    { url: 'https://vault.example/v1/account', method: 'PUT', auth: BEARER, body: { ...ACCOUNT, ifRev: 1 } },
  ]);
});

test('fetchTransportMapsFailures', async () => {
  const status = (n: number, body?: unknown) => fetchTransport('https://vault.example', fakeFetch(() => ({ status: n, body })).fn);
  await assert.rejects(status(401, { error: 'no' }).pull(TOKEN, 0), SyncAuthError);
  await assert.rejects(status(401).push(TOKEN, { upserts: [] }), SyncAuthError);
  await assert.rejects(status(500, { error: 'boom' }).pull(TOKEN, 0), (e: unknown) => e instanceof SyncHttpError && e.status === 500);
  await assert.rejects(status(413, { error: 'big' }).push(TOKEN, { upserts: [] }), (e: unknown) => e instanceof SyncHttpError && e.status === 413);
  await assert.rejects(status(200).pull(TOKEN, 0), (e: unknown) => e instanceof SyncHttpError && e.status === 200);
  const down = fetchTransport('https://vault.example', async () => {
    throw new TypeError('fetch failed');
  });
  await assert.rejects(down.prelogin(), SyncOfflineError);
});

test('malformedServerBodiesAreRefused', async () => {
  const with_ = (status: number, body: unknown) => fetchTransport('https://vault.example', fakeFetch(() => ({ status, body })).fn);
  const refused = (status: number) => (e: unknown) => e instanceof SyncHttpError && !(e instanceof SyncAuthError) && e.status === status;
  for (const body of [null, [], {}, { ...PAGE, records: 'none' }, { ...PAGE, records: [null] }, { ...PAGE, more: 1 }, { ...PAGE, header: 3 }]) {
    await assert.rejects(with_(200, body).pull(TOKEN, 0), refused(200), JSON.stringify(body));
  }
  for (const body of [{ latestRev: 1 }, { revs: [null], latestRev: 1 }, { revs: [], latestRev: '1' }]) {
    await assert.rejects(with_(200, body).push(TOKEN, { upserts: [] }), refused(200), JSON.stringify(body));
  }
  for (const body of [{ error: 'stale' }, { conflicts: 'x' }]) {
    await assert.rejects(with_(409, body).push(TOKEN, { upserts: [] }), refused(409), JSON.stringify(body));
  }
  await assert.rejects(with_(200, { kdf: null, salt: 's', accountKey: true }).prelogin(), refused(200));
  await assert.rejects(with_(200, { version: 1, kdf: {}, salt: 's' }).prelogin(), refused(200));
  const pre = { version: 1, kdf: { memoryKiB: 65536, iterations: 3, parallelism: 1 }, salt: 'AAECAwQFBgcICQoLDA0ODw==', accountKey: true };
  assert.deepEqual(await with_(200, pre).prelogin(), pre);
  // The KDF numbers go into Argon2, so each must be a whole number, as the phone checks them.
  for (const kdf of [{ ...pre.kdf, iterations: 2.5 }, { ...pre.kdf, memoryKiB: '65536' }, { memoryKiB: 65536, iterations: 3 }, { ...pre.kdf, parallelism: null }]) {
    await assert.rejects(with_(200, { ...pre, kdf }).prelogin(), refused(200), JSON.stringify(kdf));
  }
  for (const salt of ['not*base64*salt*here*!==', 'AAECAwQFBgc=', 'AAECAwQFBgcICQoLDA0ODw', 'AAECAwQFBgcICQoLDA0ODxAR', [pre.salt]]) {
    await assert.rejects(with_(200, { ...pre, salt }).prelogin(), refused(200), JSON.stringify(salt));
  }
  await assert.rejects(with_(200, { headerRev: '2' }).putAccount({ setupToken: 's' }, ACCOUNT), refused(200));
});

test('lostRequestPostsTheClaimHashWithNoAuthorizationHeader', async () => {
  const f = fakeFetch(() => ({ status: 200, body: { ok: true } }));
  const t = fetchTransport('https://vault.example', f.fn);
  await t.lostRequest('a'.repeat(43) + '=');
  assert.deepEqual(f.sent, [{ url: 'https://vault.example/v1/lost/request', method: 'POST', auth: null, body: { claimHash: 'a'.repeat(43) + '=' } }]);
});

test('lostReleaseReadsWaitingAndReady', async () => {
  const waiting = fetchTransport('https://vault.example', fakeFetch(() => ({ status: 200, body: { state: 'waiting', releaseAt: 123 } })).fn);
  assert.deepEqual(await waiting.lostRelease('claim'), { state: 'waiting', releaseAt: 123 });
  const stillWaiting = fetchTransport('https://vault.example', fakeFetch(() => ({ status: 200, body: { state: 'waiting', releaseAt: null } })).fn);
  assert.deepEqual(await stillWaiting.lostRelease('claim'), { state: 'waiting', releaseAt: null });
  const f = fakeFetch((s) => ({ status: 200, body: { state: 'ready', blob: 'AA==' } }));
  const ready = fetchTransport('https://vault.example', f.fn);
  assert.deepEqual(await ready.lostRelease('the-claim'), { state: 'ready', blob: 'AA==' });
  assert.deepEqual(f.sent, [{ url: 'https://vault.example/v1/lost/release', method: 'POST', auth: null, body: { claim: 'the-claim' } }]);
});

test('lostReleaseRejectsAMalformedBodyAsAReadableError', async () => {
  const refused = (e: unknown) => e instanceof SyncHttpError && !(e instanceof SyncAuthError) && e.status === 200;
  for (const body of [{}, { state: 'waiting' }, { state: 'waiting', releaseAt: '1' }, { state: 'ready' }, { state: 'ready', blob: 3 }, { state: 'other' }]) {
    const t = fetchTransport('https://vault.example', fakeFetch(() => ({ status: 200, body })).fn);
    await assert.rejects(t.lostRelease('claim'), refused, JSON.stringify(body));
  }
});

test('lostStatusAndLostCancelSendTheBearerToken', async () => {
  const f = fakeFetch((s) => (s.url.endsWith('/v1/lost/status') ? { status: 200, body: { escrow: true, pending: { releaseAt: null } } } : { status: 200, body: { ok: true } }));
  const t = fetchTransport('https://vault.example', f.fn);
  assert.deepEqual(await t.lostStatus(TOKEN), { escrow: true, pending: { releaseAt: null } });
  await t.lostCancel(TOKEN);
  assert.deepEqual(f.sent, [
    { url: 'https://vault.example/v1/lost/status', method: 'GET', auth: BEARER, body: undefined },
    { url: 'https://vault.example/v1/lost/cancel', method: 'POST', auth: BEARER, body: undefined },
  ]);
});

test('deleteEscrowSendsDeleteWithTheBearerToken', async () => {
  const f = fakeFetch(() => ({ status: 200, body: { ok: true } }));
  const t = fetchTransport('https://vault.example', f.fn);
  await t.deleteEscrow(TOKEN);
  assert.deepEqual(f.sent, [{ url: 'https://vault.example/v1/escrow', method: 'DELETE', auth: BEARER, body: undefined }]);
});

test('fetchTransportGivesUpAfter30Seconds', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const hang = (...[, init]: Parameters<typeof fetch>) =>
      new Promise<Response>((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal?.reason)));
    const pending = fetchTransport('https://vault.example', hang).pull(TOKEN, 0);
    mock.timers.tick(29_999);
    let settled = false;
    pending.catch(() => {}).finally(() => (settled = true));
    await Promise.resolve();
    assert.equal(settled, false);
    mock.timers.tick(1);
    await new Promise<void>((r) => setImmediate(r));
    mock.timers.tick(5_000); // the prelogin probe hangs too, so this is offline
    await assert.rejects(pending, SyncOfflineError);
  } finally {
    mock.timers.reset();
  }
});

test('signinRequestReleaseAndCancelUseTheirRoutes', async () => {
  const f = fakeFetch((s) => (s.url.endsWith('/release') ? { status: 200, body: { state: 'ready', blob: 'AA==' } } : { status: 200, body: { ok: true } }));
  const t = fetchTransport('https://vault.example', f.fn);
  await t.signinRequest('a'.repeat(43) + '=', 'Chrome on Mac');
  assert.deepEqual(await t.signinRelease('the-claim'), { state: 'ready', blob: 'AA==' });
  await t.signinCancel(TOKEN);
  assert.deepEqual(f.sent, [
    { url: 'https://vault.example/v1/signin/request', method: 'POST', auth: null, body: { claimHash: 'a'.repeat(43) + '=', deviceName: 'Chrome on Mac' } },
    { url: 'https://vault.example/v1/signin/release', method: 'POST', auth: null, body: { claim: 'the-claim' } },
    { url: 'https://vault.example/v1/signin/cancel', method: 'POST', auth: BEARER, body: undefined },
  ]);
  for (const body of [{}, { state: 'waiting' }, { state: 'ready', blob: 3 }]) {
    await assert.rejects(fetchTransport('https://vault.example', fakeFetch(() => ({ status: 200, body })).fn).signinRelease('c'), SyncHttpError);
  }
});

// Waits until the request is aborted (the transport's own timeout), like a Worker holding a refused token in its queue.
const held = (init?: RequestInit) => new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))));
const flush = () => new Promise<void>((r) => setImmediate(r));

test('aTokenGetHeldPastTheTimeoutWhilePreloginAnswersIsARefusalNotOffline', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const fn = (async (input: string | URL | Request, init?: RequestInit) =>
    String(input).endsWith('/v1/prelogin') ? new Response('{}', { status: 200 }) : held(init)) as typeof fetch;
  const pull = fetchTransport('https://vault.example', fn).pull(TOKEN, 0);
  await flush();
  t.mock.timers.tick(30_000);
  await assert.rejects(pull, SyncAuthError);
});

test('aTimeoutIsOfflineWhenPreloginDoesNotAnswerEither', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const fn = (async (_: string | URL | Request, init?: RequestInit) => held(init)) as typeof fetch;
  const pull = fetchTransport('https://vault.example', fn).pull(TOKEN, 0);
  await flush();
  t.mock.timers.tick(30_000);
  await flush();
  t.mock.timers.tick(5_000);
  await assert.rejects(pull, SyncOfflineError);
});

test('aTimeoutIsOfflineWhenPreloginAnswersWithAServerError', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const fn = (async (input: string | URL | Request, init?: RequestInit) =>
    String(input).endsWith('/v1/prelogin') ? new Response('{}', { status: 500 }) : held(init)) as typeof fetch;
  const pull = fetchTransport('https://vault.example', fn).pull(TOKEN, 0);
  await flush();
  t.mock.timers.tick(30_000);
  await assert.rejects(pull, SyncOfflineError);
});

test('aTimedOutPushOrANetworkErrorIsStillOffline', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const fn = (async (input: string | URL | Request, init?: RequestInit) =>
    String(input).endsWith('/v1/prelogin') ? new Response('{}', { status: 200 }) : held(init)) as typeof fetch;
  const push = fetchTransport('https://vault.example', fn).push(TOKEN, { upserts: [] });
  await flush();
  t.mock.timers.tick(30_000);
  await assert.rejects(push, SyncOfflineError);
  const down = fetchTransport('https://vault.example', (async () => { throw new TypeError('offline'); }) as typeof fetch);
  await assert.rejects(down.pull(TOKEN, 0), SyncOfflineError);
});

test('aRequestThatDiesOnADeadConnectionIsTriedOnceMoreThenGivesUp', async () => {
  let calls = 0;
  const ok = fakeFetch(() => ({ status: 200, body: { ok: true } }));
  const flaky = (async (...a: Parameters<typeof fetch>) => { if (++calls === 1) throw new TypeError('QUIC_NETWORK_IDLE_TIMEOUT'); return ok.fn(...a); }) as typeof fetch;
  await fetchTransport('https://vault.example', flaky).signinRequest('h'.repeat(43) + '=', 'Chrome');
  assert.equal(calls, 2);
  assert.equal(ok.sent.length, 1);
  calls = 0;
  const dead = (async () => { calls++; throw new TypeError('offline'); }) as typeof fetch;
  await assert.rejects(fetchTransport('https://vault.example', dead).signinRequest('h'.repeat(43) + '=', 'Chrome'), SyncOfflineError);
  assert.equal(calls, 2);
  calls = 0;
  await assert.rejects(fetchTransport('https://vault.example', dead).push(TOKEN, { upserts: [] }), SyncOfflineError);
  assert.equal(calls, 1, 'a write that carries a token is never resent');
  calls = 0;
  await assert.rejects(fetchTransport('https://vault.example', dead).lostRequest('h'.repeat(43) + '='), SyncOfflineError);
  assert.equal(calls, 1, "a lost-access request uses up its network's hourly turn, so it is never resent");
});
