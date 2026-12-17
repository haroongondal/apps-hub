import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes } from 'strongroom-core/src/crypto.ts';
import { toBase64, tokenHash } from 'strongroom-core/src/format.ts';
import { handle, type Env, type Mailer } from '../index.ts';
import { d1FromNodeSqlite } from './d1-fake.ts';

const NOW = 1_800_000_000_000;
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const SETUP = 'setup-token-for-tests-0123456789abcdef';
const KDF = { memoryKiB: 65536, iterations: 3, parallelism: 1 };
const SALT = 'AAECAwQFBgcICQoLDA0ODw==';
const HEADER = JSON.stringify({ version: 1, kdf: KDF, salt: SALT, passwordWrap: 'cA==', recoveryWrap: 'cg==', accountKey: true });
const tok = (n: number) => new Uint8Array(32).fill(n);
const LOGIN = tok(1);
const RECOVERY = tok(2);
const READ = tok(3);
const migration1 = readFileSync(new URL('../../migrations/0001_init.sql', import.meta.url), 'utf8');
const migration2 = readFileSync(new URL('../../migrations/0002_escrow.sql', import.meta.url), 'utf8');
const migration3 = readFileSync(new URL('../../migrations/0003_signin.sql', import.meta.url), 'utf8');
const migration4 = readFileSync(new URL('../../migrations/0004_lost_requests.sql', import.meta.url), 'utf8');

type Body = Record<string, any>;
const account = (over: object = {}) => ({ header: HEADER, loginHash: tokenHash(LOGIN), recoveryHash: tokenHash(RECOVERY), readHash: tokenHash(READ), ...over });
const tokenParam = (mailText: string) => decodeURIComponent(/t=([^&\s]+)/.exec(mailText)![1]);

function world() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(migration1);
  sqlite.exec(migration2);
  sqlite.exec(migration3);
  sqlite.exec(migration4);
  const mails: { to: string; subject: string; text: string }[] = [];
  let failMail = false;
  let clock = NOW;
  const mail: Mailer = {
    async send(to, subject, text) {
      if (failMail) throw new Error('mail down');
      mails.push({ to, subject, text });
    },
  };
  const env: Env = { DB: d1FromNodeSqlite(sqlite), SETUP_TOKEN: SETUP, PUBLIC_URL: 'https://vault.example' };
  const deps = { now: () => clock, sleep: async () => {}, mail };
  // Each request comes from its own network unless a test names one, so only the tests about the per-network limit meet it.
  let ip = 0;
  const send = (method: string, path: string, auth?: Uint8Array | string, body?: unknown, from: string | null = `198.51.100.${++ip}`) => {
    const headers: Record<string, string> = from === null ? {} : { 'cf-connecting-ip': from };
    if (auth !== undefined) headers.authorization = `Bearer ${typeof auth === 'string' ? auth : toBase64(auth)}`;
    return handle(new Request(`https://vault.example${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env, deps);
  };
  const call = async (method: string, path: string, auth?: Uint8Array | string, body?: unknown, from?: string | null) => {
    const res = await send(method, path, auth, body, from);
    const ct = res.headers.get('content-type') ?? '';
    return { status: res.status, body: (ct.includes('json') ? await res.json() : await res.text()) as Body };
  };
  // The real mailed link is a GET; the browser-rendered form it serves posts the token as a field, same as a real submit would.
  const postForm = async (path: string, t: string) => {
    const res = await handle(new Request(`https://vault.example${path}`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `t=${encodeURIComponent(t)}` }), env, deps);
    const ct = res.headers.get('content-type') ?? '';
    return { status: res.status, body: (ct.includes('json') ? await res.json() : await res.text()) as Body };
  };
  const confirmLink = (t: string) => postForm('/v1/lost/confirm', t);
  const cancelLink = (t: string) => postForm('/v1/lost/cancel-link', t);
  const plain = <T>(row: unknown): T | undefined => (row ? ({ ...(row as object) } as T) : undefined);
  const escrowRow = () => plain<{ email: string; blob: string }>(sqlite.prepare('SELECT email, blob FROM escrow').all()[0]);
  const lostRow = () =>
    plain<{ claimHash: string; confirmHash: string; requestedAt: number; releaseAt: number | null; cancelled: number }>(
      sqlite.prepare('SELECT claim_hash AS claimHash, confirm_hash AS confirmHash, requested_at AS requestedAt, release_at AS releaseAt, cancelled FROM lost_request ORDER BY id').all()[0],
    );
  const lostRows = () =>
    sqlite
      .prepare('SELECT claim_hash AS claimHash, confirm_hash AS confirmHash, requested_at AS requestedAt, release_at AS releaseAt, cancelled FROM lost_request ORDER BY id')
      .all()
      .map((r) => ({ ...(r as object) }) as { claimHash: string; releaseAt: number | null; cancelled: number });
  return { sqlite, mails, send, call, lostRows, confirmLink, cancelLink, escrowRow, lostRow, setClock: (ms: number) => void (clock = ms), failMail: (v: boolean) => void (failMail = v) };
}

async function setUp(w: ReturnType<typeof world>) {
  const r = await w.call('PUT', '/v1/account', SETUP, account());
  assert.deepEqual(r, { status: 200, body: { headerRev: 1 } });
}

// Rotates recoveryHash to a fresh token while enrolling escrow, as a real enrollment call must.
async function enroll(w: ReturnType<typeof world>, email = 'owner@example.com', blobText = 'sealed-blob') {
  const newRecovery = tok(20);
  const r = await w.call('PUT', '/v1/account', LOGIN, { ...account({ recoveryHash: tokenHash(newRecovery) }), ifRev: 1, escrow: { email, blob: btoa(blobText), code: 'CODE-WORD' } });
  assert.equal(r.status, 200);
  w.mails.length = 0;
  return newRecovery;
}

test('enrolling stores the blob and mails the code once, and the code is not in the database', async () => {
  const w = world();
  await setUp(w);
  const r = await w.call('PUT', '/v1/account', LOGIN, {
    ...account({ recoveryHash: tokenHash(tok(9)) }),
    ifRev: 1,
    escrow: { email: 'owner@example.com', blob: btoa('sealed'), code: 'ABCD-EFGH' },
  });
  assert.equal(r.status, 200);
  assert.equal(w.mails.length, 1);
  assert.equal(w.mails[0].to, 'owner@example.com');
  assert.match(w.mails[0].text, /ABCD-EFGH/);
  assert.deepEqual(w.escrowRow(), { email: 'owner@example.com', blob: btoa('sealed') });
  assert.ok(!JSON.stringify(w.sqlite.prepare('SELECT * FROM escrow').all()).includes('ABCD-EFGH'));
});

test('a mail failure answers 502 and stores nothing', async () => {
  const w = world();
  await setUp(w);
  w.failMail(true);
  const r = await w.call('PUT', '/v1/account', LOGIN, {
    ...account({ recoveryHash: tokenHash(tok(9)) }),
    ifRev: 1,
    escrow: { email: 'owner@example.com', blob: btoa('sealed'), code: 'ABCD-EFGH' },
  });
  assert.equal(r.status, 502);
  assert.equal(w.escrowRow(), undefined);
  assert.equal(w.mails.length, 0);
  assert.equal((await w.call('GET', '/v1/records', RECOVERY)).status, 200);
});

test('escrow without a recoveryHash is rejected', async () => {
  const w = world();
  await setUp(w);
  const { recoveryHash: _drop, ...rest } = account();
  const r = await w.call('PUT', '/v1/account', LOGIN, { ...rest, ifRev: 1, escrow: { email: 'owner@example.com', blob: btoa('sealed'), code: 'ABCD' } });
  assert.equal(r.status, 400);
  assert.equal(w.mails.length, 0);
  assert.equal(w.escrowRow(), undefined);
});

test('a changed recoveryHash deletes the escrow unless the same call carries a new one', async () => {
  const w = world();
  await setUp(w);
  const newRecovery = await enroll(w);
  assert.ok(w.escrowRow());

  const same = await w.call('PUT', '/v1/account', newRecovery, { ...account({ recoveryHash: tokenHash(newRecovery) }), ifRev: 2 });
  assert.equal(same.status, 200);
  assert.ok(w.escrowRow());

  const changed = await w.call('PUT', '/v1/account', newRecovery, { ...account({ recoveryHash: tokenHash(tok(30)) }), ifRev: 3 });
  assert.equal(changed.status, 200);
  assert.equal(w.escrowRow(), undefined);
});

test('a D1 failure on the escrow write during an account update rolls back the whole PUT; nothing is partially applied', async () => {
  const w = world();
  await setUp(w);
  const row = () => w.sqlite.prepare('SELECT recovery_hash AS recoveryHash, header_rev AS headerRev FROM account WHERE id = 1').all()[0];
  const before = row();
  // Simulates the Worker's code deploying before migration 0002_escrow.sql has been applied: the escrow table does not exist yet.
  w.sqlite.exec('DROP TABLE escrow');
  const r = await w.call('PUT', '/v1/account', LOGIN, {
    ...account({ recoveryHash: tokenHash(tok(9)) }),
    ifRev: 1,
    escrow: { email: 'owner@example.com', blob: btoa('sealed'), code: 'ABCD-EFGH' },
  });
  assert.equal(r.status, 500);
  assert.deepEqual(row(), before);
});

test('the account UPDATE failing rolls back the escrow/lost_request writes that already ran ahead of it in the same batch', async () => {
  const w = world();
  await setUp(w);
  await enroll(w, 'owner@example.com', 'blob-A'); // rev 1 -> 2, escrow = blob-A
  await w.call('POST', '/v1/lost/request', undefined, { claimHash: toBase64(randomBytes(32)) });
  const escrowBefore = w.escrowRow();
  const lostBefore = w.lostRow();
  const revBefore = w.sqlite.prepare('SELECT header_rev AS headerRev FROM account WHERE id = 1').all()[0];

  w.sqlite.exec("CREATE TRIGGER force_update_fail BEFORE UPDATE ON account BEGIN SELECT RAISE(ABORT, 'forced'); END");
  const r = await w.call('PUT', '/v1/account', LOGIN, {
    ...account({ recoveryHash: tokenHash(tok(70)) }), // clears the old escrow and would set a new one
    ifRev: 2,
    escrow: { email: 'new@example.com', blob: btoa('blob-new'), code: 'NEW-CODE' },
  });
  assert.equal(r.status, 500);
  assert.deepEqual(w.escrowRow(), escrowBefore);
  assert.deepEqual(w.lostRow(), lostBefore);
  assert.deepEqual(w.sqlite.prepare('SELECT header_rev AS headerRev FROM account WHERE id = 1').all()[0], revBefore);
});

test('request with no escrow answers 200 and sends no mail', async () => {
  const w = world();
  await setUp(w);
  const r = await w.call('POST', '/v1/lost/request', undefined, { claimHash: toBase64(randomBytes(32)) });
  assert.deepEqual(r, { status: 200, body: { ok: true } });
  assert.equal(w.mails.length, 0);
  assert.equal(w.lostRow(), undefined);
});

test('request with escrow mails one confirm link', async () => {
  const w = world();
  await setUp(w);
  await enroll(w);
  const claimHash = toBase64(randomBytes(32));
  const r = await w.call('POST', '/v1/lost/request', undefined, { claimHash });
  assert.deepEqual(r, { status: 200, body: { ok: true } });
  assert.equal(w.mails.length, 1);
  assert.match(w.mails[0].text, /\/v1\/lost\/confirm\?t=/);
  const lost = w.lostRow();
  assert.equal(lost?.claimHash, claimHash);
  assert.equal(lost?.releaseAt, null);
  assert.equal(lost?.cancelled, 0);
});

test('a second request adds its own row and its own link, and the first one stays', async () => {
  const w = world();
  await setUp(w);
  await enroll(w);
  const claimHash1 = toBase64(randomBytes(32));
  await w.call('POST', '/v1/lost/request', undefined, { claimHash: claimHash1 });
  w.setClock(NOW + HOUR - 1000);
  const claimHash2 = toBase64(randomBytes(32));
  assert.deepEqual(await w.call('POST', '/v1/lost/request', undefined, { claimHash: claimHash2 }), { status: 200, body: { ok: true } });
  assert.equal(w.mails.length, 2);
  assert.notEqual(tokenParam(w.mails[0].text), tokenParam(w.mails[1].text));
  assert.deepEqual(w.lostRows().map((r) => r.claimHash), [claimHash1, claimHash2]);
});

test('confirming starts a 24-hour wait and mails a notice', async () => {
  const w = world();
  await setUp(w);
  await enroll(w);
  await w.call('POST', '/v1/lost/request', undefined, { claimHash: toBase64(randomBytes(32)) });
  const r = await w.confirmLink(tokenParam(w.mails[0].text));
  assert.equal(r.status, 200);
  assert.match(String(r.body), /Confirmed/);
  assert.equal(w.mails.length, 2);
  assert.match(w.mails[1].text, /\/v1\/lost\/cancel\?t=/);
  assert.equal(w.lostRow()?.releaseAt, NOW + DAY);
});

test('a GET on confirm or cancel only renders a form; it changes no row and sends no mail (an email prefetcher is safe)', async () => {
  const w = world();
  await setUp(w);
  await enroll(w);
  await w.call('POST', '/v1/lost/request', undefined, { claimHash: toBase64(randomBytes(32)) });
  const token = tokenParam(w.mails[0].text);
  const before = w.lostRow();
  const mailsBefore = w.mails.length;

  const confirmPage = await w.call('GET', `/v1/lost/confirm?t=${encodeURIComponent(token)}`);
  assert.equal(confirmPage.status, 200);
  assert.match(String(confirmPage.body), /<form method="post" action="\/v1\/lost\/confirm">/);
  assert.ok(String(confirmPage.body).includes(`value="${token}"`));
  assert.deepEqual(w.lostRow(), before);

  const cancelPage = await w.call('GET', `/v1/lost/cancel?t=${encodeURIComponent(token)}`);
  assert.equal(cancelPage.status, 200);
  assert.match(String(cancelPage.body), /<form method="post" action="\/v1\/lost\/cancel-link">/);
  assert.deepEqual(w.lostRow(), before);
  assert.equal(w.mails.length, mailsBefore);

  const posted = await w.confirmLink(token);
  assert.match(String(posted.body), /Confirmed/);
  assert.equal(w.lostRow()?.releaseAt, NOW + DAY);
});

test('a malformed token is refused before it is ever rendered into the page', async () => {
  const w = world();
  const page = await w.call('GET', '/v1/lost/confirm?t=<script>alert(1)</script>');
  assert.equal(page.status, 200);
  assert.doesNotMatch(String(page.body), /<script>/);
  assert.match(String(page.body), /no longer valid/);
});

test('confirming an already-confirmed (not yet released) request again does not reset the 24-hour clock or mail again', async () => {
  const w = world();
  await setUp(w);
  await enroll(w);
  await w.call('POST', '/v1/lost/request', undefined, { claimHash: toBase64(randomBytes(32)) });
  const token = tokenParam(w.mails[0].text);
  await w.confirmLink(token);
  const releaseAt = w.lostRow()?.releaseAt;
  const mailsAfterFirstConfirm = w.mails.length;

  w.setClock(NOW + HOUR);
  const again = await w.confirmLink(token);
  assert.match(String(again.body), /no longer valid/);
  assert.equal(w.lostRow()?.releaseAt, releaseAt);
  assert.equal(w.mails.length, mailsAfterFirstConfirm);
});

test('confirming an already-released request again is also a no-op', async () => {
  const w = world();
  await setUp(w);
  await enroll(w);
  await w.call('POST', '/v1/lost/request', undefined, { claimHash: toBase64(randomBytes(32)) });
  const token = tokenParam(w.mails[0].text);
  await w.confirmLink(token);
  w.setClock(NOW + DAY);
  const released = w.lostRow();
  const mailsAfterRelease = w.mails.length;

  const again = await w.confirmLink(token);
  assert.match(String(again.body), /no longer valid/);
  assert.deepEqual(w.lostRow(), released);
  assert.equal(w.mails.length, mailsAfterRelease);
});

test('a wrong confirm token changes nothing', async () => {
  const w = world();
  await setUp(w);
  await enroll(w);
  await w.call('POST', '/v1/lost/request', undefined, { claimHash: toBase64(randomBytes(32)) });
  assert.equal(w.mails.length, 1);
  const r = await w.confirmLink(toBase64(randomBytes(32)));
  assert.equal(r.status, 200);
  assert.match(String(r.body), /no longer valid/);
  assert.equal(w.mails.length, 1);
  assert.equal(w.lostRow()?.releaseAt, null);
});

test('release before 24 hours is waiting with the release time', async () => {
  const w = world();
  await setUp(w);
  await enroll(w);
  const claim = randomBytes(32);
  await w.call('POST', '/v1/lost/request', undefined, { claimHash: tokenHash(claim) });
  await w.confirmLink(tokenParam(w.mails[0].text));
  w.setClock(NOW + DAY - 1000);
  const r = await w.call('POST', '/v1/lost/release', undefined, { claim: toBase64(claim) });
  assert.deepEqual(r, { status: 200, body: { state: 'waiting', releaseAt: NOW + DAY } });
});

test('release at 24 hours returns the blob', async () => {
  const w = world();
  await setUp(w);
  await enroll(w, 'owner@example.com', 'sealed-blob-bytes');
  const claim = randomBytes(32);
  await w.call('POST', '/v1/lost/request', undefined, { claimHash: tokenHash(claim) });
  await w.confirmLink(tokenParam(w.mails[0].text));
  w.setClock(NOW + DAY);
  const r = await w.call('POST', '/v1/lost/release', undefined, { claim: toBase64(claim) });
  assert.deepEqual(r, { status: 200, body: { state: 'ready', blob: btoa('sealed-blob-bytes') } });
});

test('release with a wrong claim looks the same as no request', async () => {
  const w = world();
  const none = await w.call('POST', '/v1/lost/release', undefined, { claim: toBase64(randomBytes(32)) });
  assert.deepEqual(none, { status: 200, body: { state: 'waiting', releaseAt: null } });

  await setUp(w);
  await enroll(w);
  await w.call('POST', '/v1/lost/request', undefined, { claimHash: tokenHash(randomBytes(32)) });
  const wrong = await w.call('POST', '/v1/lost/release', undefined, { claim: toBase64(randomBytes(32)) });
  assert.deepEqual(wrong, none);
});

test('release after cancel is refused', async () => {
  const w = world();
  await setUp(w);
  await enroll(w);
  const claim = randomBytes(32);
  await w.call('POST', '/v1/lost/request', undefined, { claimHash: tokenHash(claim) });
  const token = tokenParam(w.mails[0].text);
  await w.confirmLink(token);
  await w.cancelLink(token);
  w.setClock(NOW + DAY);
  const r = await w.call('POST', '/v1/lost/release', undefined, { claim: toBase64(claim) });
  assert.deepEqual(r, { status: 200, body: { state: 'waiting', releaseAt: null } });
});

test('status shows the pending request to a signed-in device and nothing to a stranger (401)', async () => {
  const w = world();
  await setUp(w);
  await enroll(w);
  await w.call('POST', '/v1/lost/request', undefined, { claimHash: toBase64(randomBytes(32)) });
  await w.confirmLink(tokenParam(w.mails[0].text));

  assert.equal((await w.call('GET', '/v1/lost/status')).status, 401);
  const r = await w.call('GET', '/v1/lost/status', LOGIN);
  assert.deepEqual(r, { status: 200, body: { escrow: true, pending: { releaseAt: NOW + DAY } } });
});

test('DELETE /v1/escrow needs the login role', async () => {
  const w = world();
  await setUp(w);
  const newRecovery = await enroll(w);
  assert.equal((await w.call('DELETE', '/v1/escrow', newRecovery)).status, 401);
  assert.ok(w.escrowRow());
  const r = await w.call('DELETE', '/v1/escrow', LOGIN);
  assert.deepEqual(r, { status: 200, body: { ok: true } });
  assert.equal(w.escrowRow(), undefined);
});

test('re-enrolling escrow with a rotated recoveryHash invalidates an old confirmed lost_request', async () => {
  const w = world();
  await setUp(w);
  const recoveryA = await enroll(w, 'owner@example.com', 'blob-A');
  const oldClaim = randomBytes(32);
  await w.call('POST', '/v1/lost/request', undefined, { claimHash: tokenHash(oldClaim) });
  await w.confirmLink(tokenParam(w.mails[0].text));
  assert.equal(w.lostRow()?.releaseAt, NOW + DAY);

  const recoveryB = tok(30);
  const reEnrol = await w.call('PUT', '/v1/account', recoveryA, {
    ...account({ recoveryHash: tokenHash(recoveryB) }),
    ifRev: 2,
    escrow: { email: 'owner@example.com', blob: btoa('blob-B'), code: 'NEW-CODE' },
  });
  assert.equal(reEnrol.status, 200);
  assert.deepEqual(w.escrowRow(), { email: 'owner@example.com', blob: btoa('blob-B') });
  assert.equal(w.lostRow(), undefined);

  w.setClock(NOW + DAY);
  const release = await w.call('POST', '/v1/lost/release', undefined, { claim: toBase64(oldClaim) });
  assert.deepEqual(release, { status: 200, body: { state: 'waiting', releaseAt: null } });
});

test('a stranger cannot overwrite a confirmed, non-cancelled lost_request', async () => {
  const w = world();
  await setUp(w);
  await enroll(w, 'owner@example.com', 'the-real-blob');
  const ownerClaim = randomBytes(32);
  await w.call('POST', '/v1/lost/request', undefined, { claimHash: tokenHash(ownerClaim) });
  await w.confirmLink(tokenParam(w.mails[0].text));
  const confirmedRow = w.lostRow();
  assert.equal(confirmedRow?.releaseAt, NOW + DAY);

  w.setClock(NOW + HOUR + 1000);
  const attempt = await w.call('POST', '/v1/lost/request', undefined, { claimHash: toBase64(randomBytes(32)) });
  assert.deepEqual(attempt, { status: 200, body: { ok: true } });
  assert.deepEqual(w.lostRow(), confirmedRow);
  assert.equal(w.lostRows().length, 2);

  w.setClock(NOW + DAY);
  const release = await w.call('POST', '/v1/lost/release', undefined, { claim: toBase64(ownerClaim) });
  assert.deepEqual(release, { status: 200, body: { state: 'ready', blob: btoa('the-real-blob') } });
});

test('parallel requests from many networks never pass the cap of 5; one mail per stored request', async () => {
  const w = world();
  await setUp(w);
  await enroll(w);
  const attempts = await Promise.all(
    Array.from({ length: 10 }, () => w.call('POST', '/v1/lost/request', undefined, { claimHash: toBase64(randomBytes(32)) })),
  );
  assert.equal(attempts.filter((r) => r.status === 200).length, 5);
  for (const r of attempts.filter((r) => r.status !== 200)) assert.deepEqual(r, { status: 429, body: { error: 'Too many lost-access requests are waiting. Try again in 24 hours.' } });
  assert.equal(w.mails.length, 5);
  assert.equal(w.lostRows().length, 5);
});

test('a claim shorter than 32 bytes (Task 15 length) still releases', async () => {
  const w = world();
  await setUp(w);
  await enroll(w, 'owner@example.com', 'short-claim-blob');
  const claim = randomBytes(20);
  await w.call('POST', '/v1/lost/request', undefined, { claimHash: tokenHash(claim) });
  await w.confirmLink(tokenParam(w.mails[0].text));
  w.setClock(NOW + DAY);
  const r = await w.call('POST', '/v1/lost/release', undefined, { claim: toBase64(claim) });
  assert.deepEqual(r, { status: 200, body: { state: 'ready', blob: btoa('short-claim-blob') } });
});

const GRACE = 7 * DAY;

test('a released request keeps releasing during its grace period, beside newer requests, and is gone after it', async () => {
  const w = world();
  await setUp(w);
  await enroll(w, 'owner@example.com', 'blob-v1');
  const claim1 = randomBytes(32);
  await w.call('POST', '/v1/lost/request', undefined, { claimHash: tokenHash(claim1) });
  await w.confirmLink(tokenParam(w.mails[0].text));
  w.setClock(NOW + DAY);
  const ready = { status: 200, body: { state: 'ready', blob: btoa('blob-v1') } };
  assert.deepEqual(await w.call('POST', '/v1/lost/release', undefined, { claim: toBase64(claim1) }), ready);
  const released = w.lostRow();

  w.setClock(NOW + DAY + GRACE - 1000);
  assert.deepEqual(await w.call('POST', '/v1/lost/request', undefined, { claimHash: toBase64(randomBytes(32)) }), { status: 200, body: { ok: true } });
  assert.deepEqual(w.lostRow(), released);
  assert.deepEqual(await w.call('POST', '/v1/lost/release', undefined, { claim: toBase64(claim1) }), ready);

  w.setClock(NOW + DAY + GRACE + 1000);
  const claim2 = randomBytes(32);
  assert.deepEqual(await w.call('POST', '/v1/lost/request', undefined, { claimHash: tokenHash(claim2) }), { status: 200, body: { ok: true } });
  assert.equal(w.mails.length, 4);
  assert.ok(!w.lostRows().some((r) => r.claimHash === tokenHash(claim1)));
  assert.equal(w.lostRows().at(-1)?.claimHash, tokenHash(claim2));
  assert.deepEqual(await w.call('POST', '/v1/lost/release', undefined, { claim: toBase64(claim1) }), { status: 200, body: { state: 'waiting', releaseAt: null } });
});

// F1 reopened: a stale (losing) PUT must leave the escrow and lost_request completely untouched, not just skip the account row.
test('a stale PUT that loses the rev race is rejected and leaves the winner\'s escrow untouched (loser carries its own escrow)', async () => {
  const w = world();
  await setUp(w);
  await enroll(w, 'owner@example.com', 'blob-A'); // rev 1 -> 2, escrow = blob-A
  assert.deepEqual(w.escrowRow(), { email: 'owner@example.com', blob: btoa('blob-A') });

  const stale = await w.call('PUT', '/v1/account', LOGIN, {
    ...account({ recoveryHash: tokenHash(tok(50)) }),
    ifRev: 1, // stale: the account is already at rev 2
    escrow: { email: 'attacker-or-stale@example.com', blob: btoa('blob-B'), code: 'STALE-CODE' },
  });
  assert.equal(stale.status, 409);
  assert.deepEqual(w.escrowRow(), { email: 'owner@example.com', blob: btoa('blob-A') });
});

test('a stale PUT that loses the rev race is rejected and leaves the escrow and lost_request untouched (loser is a plain recovery rotation)', async () => {
  const w = world();
  await setUp(w);
  await enroll(w, 'owner@example.com', 'blob-A'); // rev 1 -> 2
  await w.call('POST', '/v1/lost/request', undefined, { claimHash: toBase64(randomBytes(32)) });
  const pendingBefore = w.lostRow();
  assert.ok(pendingBefore);

  const stale = await w.call('PUT', '/v1/account', LOGIN, {
    ...account({ recoveryHash: tokenHash(tok(50)) }), // a rotation, no escrow of its own
    ifRev: 1, // stale
  });
  assert.equal(stale.status, 409);
  assert.deepEqual(w.escrowRow(), { email: 'owner@example.com', blob: btoa('blob-A') });
  assert.deepEqual(w.lostRow(), pendingBefore);
});

test('a normal, non-conflicting PUT still atomically updates the account and the escrow together', async () => {
  const w = world();
  await setUp(w);
  const recoveryA = await enroll(w, 'owner@example.com', 'blob-A'); // rev 1 -> 2
  const recoveryB = tok(60);
  const r = await w.call('PUT', '/v1/account', recoveryA, {
    ...account({ recoveryHash: tokenHash(recoveryB) }),
    ifRev: 2, // correct, current rev
    escrow: { email: 'owner@example.com', blob: btoa('blob-C'), code: 'FRESH-CODE' },
  });
  assert.deepEqual(r, { status: 200, body: { headerRev: 3 } });
  assert.deepEqual(w.escrowRow(), { email: 'owner@example.com', blob: btoa('blob-C') });
});

test('an abandoned confirmed request (never released) lives until the grace period counted from release_at, then is removed', async () => {
  const w = world();
  await setUp(w);
  await enroll(w);
  const claim = randomBytes(32);
  await w.call('POST', '/v1/lost/request', undefined, { claimHash: tokenHash(claim) });
  await w.confirmLink(tokenParam(w.mails[0].text));
  const confirmedAt = w.lostRow();
  assert.ok(confirmedAt?.releaseAt);

  w.setClock(confirmedAt!.releaseAt! + GRACE - 1000);
  assert.deepEqual(await w.call('POST', '/v1/lost/request', undefined, { claimHash: toBase64(randomBytes(32)) }), { status: 200, body: { ok: true } });
  assert.deepEqual(w.lostRow(), confirmedAt);

  w.setClock(confirmedAt!.releaseAt! + GRACE + 1000);
  const claimHash = toBase64(randomBytes(32));
  assert.deepEqual(await w.call('POST', '/v1/lost/request', undefined, { claimHash }), { status: 200, body: { ok: true } });
  assert.ok(!w.lostRows().some((r) => r.claimHash === confirmedAt!.claimHash));
  assert.deepEqual(await w.call('POST', '/v1/lost/release', undefined, { claim: toBase64(claim) }), { status: 200, body: { state: 'waiting', releaseAt: null } });
});

// The mailed code is only worth keeping when its blob was stored: a PUT that is refused must not mail a code that opens nothing.
test('a refused escrow PUT (stale or missing ifRev, setup already done, oversize blob) mails no code and stores nothing', async () => {
  const w = world();
  await setUp(w);
  const escrow = { email: 'owner@example.com', blob: btoa('sealed'), code: 'DUD-CODE' };
  const rotated = account({ recoveryHash: tokenHash(tok(9)) });
  const refused: [number, Uint8Array | string, Body][] = [
    [409, LOGIN, { ...rotated, ifRev: 7, escrow }],
    [400, LOGIN, { ...rotated, escrow }],
    [403, SETUP, { ...rotated, escrow }],
    [400, LOGIN, { ...rotated, ifRev: 1, escrow: { ...escrow, blob: 'A'.repeat(4100) } }],
    [400, LOGIN, { ...rotated, ifRev: 1, escrow, signin: { blob: 'A'.repeat(4100) } }],
  ];
  for (const [status, auth, body] of refused) {
    const r = await w.call('PUT', '/v1/account', auth, body);
    assert.equal(r.status, status, JSON.stringify(body).slice(0, 120));
    assert.deepEqual(w.mails, [], `no mail for a ${status}`);
  }
  assert.equal(w.escrowRow(), undefined);
  assert.equal((await w.call('GET', '/v1/records', RECOVERY)).status, 200);
});

test('strangers\' requests sit beside the owner\'s: the owner\'s link keeps working, a full set is refused, and every link dies at 24 hours', async () => {
  const w = world();
  await setUp(w);
  await enroll(w);
  const owner = randomBytes(32);
  await w.call('POST', '/v1/lost/request', undefined, { claimHash: tokenHash(owner) });
  const ownerLink = tokenParam(w.mails[0].text);
  for (const at of [NOW + HOUR, NOW + 2 * HOUR, NOW + 12 * HOUR, NOW + 20 * HOUR]) {
    w.setClock(at);
    assert.deepEqual(await w.call('POST', '/v1/lost/request', undefined, { claimHash: toBase64(randomBytes(32)) }), { status: 200, body: { ok: true } });
  }
  w.setClock(NOW + DAY - 2000);
  const full = await w.call('POST', '/v1/lost/request', undefined, { claimHash: toBase64(randomBytes(32)) });
  assert.deepEqual(full, { status: 429, body: { error: 'Too many lost-access requests are waiting. Try again in 24 hours.' } });
  assert.equal(w.mails.length, 5);
  assert.equal(w.lostRows()[0].claimHash, tokenHash(owner));

  // Each link confirms only its own request.
  w.setClock(NOW + DAY - 1000);
  assert.match(String((await w.confirmLink(ownerLink)).body), /Confirmed/);
  assert.deepEqual(w.lostRows().map((r) => r.releaseAt), [NOW + 2 * DAY - 1000, null, null, null, null]);

  // At 24 hours a stranger's unconfirmed request has expired: its link is dead, and its slot is free again.
  const strangerLink = tokenParam(w.mails[1].text);
  w.setClock(NOW + HOUR + DAY);
  assert.match(String((await w.confirmLink(strangerLink)).body), /no longer valid/);
  assert.equal(w.lostRows()[1].releaseAt, null);
  assert.deepEqual(await w.call('POST', '/v1/lost/request', undefined, { claimHash: toBase64(randomBytes(32)) }), { status: 200, body: { ok: true } });
  w.setClock(NOW + 2 * DAY - 1000);
  assert.deepEqual(await w.call('POST', '/v1/lost/release', undefined, { claim: toBase64(owner) }), { status: 200, body: { state: 'ready', blob: btoa('sealed-blob') } });
});

test('one network gets one request an hour, and a request with no address is its own network', async () => {
  const w = world();
  await setUp(w);
  await enroll(w);
  const ask = (from: string) => w.call('POST', '/v1/lost/request', undefined, { claimHash: toBase64(randomBytes(32)) }, from);
  const tooSoon = { status: 429, body: { error: 'A lost-access request came from this network in the last hour. Try again in an hour.' } };
  assert.deepEqual(await ask('203.0.113.9'), { status: 200, body: { ok: true } });
  assert.deepEqual(await ask('203.0.113.9'), tooSoon);
  assert.deepEqual(await ask('2001:db8::1'), { status: 200, body: { ok: true } });
  const noAddress = () => w.call('POST', '/v1/lost/request', undefined, { claimHash: toBase64(randomBytes(32)) }, null);
  assert.deepEqual(await noAddress(), { status: 200, body: { ok: true } });
  assert.deepEqual(await noAddress(), tooSoon);
  w.setClock(NOW + HOUR - 1000);
  assert.deepEqual(await ask('203.0.113.9'), tooSoon);
  w.setClock(NOW + HOUR);
  assert.deepEqual(await ask('203.0.113.9'), { status: 200, body: { ok: true } });
  assert.equal(w.mails.length, 4);
  assert.equal(w.lostRows().length, 4);
  // The address is never stored, only a hash of it.
  assert.ok(!JSON.stringify(w.sqlite.prepare('SELECT * FROM lost_source').all()).includes('203.0.113'));
});

test('the per-network turn is taken before escrow is read, so a refusal never says whether email recovery is on', async () => {
  const w = world();
  await setUp(w);
  const ask = () => w.call('POST', '/v1/lost/request', undefined, { claimHash: toBase64(randomBytes(32)) }, '203.0.113.7');
  assert.deepEqual(await ask(), { status: 200, body: { ok: true } });
  assert.equal((await ask()).status, 429);
  assert.equal(w.mails.length, 0);
});

test('the owner\'s mail says plainly to ignore a request they did not make', async () => {
  const w = world();
  await setUp(w);
  await enroll(w);
  await w.call('POST', '/v1/lost/request', undefined, { claimHash: toBase64(randomBytes(32)) });
  assert.match(w.mails[0].text, /If you didn't ask for this, ignore this email and don't open the link\./);
  assert.match(w.mails[0].text, /the link stops working after 24 hours/);
});

