// Seeded fuzzing of the vault server's request bodies, paths and tokens: no request ever gets a 500 (an exception the routes did
// not expect), every answer is well formed, open routes cap their bodies, and nothing but an accepted token changes the vault.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { toBase64, tokenHash } from 'strongroom-core/src/format.ts';
import { handle, type Env, type Mailer } from '../index.ts';
import { deviceLabel } from '../signin.ts';
import { d1FromNodeSqlite } from './d1-fake.ts';

const NOW = 1_800_000_000_000;
const SETUP = 'setup-token-for-tests-0123456789abcdef';
const HEADER = JSON.stringify({ version: 1, kdf: { memoryKiB: 65536, iterations: 3, parallelism: 1 }, salt: 'AAECAwQFBgcICQoLDA0ODw==', passwordWrap: 'cA==', recoveryWrap: 'cg==', accountKey: true });
const tok = (n: number) => new Uint8Array(32).fill(n);
const LOGIN = tok(1);
const RECOVERY = tok(2);
const READ = tok(3);
const migrations = ['0001_init.sql', '0002_escrow.sql', '0003_signin.sql', '0004_lost_requests.sql'].map((f) => readFileSync(new URL(`../../migrations/${f}`, import.meta.url), 'utf8'));
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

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

const NASTY = ['"', '\\', '\u0000', '\n', '\r\n', ' ', '\uD800', '😀', 'اردو', '@', ':', '/', '.', '<script>', '%00', '=', '+', '{', '}', '[', ']', ',', 'null', '1e999', '-0', '9007199254740993'];
const junk = (r: Rng, max = 10) => Array.from({ length: r.int(max) }, () => (r.chance(0.5) ? r.pick(NASTY) : String.fromCharCode(32 + r.int(95)))).join('');

// encodeURIComponent throws on a lone surrogate, which a real URL cannot carry anyway.
const wellFormed = (s: string) => s.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '\uFFFD');

function mutate(r: Rng, s: string): string {
  const at = r.int(s.length + 1);
  switch (r.int(5)) {
    case 0:
      return s.slice(0, at) + junk(r, 3) + s.slice(at + 1);
    case 1:
      return s.slice(0, at) + s.slice(at + 1 + r.int(6));
    case 2:
      return s.slice(0, at);
    case 3:
      return s.slice(0, at) + s.slice(at, at + r.int(12)).repeat(2 + r.int(3)) + s.slice(at);
    default:
      return s.slice(0, at) + junk(r, 5) + s.slice(at);
  }
}

/** A value of any JSON type, sometimes nested, to stand where a field belongs. */
function anyValue(r: Rng, depth = 0): unknown {
  switch (r.int(depth > 2 ? 6 : 8)) {
    case 0: return null;
    case 1: return r.pick([0, -1, 1.5, 2 ** 53, -(2 ** 31), 1e308]);
    case 2: return r.chance(0.5);
    case 3: return junk(r, 8);
    case 4: return toBase64(tok(r.int(256)));
    case 5: return 'A'.repeat(r.pick([43, 44, 4095, 4096, 4097]));
    case 6: return Array.from({ length: r.int(4) }, () => anyValue(r, depth + 1));
    default: return Object.fromEntries(Array.from({ length: r.int(4) }, () => [r.pick(['id', 'baseRev', 'ciphertext', 'blob', 'email', 'code', 'claim', 'x']), anyValue(r, depth + 1)]));
  }
}

const goodAccount = () => ({ header: HEADER, loginHash: tokenHash(LOGIN), recoveryHash: tokenHash(RECOVERY), readHash: tokenHash(READ) });

/** A body shaped like the route's real one, with fields swapped for anything and the JSON text sometimes broken. */
function body(r: Rng, path: string): string | undefined {
  if (r.chance(0.05)) return undefined;
  if (r.chance(0.05)) return junk(r, 30);
  let o: Record<string, unknown>;
  if (path === '/v1/account') o = { ...goodAccount(), ifRev: 2 + r.int(3), escrow: { email: 'owner@example.com', blob: btoa('escrow'), code: 'CODE' }, signin: { blob: btoa('signin') } };
  else if (path === '/v1/records') o = { upserts: Array.from({ length: 1 + r.int(3) }, (_, i) => ({ id: id(1 + r.int(3) + i), baseRev: r.int(3), ciphertext: toBase64(new TextEncoder().encode(junk(r, 20) || 'x')) })) };
  else if (path.endsWith('/request')) o = { claimHash: tokenHash(tok(r.int(4))), deviceName: junk(r, 40) };
  else if (path.endsWith('/release')) o = { claim: toBase64(tok(r.int(4))) };
  else return `t=${encodeURIComponent(wellFormed(r.chance(0.5) ? toBase64(tok(r.int(4))) : junk(r, 50)))}`;
  const keys = Object.keys(o);
  for (let n = r.int(3); n > 0; n--) o[r.pick(keys)] = anyValue(r);
  if (r.chance(0.2)) delete o[r.pick(keys)];
  let text = JSON.stringify(o);
  if (r.chance(0.2)) text = mutate(r, text);
  return text;
}

const ROUTES: [string, string][] = [
  ['GET', '/v1/prelogin'], ['PUT', '/v1/account'], ['DELETE', '/v1/escrow'],
  ['POST', '/v1/lost/request'], ['GET', '/v1/lost/confirm'], ['POST', '/v1/lost/confirm'], ['GET', '/v1/lost/cancel'], ['POST', '/v1/lost/cancel-link'],
  ['POST', '/v1/lost/cancel'], ['GET', '/v1/lost/status'], ['POST', '/v1/lost/release'],
  ['POST', '/v1/signin/request'], ['GET', '/v1/signin/approve'], ['POST', '/v1/signin/approve'], ['GET', '/v1/signin/deny'], ['POST', '/v1/signin/deny'],
  ['POST', '/v1/signin/cancel'], ['POST', '/v1/signin/release'], ['GET', '/v1/records'], ['POST', '/v1/records'],
];
const OPEN_POSTS = new Set(['/v1/lost/request', '/v1/lost/confirm', '/v1/lost/cancel-link', '/v1/lost/release', '/v1/signin/request', '/v1/signin/approve', '/v1/signin/deny', '/v1/signin/release']);

async function world() {
  const sqlite = new DatabaseSync(':memory:');
  for (const m of migrations) sqlite.exec(m);
  const mails: { to: string; subject: string; text: string }[] = [];
  const mail: Mailer = { send: async (to, subject, text) => void mails.push({ to, subject, text }) };
  const env: Env = { DB: d1FromNodeSqlite(sqlite), SETUP_TOKEN: SETUP, PUBLIC_URL: 'https://vault.example', SIGNIN_WAIT_HOURS: 0 };
  const send = (method: string, path: string, auth: string | undefined, text: string | undefined, headers: Record<string, string> = {}) =>
    handle(new Request(`https://vault.example${path}`, { method, headers: { ...headers, ...(auth === undefined ? {} : { authorization: auth }) }, body: method === 'GET' || method === 'HEAD' || method === 'get' ? undefined : text }), env, { now: () => NOW, sleep: async () => {}, mail });
  // An account with escrow and sign-in on, so the open routes reach their deepest paths.
  assert.equal((await send('PUT', '/v1/account', `Bearer ${SETUP}`, JSON.stringify(goodAccount()))).status, 200);
  const enrol = { ...goodAccount(), recoveryHash: tokenHash(tok(20)), ifRev: 1, escrow: { email: 'owner@example.com', blob: btoa('escrow'), code: 'CODE' }, signin: { blob: btoa('signin') } };
  assert.equal((await send('PUT', '/v1/account', `Bearer ${toBase64(LOGIN)}`, JSON.stringify(enrol))).status, 200);
  assert.equal((await send('POST', '/v1/records', `Bearer ${toBase64(LOGIN)}`, JSON.stringify({ upserts: [{ id: id(1), baseRev: 0, ciphertext: btoa('one') }] }))).status, 200);
  const vault = () => JSON.stringify([sqlite.prepare('SELECT * FROM account').all(), sqlite.prepare('SELECT * FROM records ORDER BY id').all(), sqlite.prepare('SELECT * FROM escrow').all()]);
  return { send, mails, vault };
}

const STATUSES = new Set([200, 400, 401, 403, 404, 409, 413, 429, 502]);

test('vault-api fuzz: no request gets a 500, answers are well formed, and only an accepted token changes the vault', async () => {
  const r = rng(0x5eed0040);
  const w = await world();
  for (let i = 0; i < 2500; i++) {
    let [method, path] = r.pick(ROUTES);
    if (r.chance(0.05)) path = `/${mutate(r, path).replace(/^\/+/, '')}`;
    if (r.chance(0.03)) method = r.pick(['PATCH', 'HEAD', 'OPTIONS', 'get']);
    if (method === 'GET' && r.chance(0.5)) path += `?${r.pick(['t', 'since', 'limit'])}=${encodeURIComponent(wellFormed(junk(r, 50)))}`;
    const authKind = r.int(6);
    const auth = [undefined, `Bearer ${toBase64(LOGIN)}`, `Bearer ${toBase64(READ)}`, `Bearer ${SETUP}`, `Bearer ${toBase64(tok(9))}`, junk(r, 50).replace(/[^\x20-\x7e\xa0-\xff]/g, '')][authKind]; // a header holds Latin-1 only
    const text = body(r, path.split('?')[0]!);
    const before = w.vault();
    const res = await w.send(method, path, auth, text, r.chance(0.3) ? { 'content-type': r.pick(['application/json', 'text/plain', 'application/x-www-form-urlencoded']) } : {});
    const what = `${method} ${path} auth=${authKind} body=${JSON.stringify(text)?.slice(0, 300)}`;
    assert.ok(STATUSES.has(res.status), `${res.status} for ${what}: ${await res.clone().text()}`);
    const type = res.headers.get('content-type') ?? '';
    const payload = await res.text();
    if (type.includes('json')) {
      const parsed = JSON.parse(payload);
      // Errors are { error }; a push that lost a race answers 409 with { conflicts } instead (DESIGN §10).
      if (res.status >= 400) assert.ok(typeof parsed.error === 'string' || (res.status === 409 && Array.isArray(parsed.conflicts)), what);
    } else {
      assert.match(type, /^text\/html/, what);
    }
    // Only the login or recovery token, or setup before an account exists, may change the account, records or escrow.
    if (authKind !== 1) assert.equal(w.vault(), before, `the vault changed for ${what}`);
  }
});

test('open routes refuse a body over 16 KiB, declared or not, with 413', async () => {
  const w = await world();
  for (const path of OPEN_POSTS) {
    const big = JSON.stringify({ claim: 'A'.repeat(17 * 1024) });
    assert.equal((await w.send('POST', path, undefined, big)).status, 413, path);
    assert.equal((await w.send('POST', path, undefined, big, { 'content-length': 'abc' })).status, 413, path);
    const stream = new ReadableStream({ start(c) { for (let i = 0; i < 20; i++) c.enqueue(new Uint8Array(1024).fill(65)); c.close(); } });
    const res = await handle(new Request(`https://vault.example${path}`, { method: 'POST', body: stream, duplex: 'half' } as RequestInit), { DB: d1FromNodeSqlite(new DatabaseSync(':memory:')), SETUP_TOKEN: SETUP }, { sleep: async () => {} });
    assert.equal(res.status, 413, `${path} streamed`);
  }
});

test('deviceLabel fuzz: a name a device gives itself never becomes a link, a control character or more than 60 characters', () => {
  const r = rng(0x5eed0041);
  for (let i = 0; i < 5000; i++) {
    const name: unknown = r.chance(0.1) ? anyValue(r) : junk(r, 80) + (r.chance(0.2) ? 'evil.example/x?y=1' : '');
    const label = deviceLabel(name);
    assert.ok(label.length > 0 && Array.from(label).length <= 60, JSON.stringify(name));
    assert.equal(label, label.trim());
    assert.match(label, /^[\p{L}\p{M}\p{N} _()'-]+$/u, JSON.stringify(name));
    assert.ok(!/[.:/@]/.test(label));
  }
});
