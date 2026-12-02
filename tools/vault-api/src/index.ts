import { LIMITS } from 'strongroom-core/src/sync/protocol.ts';
import type { AccountUpdate, Prelogin, Upsert } from 'strongroom-core/src/sync/protocol.ts';
import { authorize, BASE64_32_BYTES } from './auth.ts';
import { cancelLostRequest, cancelSigninRequest, clearEscrow, createAccount, getAccount, pull, push, setupDone, updateAccount, type Db } from './db.ts';
import { durableGate, type Gate, type GateNamespace } from './login-gate.ts';
import { cancelLostAccessByToken, confirmLostAccess, lostAccessStatus, releaseLostAccess, requestLostAccess, type Mailer } from './lost-access.ts';
import { createCloudflareMailer, type SendEmailBinding } from './mailer.ts';
import { approveSignin, denySignin, releaseSignin, requestSignin, signinWaitMs } from './signin.ts';

export type { Db } from './db.ts';
export type { Mailer } from './lost-access.ts';
export { LoginGate } from './login-gate.ts';
export interface Env { DB: Db; SETUP_TOKEN: string; MAIL?: Mailer; PUBLIC_URL?: string; LOGIN_GATE?: Gate; SIGNIN_WAIT_HOURS?: string | number }
// The real Worker env: MAIL and LOGIN_GATE are native bindings, wrapped only at the fetch entry point below (keeps route()/handle() testable with plain fakes).
interface WorkerEnv extends Omit<Env, 'MAIL' | 'LOGIN_GATE'> { MAIL?: SendEmailBinding; LOGIN_GATE?: GateNamespace }
const MAIL_FROM = 'strongroom@haroongondal.com'; // any address on haroongondal.com; only the destination is binding-restricted
type Deps = { now?: () => number; sleep?: (ms: number) => Promise<void>; mail?: Mailer };

const HEADERS = { 'content-type': 'application/json', 'cache-control': 'private, no-store' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: HEADERS });
const fail = (status: number, error: string) => json({ error }, status);
const unauthorized = () => fail(401, 'The token was not accepted. Sign in again.');
const isBase64 = (s: unknown) => typeof s === 'string' && s.length > 0 && s.length % 4 === 0 && /^[A-Za-z0-9+/]*={0,2}$/.test(s);
// The sealed escrow and sign-in blobs are about 100 bytes; this cap only keeps junk out of D1.
const MAX_BLOB_CHARS = 4096;
const isBlob = (s: unknown) => isBase64(s) && (s as string).length <= MAX_BLOB_CHARS;
const html = (body: string, status = 200) =>
  new Response(`<!doctype html><title>Strongroom</title><p>${body}</p>`, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'private, no-store' } });
// A GET must change no state (mail prefetchers open links on arrival), so it only renders a form; the real action runs on the POST that form submits.
// The token is checked against BASE64_32_BYTES before going anywhere near the HTML, since html()/this page do not escape.
function confirmCancelForm(token: string, action: string, label: string): Response {
  if (!BASE64_32_BYTES.test(token)) return html('This link is no longer valid.');
  return new Response(
    `<!doctype html><title>Strongroom</title><form method="post" action="${action}"><input type="hidden" name="t" value="${token}"><button type="submit">${label}</button></form>`,
    { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'private, no-store' } },
  );
}
// Routes anyone can call read at most 16 KiB (their largest real body, a sign-in request, is under 400 bytes).
// The declared length is checked first and the bytes as they arrive, so a chunked body with no length can't get past it.
const MAX_OPEN_BODY = 16 * 1024;
const tooLarge = () => fail(413, 'The request is too large.');
async function openBody(req: Request): Promise<string | null> {
  const declared = req.headers.get('content-length');
  if (declared !== null && !(Number(declared) <= MAX_OPEN_BODY)) return null;
  if (!req.body) return '';
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_OPEN_BODY) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.byteLength;
  }
  return new TextDecoder().decode(all);
}
const parseJson = (text: string): any => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};
// The mailed links' forms post application/x-www-form-urlencoded, the browser default.
const formToken = (text: string): string => new URLSearchParams(text).get('t') ?? '';

function escrowOf(o: any): { email: string; blob: string; code: string } | null | undefined {
  if (o?.escrow === undefined) return undefined;
  const { email, blob, code } = o.escrow ?? {};
  const emailOk = typeof email === 'string' && email.length > 0 && email.length <= 320 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  const codeOk = typeof code === 'string' && code.length > 0 && code.length <= 64;
  return emailOk && isBlob(blob) && codeOk ? { email, blob, code } : null;
}

function signinOf(o: any): { blob: string } | null | undefined {
  if (o?.signin === undefined) return undefined;
  return isBlob(o.signin?.blob) ? { blob: o.signin.blob } : null;
}

export function preloginOf(header: string): Prelogin | null {
  try {
    const { version, kdf, salt, accountKey } = JSON.parse(header);
    const { memoryKiB, iterations, parallelism } = kdf;
    const ints = [version, memoryKiB, iterations, parallelism].every(Number.isInteger);
    if (!ints || typeof salt !== 'string' || (accountKey !== undefined && accountKey !== true)) return null;
    return { version, kdf: { memoryKiB, iterations, parallelism }, salt, accountKey: accountKey === true };
  } catch {
    return null;
  }
}

function accountPutOf(o: any): (Omit<AccountUpdate, 'ifRev'> & { ifRev?: number }) | null {
  const { header, loginHash, recoveryHash, readHash, ifRev } = o ?? {};
  if (typeof header !== 'string' || header.length > LIMITS.maxHeaderChars || !preloginOf(header)) return null;
  const hashes = recoveryHash === undefined ? [loginHash, readHash] : [loginHash, recoveryHash, readHash];
  if (!hashes.every((h) => typeof h === 'string' && BASE64_32_BYTES.test(h))) return null;
  if (ifRev !== undefined && !(Number.isSafeInteger(ifRev) && ifRev >= 0)) return null;
  return { header, loginHash, recoveryHash, readHash, ifRev };
}

function upsertsOf(o: any): Upsert[] | Response {
  const ups = o?.upserts;
  if (!Array.isArray(ups) || ups.length === 0) return fail(400, 'Send { upserts: [...] } with at least one record.');
  if (ups.length > LIMITS.maxUpserts) return fail(413, `Send at most ${LIMITS.maxUpserts} records per push.`);
  const seen = new Set<string>();
  for (const u of ups) {
    if (typeof u?.ciphertext === 'string' && u.ciphertext.length > LIMITS.maxCiphertextChars) return fail(413, 'A record is over 64 KiB. Shorten it.');
    const ok = typeof u?.id === 'string' && LIMITS.idPattern.test(u.id) && !seen.has(u.id) && Number.isSafeInteger(u.baseRev) && u.baseRev >= 0;
    if (!ok || !isBase64(u.ciphertext)) return fail(400, 'A record has a bad id, base revision or ciphertext.');
    seen.add(u.id);
  }
  return ups.map(({ id, baseRev, ciphertext }) => ({ id, baseRev, ciphertext }));
}

const intParam = (v: string | null, fallback: number) => (v === null ? fallback : /^\d{1,15}$/.test(v) ? Number(v) : NaN);

async function route(req: Request, env: Env, now: () => number, sleep: (ms: number) => Promise<void>, mail: Mailer | undefined): Promise<Response> {
  const url = new URL(req.url);
  const db = env.DB;

  if (req.method === 'GET' && url.pathname === '/v1/prelogin') {
    const account = await getAccount(db);
    const pre = account && preloginOf(account.header);
    return pre ? json(pre) : fail(404, 'No account has been set up yet.');
  }

  if (req.method === 'PUT' && url.pathname === '/v1/account') {
    const role = await authorize(req, db, env.SETUP_TOKEN, ['setup', 'login', 'recovery'], sleep);
    if (!role) return unauthorized();
    const raw = await req.json().catch(() => null);
    const body = accountPutOf(raw);
    if (!body || (role === 'setup' && body.recoveryHash === undefined)) return fail(400, 'The account needs a valid header and three token hashes.');
    const escrow = escrowOf(raw);
    if (escrow === null) return fail(400, 'Escrow needs an email, a blob and a code.');
    const signin = signinOf(raw);
    if (signin === null || (signin && !escrow)) return fail(400, 'A sign-in blob must be base64 and come with escrow.');
    if (escrow && body.recoveryHash === undefined) return fail(400, 'Enrolling escrow needs a new recoveryHash.');
    // Every refusal is decided before the code is mailed, so the owner never keeps a code whose blob was not stored.
    // Only a PUT racing another device's change between here and the write can still lose after the mail.
    if (role === 'setup' && (await setupDone(db))) return fail(403, 'The account already exists. Sign in instead.');
    if (role !== 'setup' && body.ifRev === undefined) return fail(400, 'Send ifRev, the header revision this change is based on.');
    const stored = role === 'setup' ? null : await getAccount(db);
    if (role !== 'setup' && stored?.headerRev !== body.ifRev) return fail(409, 'The account changed on another device. Pull and try again.');
    if (escrow) {
      const use = signin ? 'Use it to recover your vault or to sign in on a new device. Keep this email; ' : 'Keep it safe; ';
      try {
        await mail!.send(escrow.email, 'Your Strongroom email code', `Your email code is ${escrow.code}. ${use}Strongroom never stores it.`);
      } catch {
        return fail(502, 'Could not send the recovery email. Try again later.');
      }
    }
    const set = escrow ? { email: escrow.email, blob: escrow.blob, now: now(), signinBlob: signin?.blob } : null;
    if (role === 'setup') {
      const created = await createAccount(db, { ...body, recoveryHash: body.recoveryHash! }, set ?? undefined);
      if (!created) return fail(403, 'The account already exists. Sign in instead.');
      return json({ headerRev: 1 });
    }
    const clear = body.recoveryHash !== undefined && !!stored && stored.recoveryHash !== body.recoveryHash;
    const headerRev = await updateAccount(db, body, body.ifRev!, { clear, set });
    if (headerRev === null) return fail(409, 'The account changed on another device. Pull and try again.');
    return json({ headerRev });
  }

  if (req.method === 'DELETE' && url.pathname === '/v1/escrow') {
    if (!(await authorize(req, db, env.SETUP_TOKEN, ['login'], sleep))) return unauthorized();
    await clearEscrow(db);
    return json({ ok: true });
  }

  if (req.method === 'POST' && url.pathname === '/v1/lost/request') {
    const text = await openBody(req);
    if (text === null) return tooLarge();
    const raw = parseJson(text);
    const source = req.headers.get('cf-connecting-ip') ?? '';
    const result = await requestLostAccess(db, typeof raw?.claimHash === 'string' ? raw.claimHash : '', source, now(), mail, env.PUBLIC_URL);
    if (result === 'too-soon') return fail(429, 'A lost-access request came from this network in the last hour. Try again in an hour.');
    if (result === 'full') return fail(429, 'Too many lost-access requests are waiting. Try again in 24 hours.');
    return json({ ok: true });
  }

  if (req.method === 'GET' && url.pathname === '/v1/lost/confirm') {
    return confirmCancelForm(url.searchParams.get('t') ?? '', '/v1/lost/confirm', 'Confirm you lost access');
  }

  if (req.method === 'POST' && url.pathname === '/v1/lost/confirm') {
    const form = await openBody(req);
    if (form === null) return tooLarge();
    const ok = await confirmLostAccess(db, formToken(form), now(), mail, env.PUBLIC_URL);
    return html(ok ? 'Confirmed. Strongroom will let you in after 24 hours.' : 'This link is no longer valid.');
  }

  // Posts to a different path than the authenticated POST /v1/lost/cancel below: that one cancels by Bearer auth, this one by the mailed token.
  if (req.method === 'GET' && url.pathname === '/v1/lost/cancel') {
    return confirmCancelForm(url.searchParams.get('t') ?? '', '/v1/lost/cancel-link', 'Cancel the lost-access request');
  }

  if (req.method === 'POST' && url.pathname === '/v1/lost/cancel-link') {
    const form = await openBody(req);
    if (form === null) return tooLarge();
    await cancelLostAccessByToken(db, formToken(form));
    return html('Cancelled. If a lost-access request was pending, it has stopped.');
  }

  if (req.method === 'POST' && url.pathname === '/v1/lost/cancel') {
    if (!(await authorize(req, db, env.SETUP_TOKEN, ['login', 'recovery', 'read'], sleep))) return unauthorized();
    await cancelLostRequest(db);
    return json({ ok: true });
  }

  if (req.method === 'GET' && url.pathname === '/v1/lost/status') {
    if (!(await authorize(req, db, env.SETUP_TOKEN, ['login', 'recovery', 'read'], sleep))) return unauthorized();
    return json(await lostAccessStatus(db, now()));
  }

  if (req.method === 'POST' && url.pathname === '/v1/lost/release') {
    const text = await openBody(req);
    if (text === null) return tooLarge();
    const raw = parseJson(text);
    return json(await releaseLostAccess(db, typeof raw?.claim === 'string' ? raw.claim : '', now()));
  }

  if (req.method === 'POST' && url.pathname === '/v1/signin/request') {
    const text = await openBody(req);
    if (text === null) return tooLarge();
    const raw = parseJson(text);
    await requestSignin(db, typeof raw?.claimHash === 'string' ? raw.claimHash : '', raw?.deviceName, now(), signinWaitMs(env.SIGNIN_WAIT_HOURS), mail, env.PUBLIC_URL);
    return json({ ok: true });
  }

  if (req.method === 'GET' && url.pathname === '/v1/signin/approve') {
    return confirmCancelForm(url.searchParams.get('t') ?? '', '/v1/signin/approve', 'Approve signing in on the new device');
  }

  if (req.method === 'POST' && url.pathname === '/v1/signin/approve') {
    const form = await openBody(req);
    if (form === null) return tooLarge();
    const at = now();
    const waitMs = signinWaitMs(env.SIGNIN_WAIT_HOURS);
    const result = await approveSignin(db, formToken(form), at);
    if (result === 'already') return html('This request is already approved.');
    if (result === 'invalid') return html('This link is no longer valid.');
    return html(waitMs > 0 ? `Approved. The device can sign in from ${new Date(at + waitMs).toUTCString()}. Until then you can still deny it from the email.` : 'Approved. The device can sign in now.');
  }

  if (req.method === 'GET' && url.pathname === '/v1/signin/deny') {
    return confirmCancelForm(url.searchParams.get('t') ?? '', '/v1/signin/deny', 'Deny signing in on the new device');
  }

  if (req.method === 'POST' && url.pathname === '/v1/signin/deny') {
    const form = await openBody(req);
    if (form === null) return tooLarge();
    await denySignin(db, formToken(form));
    return html('Denied. If that sign-in request was still open, it has stopped.');
  }

  if (req.method === 'POST' && url.pathname === '/v1/signin/cancel') {
    if (!(await authorize(req, db, env.SETUP_TOKEN, ['login', 'recovery', 'read'], sleep))) return unauthorized();
    await cancelSigninRequest(db);
    return json({ ok: true });
  }

  if (req.method === 'POST' && url.pathname === '/v1/signin/release') {
    const text = await openBody(req);
    if (text === null) return tooLarge();
    const raw = parseJson(text);
    return json(await releaseSignin(db, typeof raw?.claim === 'string' ? raw.claim : '', now(), signinWaitMs(env.SIGNIN_WAIT_HOURS)));
  }

  if (req.method === 'GET' && url.pathname === '/v1/records') {
    if (!(await authorize(req, db, env.SETUP_TOKEN, ['login', 'recovery', 'read'], sleep))) return unauthorized();
    const since = intParam(url.searchParams.get('since'), 0);
    const limit = intParam(url.searchParams.get('limit'), LIMITS.maxPullLimit);
    if (!(since >= 0 && limit >= 1 && limit <= LIMITS.maxPullLimit)) return fail(400, `since must be 0 or more and limit 1 to ${LIMITS.maxPullLimit}.`);
    const page = await pull(db, since, limit);
    return page ? json(page) : unauthorized();
  }

  if (req.method === 'POST' && url.pathname === '/v1/records') {
    if (!(await authorize(req, db, env.SETUP_TOKEN, ['login', 'recovery'], sleep))) return unauthorized();
    const ups = upsertsOf(await req.json().catch(() => null));
    if (ups instanceof Response) return ups;
    const result = await push(db, ups, now());
    return 'conflicts' in result ? json(result, 409) : json(result);
  }

  return fail(404, 'Not found.');
}

export async function handle(req: Request, env: Env, deps: Deps = {}): Promise<Response> {
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const gate = env.LOGIN_GATE;
  // A refusal waits for its turn at the gate; if the gate can't answer, it waits only its own delay, so it is never a 500.
  const refusalWait = !gate
    ? sleep
    : async (ms: number) => {
        let wait = ms;
        try {
          wait = await gate.reserve(ms);
        } catch {}
        await sleep(wait);
      };
  try {
    return await route(req, env, deps.now ?? Date.now, refusalWait, deps.mail ?? env.MAIL);
  } catch {
    return fail(500, 'The vault server failed. Try again later.');
  }
}

export default {
  fetch: (req: Request, env: WorkerEnv) =>
    handle(req, { ...env, MAIL: env.MAIL && createCloudflareMailer(env.MAIL, MAIL_FROM), LOGIN_GATE: env.LOGIN_GATE && durableGate(env.LOGIN_GATE) }),
};
