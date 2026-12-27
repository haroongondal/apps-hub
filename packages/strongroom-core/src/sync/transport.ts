import { fromBase64, toBase64 } from '../format.ts';
import { LIMITS } from './protocol.ts';
import type { AccountCreate, AccountUpdate, Prelogin, PullResponse, PushConflict, PushRequest, PushResponse } from './protocol.ts';

export class SyncHttpError extends Error {
  status: number;
  constructor(status: number, message = `The vault server answered with error ${status}. Try again later.`) {
    super(message);
    this.status = status;
  }
}

export class SyncAuthError extends SyncHttpError {
  constructor() {
    super(401, 'The vault server did not accept this sign-in. Sign in again with your master password and account key.');
  }
}

export class SyncOfflineError extends Error {
  constructor() {
    super('The vault server could not be reached. Check the connection and try again.');
  }
}

export class SyncRollbackError extends Error {
  constructor() {
    super('The vault server sent an older history than this device already has, so nothing was changed. Try again later.');
  }
}

export interface Transport {
  prelogin(): Promise<Prelogin | null>;
  pull(token: Uint8Array, since: number): Promise<PullResponse>;
  push(token: Uint8Array, req: PushRequest): Promise<PushResponse | PushConflict>;
  putAccount(auth: { setupToken: string }, body: AccountCreate): Promise<{ headerRev: number }>;
  putAccount(auth: Uint8Array, body: AccountUpdate): Promise<{ headerRev: number }>;
  lostRequest(claimHash: string): Promise<void>;
  lostRelease(claim: string): Promise<{ state: 'waiting'; releaseAt: number | null } | { state: 'ready'; blob: string }>;
  lostStatus(token: Uint8Array): Promise<{ escrow: boolean; pending: { releaseAt: number | null } | null }>;
  lostCancel(token: Uint8Array): Promise<void>;
  deleteEscrow(token: Uint8Array): Promise<void>;
  signinRequest(claimHash: string, deviceName: string): Promise<void>;
  signinRelease(claim: string): Promise<{ state: 'waiting'; releaseAt: number | null } | { state: 'ready'; blob: string }>;
  signinCancel(token: Uint8Array): Promise<void>;
}

const TIMEOUT_MS = 30_000;
const PROBE_MS = 5_000;
const PAGE = 100; // as the phone asks: about 9 MB at most per reply

export function fetchTransport(baseUrl: string, fetchFn: typeof fetch = fetch): Transport {
  async function call(method: string, path: string, auth?: Uint8Array | string, body?: unknown): Promise<{ status: number; data: any }> {
    const headers: Record<string, string> = body === undefined ? {} : { 'content-type': 'application/json' };
    if (auth !== undefined) headers.authorization = `Bearer ${typeof auth === 'string' ? auth : toBase64(auth)}`;
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
    let status: number | undefined;
    let text: string;
    try {
      const send = () => fetchFn(new URL(path, baseUrl), { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: abort.signal });
      // Chrome's first request on a dead QUIC (HTTP/3) connection fails with no reply and the next one goes over TCP, so a read, or a token-less request that is safe to repeat, gets one more try
      // unless our own timeout ended it. Token writes (push, putAccount) are never resent: a lost reply could turn the repeat into a false conflict.
      // Nor is a lost-access request: the first one may have used up this network's hourly turn, so the repeat would be refused.
      const retry = method === 'GET' || (auth === undefined && path !== '/v1/lost/request');
      const res = await send().catch((e) => { if (abort.signal.aborted || !retry) throw e; return send(); });
      status = res.status;
      text = await res.text();
    } catch {
      // The Worker holds refused tokens in a queue and answers right ones at once, so a token GET with no reply while the public prelogin answers is a refusal.
      if (abort.signal.aborted && status === undefined && method === 'GET' && auth instanceof Uint8Array && (await answers('/v1/prelogin'))) throw new SyncAuthError();
      throw new SyncOfflineError();
    } finally {
      clearTimeout(timer);
    }
    if (status === 401) throw new SyncAuthError();
    try {
      return { status, data: JSON.parse(text) };
    } catch {
      throw new SyncHttpError(status, UNREADABLE);
    }
  }
  async function answers(path: string): Promise<boolean> {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), PROBE_MS);
    try {
      // 200 and 404 are prelogin's only real answers; a 5xx means the server is unwell, so the caller stays offline.
      const { status } = await fetchFn(new URL(path, baseUrl), { signal: abort.signal });
      return status === 200 || status === 404;
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }
  // The shape is checked here, so a wrong body is an error the caller can report, never a TypeError deep inside sync.
  const ok = ({ status, data }: { status: number; data: any }, shaped: (d: any) => boolean, expected = 200): any => {
    if (status !== expected) throw new SyncHttpError(status);
    if (!isObj(data) || !shaped(data)) throw new SyncHttpError(status, UNREADABLE);
    return data;
  };
  return {
    async prelogin() {
      const r = await call('GET', '/v1/prelogin');
      return r.status === 404 ? null : ok(r, (d) => isObj(d.kdf) && [d.kdf.memoryKiB, d.kdf.iterations, d.kdf.parallelism].every(int) && typeof d.salt === 'string' && SALT.test(d.salt) && typeof d.accountKey === 'boolean');
    },
    pull: async (token, since) =>
      ok(
        await call('GET', `/v1/records?since=${since}&limit=${PAGE}`, token),
        (d) => typeof d.header === 'string' && int(d.headerRev) && Array.isArray(d.records) && d.records.every(isObj) && int(d.latestRev) && typeof d.more === 'boolean',
      ),
    async push(token, req) {
      const r = await call('POST', '/v1/records', token, req);
      return r.status === 409
        ? ok(r, (d) => Array.isArray(d.conflicts), 409)
        : ok(r, (d) => Array.isArray(d.revs) && d.revs.every(isObj) && int(d.latestRev));
    },
    putAccount: async (auth: Uint8Array | { setupToken: string }, body: AccountCreate | AccountUpdate) =>
      ok(await call('PUT', '/v1/account', auth instanceof Uint8Array ? auth : auth.setupToken, body), (d) => int(d.headerRev)),
    async lostRequest(claimHash) {
      ok(await call('POST', '/v1/lost/request', undefined, { claimHash }), (d) => d.ok === true);
    },
    lostRelease: async (claim) => ok(await call('POST', '/v1/lost/release', undefined, { claim }), releaseShaped),
    lostStatus: async (token) =>
      ok(await call('GET', '/v1/lost/status', token), (d) => typeof d.escrow === 'boolean' && (d.pending === null || (isObj(d.pending) && (d.pending.releaseAt === null || int(d.pending.releaseAt))))),
    async lostCancel(token) {
      ok(await call('POST', '/v1/lost/cancel', token), (d) => d.ok === true);
    },
    async deleteEscrow(token) {
      ok(await call('DELETE', '/v1/escrow', token), (d) => d.ok === true);
    },
    async signinRequest(claimHash, deviceName) {
      ok(await call('POST', '/v1/signin/request', undefined, { claimHash, deviceName }), (d) => d.ok === true);
    },
    signinRelease: async (claim) => ok(await call('POST', '/v1/signin/release', undefined, { claim }), releaseShaped),
    async signinCancel(token) {
      ok(await call('POST', '/v1/signin/cancel', token), (d) => d.ok === true);
    },
  };
}

const releaseShaped = (d: any) => (d.state === 'waiting' && (d.releaseAt === null || int(d.releaseAt))) || (d.state === 'ready' && typeof d.blob === 'string');
const UNREADABLE = 'The vault server sent a reply this device could not read. Try again later.';
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const int = (v: unknown) => Number.isSafeInteger(v);
const SALT = /^[A-Za-z0-9+/]{22}==$/; // base64 of the header's 16-byte salt

// sealed is null when the ciphertext is oversize or not base64: the row can't be read, but its id must not be uploaded over.
export type PulledRow = { id: string; rev: number; sealed: Uint8Array | null };
export type Pulled = { header: string; headerRev: number; rows: PulledRow[]; skipped: number; latestRev: number };

const ciphertextOf = (c: unknown): Uint8Array | null => {
  if (typeof c !== 'string' || c.length > LIMITS.maxCiphertextChars) return null;
  try {
    return fromBase64(c);
  } catch {
    return null;
  }
};

// Every page since `since`, newest row per id, nothing written: the caller applies it all in one write or not at all.
export async function pullAll(t: Transport, token: Uint8Array, since: number): Promise<Pulled> {
  const rows = new Map<string, PulledRow>();
  let skipped = 0;
  for (let from = since; ; ) {
    const page = await t.pull(token, from);
    if (!(page.latestRev >= since)) throw new SyncRollbackError();
    let next = from;
    for (const r of page.records) {
      const revOk = Number.isSafeInteger(r.rev) && r.rev > from;
      if (revOk) next = Math.max(next, r.rev);
      if (!revOk || typeof r.id !== 'string' || !LIMITS.idPattern.test(r.id)) skipped++;
      else if (!((rows.get(r.id)?.rev ?? 0) > r.rev)) rows.set(r.id, { id: r.id, rev: r.rev, sealed: ciphertextOf(r.ciphertext) });
    }
    if (!page.more) return { header: page.header, headerRev: page.headerRev, rows: [...rows.values()], skipped, latestRev: page.latestRev };
    if (next === from) throw new SyncRollbackError(); // "more" without moving forward would loop for ever
    from = next;
  }
}
