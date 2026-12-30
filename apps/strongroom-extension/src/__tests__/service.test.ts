import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  createVault, formatAccountKey, fromBase64, headerToJson, KDF_FLOOR, loadPublicSuffixList, oldPasswordId, openEscrow, openSignin, parseEmailCode, parseRecoveryKey, parseTotp, randomBytes,
  readEntries, recoveryLoginToken, rotateRecoveryKey, SIGN_UP_NOTE, signInWithPassword, signInWithRecovery, SyncAuthError, toBase64, tokenHash, totpState, unlockWithRecovery, writeEntries,
} from 'strongroom-core';
import type { Header, RecordStore, StoredRecord, SyncReport, TotpState } from 'strongroom-core';
import { COMMON_PASSWORDS } from '../common-passwords.ts';
import { createService } from '../service.ts';
import type { Ctx, Deps, Detail, EmailRecoveryStatus, Fingerprint, FingerprintStatus, ImportPreview, KV, PasswordCheck, Pending, Row, Status, SyncStatus } from '../service.ts';
import { createLocalStore, localKv } from '../storage.ts';
import { createDeviceVault } from '../device-vault.ts';
import type { DeviceVault, KeyStore } from '../device-vault.ts';
import { fakeChrome, loginEntry, newWorld, PHONE_PASSWORD, useChrome } from './sync-world.ts';
import type { World } from './sync-world.ts';

const android = '../../../strongroom/modules/strongroom-vault/android/src';
loadPublicSuffixList(readFileSync(new URL(`${android}/main/resources/public_suffix_list.dat`, import.meta.url), 'utf8'));
const redacted = readFileSync(new URL(`${android}/test/resources/google-export-redacted.csv`, import.meta.url), 'utf8');

class MemoryStore implements RecordStore {
  header: Header | null = null;
  records = new Map<string, Uint8Array>();
  async getHeader() { return this.header; }
  async getRecords(): Promise<StoredRecord[]> { return [...this.records].map(([id, sealed]) => ({ id, sealed })); }
  async commit(change: { header?: Header; records?: StoredRecord[] }) {
    if (change.header) this.header = change.header;
    for (const r of change.records ?? []) this.records.set(r.id, r.sealed);
  }
}

const memoryKv = (): KV & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return { data, get: async (k) => data.get(k), set: async (k, v) => void data.set(k, v), remove: async (k) => void data.delete(k) };
};

const PASSWORD = 'a long master password';
// Test-only values, built from parts so secret scanners do not flag fixtures.
const PW1 = ['pw', '1'].join('-');
const PW2 = ['pw', '2'].join('-');
const LOW = { kdf: { memoryKiB: 1024, iterations: 1, parallelism: 1 }, floor: { memoryKiB: 8, iterations: 1, parallelism: 1 } };

// A real DeviceVault over in-memory storage, the same shape as `extension()`'s further down: no own crypto, just fake KV and KeyStore.
function deviceVault(): DeviceVault {
  let key: CryptoKey | undefined;
  const keys: KeyStore = { get: async () => (key ??= await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])), put: async (k) => void (key = k) };
  return createDeviceVault(memoryKv(), keys);
}

function setup(device?: DeviceVault, fingerprint?: Fingerprint, extra: Partial<Deps> = {}) {
  const store = new MemoryStore();
  const session = memoryKv();
  const settings = memoryKv();
  const clock = { t: 1_000_000 };
  const timer = { resets: 0 };
  const service = createService({ store, session, settings, now: () => clock.t, resetAutoLock: () => timer.resets++, device, fingerprint, ...LOW, ...extra });
  const call = <T>(req: object, ctx?: Ctx) => service.handle(req as never, ctx) as Promise<T>;
  return { store, session, settings, clock, timer, service, call };
}

async function unlocked(device?: DeviceVault, fingerprint?: Fingerprint) {
  const s = setup(device, fingerprint);
  await s.call({ type: 'setup', password: PASSWORD });
  return s;
}

const page = (url: string, tabId = 1): Ctx => ({ url, tabId });
/** What a save card shows, without the id that names its sign-in. */
const card = (p: unknown) => {
  const { id, ...rest } = p as Pending;
  assert.equal(typeof id, 'string');
  return rest;
};
const login = (over: object = {}) => ({ name: 'Bank', username: 'me', password: PW1, websites: 'https://login.bank.com/signin', note: '', ...over });
const add = <T = { id: string }>(s: { call<R>(req: object, ctx?: Ctx): Promise<R> }, over: object = {}) => s.call<T>({ type: 'save', id: null, login: login(over) });
const TOTP = 'otpauth://totp/Bank:me?secret=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA&issuer=Bank';
const totpCsv = `name,url,username,password,note,type,holder,number,exp_month,exp_year,cvc,app_domain,totp\nBank,https://login.bank.com,me,${PW1},,login,,,,,,,${TOTP}\n`;
async function addWithCode(s: { call<R>(req: object, ctx?: Ctx): Promise<R> }): Promise<string> {
  await s.call({ type: 'import', csv: totpCsv, commit: true });
  return (await s.call<{ rows: Row[] }>({ type: 'list' })).rows[0]!.id;
}
const codeAt = (at: number): TotpState => totpState(parseTotp(TOTP)!, Math.floor(at / 1000));

test('a new profile has no vault; setup creates one, unlocks it and holds the recovery key until it is confirmed', async () => {
  const { call } = setup();
  assert.equal((await call<Status>({ type: 'status' })).state, 'no-vault');
  await call({ type: 'setup', password: PASSWORD });
  const status = await call<Status>({ type: 'status' });
  assert.equal(status.state, 'unlocked');
  assert.match(status.recoveryKey ?? '', /^([A-Z2-7]{4}-){7}[A-Z2-7]{4}$/);
});

test('a device-level saveKeys failure does not abort the unlock: the session is still genuinely usable', async () => {
  const device: DeviceVault = {
    saveKeys: async () => { throw new Error('IndexedDB is unavailable'); },
    loadKeys: async () => null,
    clearKeys: async () => {},
    mode: async () => 'none',
    protect: async () => {},
    unprotect: async () => {},
    saveAccountKey: async () => {},
    loadAccountKey: async () => null,
  };
  const s = setup(device);
  await s.call({ type: 'setup', password: PASSWORD });
  assert.equal((await s.call<Status>({ type: 'status' })).state, 'unlocked');
  assert.ok(await add(s));
});

test('setup refuses a master password shorter than 12 characters', async () => {
  const { call } = setup();
  await assert.rejects(call({ type: 'setup', password: 'too short' }), /12 characters/);
  assert.equal((await call<Status>({ type: 'status' })).state, 'no-vault');
});

test('the recovery key is held until the owner types back its first group', async () => {
  const { call } = await unlocked();
  const key = (await call<Status>({ type: 'status' })).recoveryKey!;
  await assert.rejects(call({ type: 'confirmRecovery', group: 'ZZZZ' }), /doesn't match/);
  assert.equal((await call<Status>({ type: 'status' })).recoveryKey, key);
  await call({ type: 'confirmRecovery', group: key.slice(0, 4).toLowerCase() });
  assert.equal((await call<Status>({ type: 'status' })).recoveryKey, null);
});

test('lock then unlock; a wrong master password says so and stays locked', async () => {
  const { call } = await unlocked();
  await call({ type: 'lock' });
  assert.equal((await call<Status>({ type: 'status' })).state, 'locked');
  await assert.rejects(call({ type: 'unlock', password: 'the wrong password' }), /isn't right/);
  assert.equal((await call<Status>({ type: 'status' })).state, 'locked');
  await call({ type: 'unlock', password: PASSWORD });
  assert.equal((await call<Status>({ type: 'status' })).state, 'unlocked');
});

test('the recovery key sets a new master password and unlocks', async () => {
  const s = await unlocked();
  const key = (await s.call<Status>({ type: 'status' })).recoveryKey!;
  await s.call({ type: 'lock' });
  await assert.rejects(s.call({ type: 'recover', recoveryKey: 'AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA', password: 'a brand new password' }), /recovery key/);
  await s.call({ type: 'recover', recoveryKey: key, password: 'a brand new password' });
  await s.call({ type: 'lock' });
  await assert.rejects(s.call({ type: 'unlock', password: PASSWORD }), /isn't right/);
  await s.call({ type: 'unlock', password: 'a brand new password' });
});

test('save, list and get: the list never carries a password, get does', async () => {
  const s = await unlocked();
  const { id } = await add(s);
  const { rows } = await s.call<{ rows: Row[] }>({ type: 'list' });
  assert.deepEqual(rows, [{ id, name: 'Bank', username: 'me', sites: ['login.bank.com'], apps: 0, flagged: false, totp: false }]);
  assert.ok(!JSON.stringify(rows).includes(PW1));
  const detail = await s.call<Detail>({ type: 'get', id });
  assert.equal(detail.password, PW1);
  assert.equal(detail.websites, 'https://login.bank.com');
});

test('editing keeps the id and the app links; removing leaves a tombstone, not a hole', async () => {
  const s = await unlocked();
  const preview = await s.call<ImportPreview>({ type: 'import', csv: redacted, commit: true });
  assert.ok(preview.added > 0);
  const { rows } = await s.call<{ rows: Row[] }>({ type: 'list' });
  const app = rows.find((r) => r.apps > 0)!;
  await s.call({ type: 'save', id: app.id, login: login({ name: 'Renamed', websites: '' }) });
  const after = (await s.call<{ rows: Row[] }>({ type: 'list' })).rows.find((r) => r.id === app.id)!;
  assert.deepEqual([after.name, after.apps], ['Renamed', app.apps]);
  await s.call({ type: 'remove', id: app.id });
  assert.ok(!(await s.call<{ rows: Row[] }>({ type: 'list' })).rows.some((r) => r.id === app.id));
  assert.ok(s.store.records.has(app.id));
});

test('editing a login keeps its authenticator code', async () => {
  const s = await unlocked();
  const totp = 'otpauth://totp/Bank:me?secret=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA&issuer=Bank';
  const csv = 'name,url,username,password,note,type,holder,number,exp_month,exp_year,cvc,app_domain,totp\n'
    + `Bank,https://login.bank.com,me,${PW1},,login,,,,,,,${totp}\n`;
  await s.call({ type: 'import', csv, commit: true });
  const id = (await s.call<{ rows: Row[] }>({ type: 'list' })).rows.find((r) => r.name === 'Bank')!.id;
  await s.call({ type: 'save', id, login: login({ password: PW2 }) });
  const key = fromBase64(s.session.data.get('vaultKey')!);
  const saved = (await readEntries(s.store, key)).items.find((item) => item.id === id)!.entry;
  assert.equal(saved.type, 'login');
  assert.equal(saved.type === 'login' && saved.totp, totp);
  assert.equal(saved.type === 'login' && saved.password, PW2);
});

test('removing a code keeps the login and its password, and clears the code state', async () => {
  const s = await unlocked();
  const id = await addWithCode(s);
  await s.call({ type: 'removeTotp', id });
  const detail = await s.call<Detail>({ type: 'get', id });
  assert.deepEqual([detail.name, detail.username, detail.password, detail.code], ['Bank', 'me', PW1, null]);
  assert.equal((await s.call<{ rows: Row[] }>({ type: 'list' })).rows.find((r) => r.id === id)!.totp, false);
  await assert.rejects(s.call({ type: 'removeTotp', id: 'no-such-id' }), /no longer exists/);
});

test('save asks for a name and a valid website instead of storing junk', async () => {
  const s = await unlocked();
  await assert.rejects(add(s, { name: ' ', websites: '' }), /name/i);
  await assert.rejects(add(s, { websites: 'not a url' }), /website address/);
});

test('a blank name falls back to the site', async () => {
  const s = await unlocked();
  await add(s, { name: '', websites: 'https://www.example.co.uk/login' });
  assert.equal((await s.call<{ rows: Row[] }>({ type: 'list' })).rows[0].name, 'example.co.uk');
});

test('import previews without writing, then commits every login in one go', async () => {
  const s = await unlocked();
  const preview = await s.call<ImportPreview>({ type: 'import', csv: redacted, commit: false });
  assert.deepEqual([preview.added, preview.merged, preview.flagged], [8, 1, 2]);
  assert.equal(s.store.records.size, 0);
  await s.call({ type: 'import', csv: redacted, commit: true });
  assert.equal(s.store.records.size, 8);
  assert.equal((await s.call<{ rows: Row[] }>({ type: 'list' })).rows.filter((r) => r.flagged).length, 2);
});

test('a file that is not a Google export is refused with the importer message', async () => {
  const s = await unlocked();
  await assert.rejects(s.call({ type: 'import', csv: 'a,b\n1,2', commit: true }), /isn't a Google Passwords export/);
  assert.equal(s.store.records.size, 0);
});

test('a web page may only ask for matching logins, fills and captures; everything else is refused', async () => {
  const s = await unlocked();
  const { id } = await add(s);
  const ctx = page('https://login.bank.com/');
  for (const req of [{ type: 'list' }, { type: 'get', id }, { type: 'unlock', password: PASSWORD }, { type: 'lock' }, { type: 'status' },
    { type: 'save', id: null, login: login() }, { type: 'remove', id }, { type: 'import', csv: redacted, commit: true },
    { type: 'pending', tabId: 1 }, { type: 'resolvePending', tabId: 1, action: 'save' }, { type: 'confirmRecovery', group: 'AAAA' }]) {
    await assert.rejects(s.call(req, ctx), /isn't allowed/, req.type);
  }
  assert.ok(await s.call({ type: 'candidates' }, ctx));
});

test('export refuses a wrong master password', async () => {
  const s = await unlocked();
  await add(s);
  await assert.rejects(s.call({ type: 'export', password: 'not the master password' }), /isn't right/);
});

test('export refuses while locked', async () => {
  const s = await unlocked();
  await add(s);
  await s.call({ type: 'lock' });
  await assert.rejects(s.call({ type: 'export', password: PASSWORD }), /locked/);
});

test('export returns one row per site and counts logins without a website', async () => {
  const s = await unlocked();
  await add(s);
  await add(s, { name: 'Wifi', websites: '', password: PW2, note: 'router' });
  const out = await s.call<{ csv: string; rows: number; leftOut: number }>({ type: 'export', password: PASSWORD });
  assert.deepEqual([out.rows, out.leftOut], [1, 1]);
  const lines = out.csv.trim().split(/\r?\n/);
  assert.equal(lines[0], 'name,url,username,password,note');
  assert.equal(lines.length, 2);
  assert.match(lines[1], /login\.bank\.com/);
  assert.ok(!out.csv.includes(PW2));
});

test('export from a page context is refused, even for the right password', async () => {
  const s = await unlocked();
  await add(s);
  await assert.rejects(s.call({ type: 'export', password: PASSWORD }, page('https://login.bank.com/')), /isn't allowed/);
});

test('candidates are the logins saved for this site, never a lookalike or an http copy of an https login', async () => {
  const s = await unlocked();
  const { id } = await add(s);
  await add(s, { name: 'Other', websites: 'https://other.org' });
  const names = async (url: string) => (await s.call<{ rows: Row[] }>({ type: 'candidates' }, page(url))).rows.map((r) => r.name);
  assert.deepEqual(await names('https://www.bank.com/'), ['Bank']);
  assert.deepEqual(await names('https://bank.com.evil.io/'), []);
  assert.deepEqual(await names('https://bank-com.example/'), []);
  assert.deepEqual(await names('http://login.bank.com/'), []);
  assert.deepEqual(await names('chrome://settings'), []);
  assert.ok(id);
});

test('while locked a page learns only that the vault is locked', async () => {
  const s = await unlocked();
  await add(s);
  await s.call({ type: 'lock' });
  assert.deepEqual(await s.call({ type: 'candidates' }, page('https://login.bank.com/')), { locked: true, rows: [] });
});

test('fill returns the credentials only for a login saved for the page the request came from', async () => {
  const s = await unlocked();
  const { id } = await add(s);
  assert.deepEqual(await s.call({ type: 'fill', id }, page('https://login.bank.com/')), { username: 'me', password: PW1, code: null });
  await assert.rejects(s.call({ type: 'fill', id }, page('https://bank.com.evil.io/')), /isn't saved for this website/);
  await assert.rejects(s.call({ type: 'fill', id }, page('http://login.bank.com/')), /isn't saved for this website/);
  await assert.rejects(s.call({ type: 'fill', id: 'no-such-id' }, page('https://login.bank.com/')), /isn't saved for this website/);
  await assert.rejects(s.call({ type: 'fill', id }), /isn't allowed/);
});

test('fill never answers while locked', async () => {
  const s = await unlocked();
  const { id } = await add(s);
  await s.call({ type: 'lock' });
  await assert.rejects(s.call({ type: 'fill', id }, page('https://login.bank.com/')), /locked/i);
});

test('fill is refused unless it comes from the page itself, so the popup cannot fill a page that changed since it looked', async () => {
  const s = await unlocked();
  const { id } = await add(s);
  await assert.rejects(s.call({ type: 'fill', id, page: page('https://login.bank.com/') }), /isn't allowed/);
});

test('without a DeviceVault, a page-side fill still needs an unlocked session (existing behavior unchanged)', async () => {
  const s = await unlocked();
  const { id } = await add(s);
  await s.call({ type: 'lock' });
  await assert.rejects(s.call({ type: 'fill', id }, page('https://login.bank.com/')), /locked/i);
});

test('after unlock, a fill works once the session is cleared: the device-held keys answer it', async () => {
  const s = await unlocked(deviceVault());
  const { id } = await add(s);
  await s.call({ type: 'lock' });
  assert.deepEqual(await s.call({ type: 'fill', id }, page('https://login.bank.com/')), { username: 'me', password: PW1, code: null });
});

test('a manual lock ends fills; the non-manual (auto-lock) request does not, though status still says locked', async () => {
  const s = await unlocked(deviceVault());
  const { id } = await add(s);
  await s.call({ type: 'lock' });
  assert.equal((await s.call<Status>({ type: 'status' })).state, 'locked');
  assert.deepEqual(await s.call({ type: 'fill', id }, page('https://login.bank.com/')), { username: 'me', password: PW1, code: null });

  await s.call({ type: 'lock', manual: true });
  assert.equal((await s.call<Status>({ type: 'status' })).state, 'locked');
  await assert.rejects(s.call({ type: 'fill', id }, page('https://login.bank.com/')), /locked/i);
});

test('get returns a login\'s current code state, never the stored otpauth URI or secret', async () => {
  const s = await unlocked();
  const id = await addWithCode(s);
  const detail = await s.call<Detail>({ type: 'get', id });
  assert.deepEqual(detail.code, codeAt(s.clock.t));
  assert.ok(!JSON.stringify(detail).includes('otpauth'));
  assert.ok(!JSON.stringify(detail).includes('GEZDGNBV'));
});

test('fill includes the code state and re-derives it at call time', async () => {
  const s = await unlocked();
  const id = await addWithCode(s);
  const first = await s.call<{ username: string; password: string; code: TotpState | null }>({ type: 'fill', id }, page('https://login.bank.com/'));
  assert.deepEqual([first.username, first.password, first.code], ['me', PW1, codeAt(s.clock.t)]);
  assert.ok(!JSON.stringify(first).includes('otpauth'));
  s.clock.t += 1_000;
  const second = await s.call<{ code: TotpState | null }>({ type: 'fill', id }, page('https://login.bank.com/'));
  assert.deepEqual(second.code, codeAt(s.clock.t));
  assert.equal(second.code!.secondsLeft, first.code!.secondsLeft - 1);
});

test('totpCode is gated exactly like fill: page context, matching site, and the same locked policy', async () => {
  const s = await unlocked(deviceVault());
  const id = await addWithCode(s);
  assert.deepEqual(await s.call<TotpState | null>({ type: 'totpCode', id }, page('https://login.bank.com/')), codeAt(s.clock.t));
  await assert.rejects(s.call({ type: 'totpCode', id }, page('https://bank.com.evil.io/')), /isn't saved for this website/);
  await assert.rejects(s.call({ type: 'totpCode', id }), /isn't allowed/);
  await assert.rejects(s.call({ type: 'totpCode', id, page: page('https://login.bank.com/') }), /isn't allowed/);
  await s.call({ type: 'lock' });
  assert.deepEqual(await s.call<TotpState | null>({ type: 'totpCode', id }, page('https://login.bank.com/')), codeAt(s.clock.t));
  await s.call({ type: 'lock', manual: true });
  await assert.rejects(s.call({ type: 'totpCode', id }, page('https://login.bank.com/')), /locked/i);
});

test('a login without a code has no code state, and a lookalike never reaches the wrong one', async () => {
  const s = await unlocked();
  const { id } = await add(s, { name: 'Other', websites: 'https://other.org' });
  assert.equal((await s.call<Detail>({ type: 'get', id })).code, null);
  assert.equal(await s.call<TotpState | null>({ type: 'totpCode', id }, page('https://other.org/')), null);
});

test('candidates work from device keys with the popup locked, and a lookalike host is still refused', async () => {
  const s = await unlocked(deviceVault());
  const { id } = await add(s);
  await s.call({ type: 'lock' });
  const found = await s.call<{ locked: boolean; rows: Row[] }>({ type: 'candidates' }, page('https://login.bank.com/'));
  assert.deepEqual([found.locked, found.rows.map((r) => r.id)], [false, [id]]);
  await assert.rejects(s.call({ type: 'fill', id }, page('https://bank.com.evil.io/')), /isn't saved for this website/);
});

test('a page cannot reach export, get, list or save even while device keys answer fill, locked or not', async () => {
  const s = await unlocked(deviceVault());
  const { id } = await add(s);
  await s.call({ type: 'lock' });
  const ctx = page('https://login.bank.com/');
  for (const req of [{ type: 'export', password: PASSWORD }, { type: 'get', id }, { type: 'list' }, { type: 'save', id: null, login: login() }]) {
    await assert.rejects(s.call(req, ctx), /isn't allowed/, req.type);
  }
});

test('the recovery key is shown only while the vault is unlocked', async () => {
  const s = await unlocked();
  await s.call({ type: 'lock' });
  assert.equal((await s.call<Status>({ type: 'status' })).recoveryKey, null);
  await assert.rejects(s.call({ type: 'confirmRecovery', group: 'AAAA' }), /locked/i);
  await s.call({ type: 'unlock', password: PASSWORD });
  assert.ok((await s.call<Status>({ type: 'status' })).recoveryKey);
});

test('a master password that is one repeated character or a straight run is refused', async () => {
  for (const password of ['aaaaaaaaaaaa', '000000000000', 'abcdefghijkl', 'mnopqrstuvwx', 'zyxwvutsrqpo']) {
    await assert.rejects(setup().call({ type: 'setup', password }), /too common/, password);
  }
  await setup().call({ type: 'setup', password: 'abcdefghijkm' });
});

test('a captured sign-in for a new site is offered as a new login and saved on request', async () => {
  const s = await unlocked();
  await s.call({ type: 'capture', username: 'ann', password: 'secret-1' }, page('https://shop.example.com/login', 7));
  const pending = await s.call<Pending>({ type: 'pending', tabId: 7 });
  assert.deepEqual(card(pending), { intent: 'new', host: 'shop.example.com', username: 'ann', name: null, locked: false });
  assert.ok(!JSON.stringify(pending).includes('secret-1'));
  await s.call({ type: 'resolvePending', tabId: 7, action: 'save' });
  assert.equal(await s.call({ type: 'pending', tabId: 7 }), null);
  const { rows } = await s.call<{ rows: Row[] }>({ type: 'list' });
  assert.deepEqual(rows.map((r) => [r.name, r.username, r.sites]), [['example.com', 'ann', ['shop.example.com']]]);
  const detail = await s.call<Detail>({ type: 'get', id: rows[0].id });
  assert.equal(detail.password, 'secret-1');
});

test('a changed password for a saved username is offered as an update; the same password is not offered at all', async () => {
  const s = await unlocked();
  const { id } = await add(s);
  const at = page('https://login.bank.com/', 3);
  await s.call({ type: 'capture', username: 'me', password: PW1 }, at);
  assert.equal(await s.call({ type: 'pending', tabId: 3 }), null);
  await s.call({ type: 'capture', username: 'ME', password: PW2 }, at);
  assert.deepEqual(card(await s.call<Pending>({ type: 'pending', tabId: 3 })), { intent: 'update', host: 'login.bank.com', username: 'ME', name: 'Bank', locked: false });
  await s.call({ type: 'resolvePending', tabId: 3, action: 'save' });
  assert.equal((await s.call<Detail>({ type: 'get', id })).password, PW2);
  assert.equal((await s.call<{ rows: Row[] }>({ type: 'list' })).rows.length, 1);
});

// Email-first sites show no username beside the password, so two accounts there are both saved without one. As the phone's Saves.apply.
test('a sign-in without a username never replaces the password of another login of that site', async () => {
  const s = await unlocked();
  const { id } = await add(s, { username: '' });
  await add(s, { password: 'made-up-3' });
  const at = page('https://login.bank.com/', 3);
  for (const username of ['', ' ']) {
    await s.call({ type: 'capture', username, password: PW2 }, at);
    assert.equal((await s.call<Pending>({ type: 'pending', tabId: 3 })).intent, 'new');
  }
  await s.call({ type: 'resolvePending', tabId: 3, action: 'save' });
  assert.equal((await s.call<Detail>({ type: 'get', id })).password, PW1);
  assert.equal((await s.call<{ rows: Row[] }>({ type: 'list' })).rows.length, 3);
  // Any login of the site that has the password already leaves nothing to save.
  for (const password of [PW1, PW2, 'made-up-3']) {
    await s.call({ type: 'capture', username: '', password }, at);
    assert.equal(await s.call({ type: 'pending', tabId: 3 }), null);
  }
});

test('a login saved without a username takes it from the next sign-in with the same password', async () => {
  const s = await unlocked();
  const { id } = await add(s, { username: '', note: `${SIGN_UP_NOTE}\nmine` });
  await add(s, { username: '', websites: 'https://other.example' });
  const at = page('https://login.bank.com/', 3);
  await s.call({ type: 'capture', username: 'ann', password: PW1 }, at);
  assert.deepEqual(card(await s.call<Pending>({ type: 'pending', tabId: 3 })), { intent: 'new', host: 'login.bank.com', username: 'ann', name: null, locked: false });
  await s.call({ type: 'resolvePending', tabId: 3, action: 'save' });
  const saved = await s.call<Detail>({ type: 'get', id });
  assert.deepEqual([saved.username, saved.note, saved.password], ['ann', 'mine', PW1]);
  assert.equal((await s.call<{ rows: Row[] }>({ type: 'list' })).rows.length, 2);
});

// What the phone's guided fix leaves until the site took the new password: the login with the new one, and the old one kept as a login of its own.
const OLD = ['made', 'up', 'old'].join('-');
async function beingFixed(extra: { sites?: { https: boolean; host: string }[]; name?: string } = {}) {
  const s = await unlocked();
  const { id } = await add(s, { password: PW1 });
  const key = fromBase64(s.session.data.get('vaultKey')!);
  const oldId = oldPasswordId(key)(id);
  const entry = { type: 'login' as const, name: extra.name ?? 'Bank (old password)', username: 'me', password: OLD, sites: extra.sites ?? [], apps: [], note: '', updatedAt: 1 };
  await writeEntries(s.store, key, [{ id: oldId, entry }]);
  return { ...s, id, oldId };
}

test('signing in with the old password while the new one waits for the site is never offered as an update', async () => {
  const s = await beingFixed();
  const at = page('https://login.bank.com/', 3);
  await s.call({ type: 'capture', username: 'me', password: OLD }, at);
  assert.equal(await s.call({ type: 'pending', tabId: 3 }), null);
  // Captured, then saved without the card being asked for first.
  await s.call({ type: 'capture', username: 'me', password: OLD }, at);
  await s.call({ type: 'resolvePending', tabId: 3, action: 'save' });
  assert.equal((await s.call<Detail>({ type: 'get', id: s.id })).password, PW1);
  // Any other password is still an update, of the login and not of the kept one.
  await s.call({ type: 'capture', username: 'me', password: PW2 }, at);
  assert.equal((await s.call<Pending>({ type: 'pending', tabId: 3 })).intent, 'update');
  await s.call({ type: 'resolvePending', tabId: 3, action: 'save' });
  assert.equal((await s.call<Detail>({ type: 'get', id: s.id })).password, PW2);
  assert.equal((await s.call<Detail>({ type: 'get', id: s.oldId })).password, OLD);
});

test('a change form that takes the new password is recognised by the old one typed in it', async () => {
  const s = await beingFixed();
  const at = page('https://login.bank.com/change', 4);
  await s.call({ type: 'capture', username: '', password: PW1, change: true, current: OLD }, at);
  assert.equal(await s.call({ type: 'pending', tabId: 4 }), null, 'the login holds it already');
  await s.call({ type: 'capture', username: '', password: PW2, change: true, current: OLD }, at);
  assert.equal((await s.call<Pending>({ type: 'pending', tabId: 4 })).intent, 'update');
});

test('a kept old password is never offered or updated, even when an older version tied it to the site', async () => {
  const s = await beingFixed({ sites: [{ https: true, host: 'login.bank.com' }], name: 'Bank' });
  const at = page('https://login.bank.com/', 5);
  const { rows } = await s.call<{ rows: Row[] }>({ type: 'candidates' }, at);
  assert.deepEqual(rows.map((r) => r.id), [s.id]);
  await assert.rejects(s.call({ type: 'fill', id: s.oldId }, at), /isn't saved for this website/);
  await assert.rejects(s.call({ type: 'totpCode', id: s.oldId }, at), /isn't saved for this website/);
  await s.call({ type: 'capture', username: 'me', password: PW2 }, at);
  await s.call({ type: 'resolvePending', tabId: 5, action: 'save' });
  assert.equal((await s.call<Detail>({ type: 'get', id: s.id })).password, PW2);
  assert.equal((await s.call<Detail>({ type: 'get', id: s.oldId })).password, OLD);
});

test('a kept old password says so in the list and on its own page, whatever it is called', async () => {
  const s = await beingFixed({ name: 'Bank' });
  const { rows } = await s.call<{ rows: Row[] }>({ type: 'list' });
  assert.deepEqual(rows.map((r) => [r.id, r.name]), [[s.id, 'Bank'], [s.oldId, 'Bank (old password)']]);
  assert.equal((await s.call<Detail>({ type: 'get', id: s.oldId })).name, 'Bank (old password)');
});

test('Password check leaves a kept old password out, as the phone does', async () => {
  const s = await beingFixed();
  await add(s, { name: 'Shop', websites: 'https://shop.example.com', password: OLD });
  const r = await s.call<PasswordCheck>({ type: 'passwordCheck' });
  assert.deepEqual([r.checked, r.reused], [2, 0]);
  await s.call({ type: 'remove', id: s.id });
  assert.deepEqual((({ checked, reused }) => [checked, reused])(await s.call<PasswordCheck>({ type: 'passwordCheck' })), [2, 2], 'with its login gone it is an ordinary login');
});

test('dismissing a pending save forgets it; captures with no password or on non-web pages are ignored', async () => {
  const s = await unlocked();
  await s.call({ type: 'capture', username: 'ann', password: 'x' }, page('https://shop.example.com/', 4));
  await s.call({ type: 'resolvePending', tabId: 4, action: 'dismiss' });
  assert.equal(await s.call({ type: 'pending', tabId: 4 }), null);
  await s.call({ type: 'capture', username: 'ann', password: '' }, page('https://shop.example.com/', 5));
  await s.call({ type: 'capture', username: 'ann', password: 'x' }, page('file:///tmp/login.html', 6));
  assert.equal(await s.call({ type: 'pending', tabId: 5 }), null);
  assert.equal(await s.call({ type: 'pending', tabId: 6 }), null);
});

// The page script fills a password it made only after this answer, so one that is kept nowhere is never used.
test('a capture says whether it is held, and a page is told when there is no vault to save into', async () => {
  const s = await unlocked();
  const at = page('https://shop.example.com/', 7);
  assert.equal(await s.call({ type: 'capture', username: '', password: 'made-up-1' }, at), true);
  assert.equal(await s.call({ type: 'capture', username: '', password: '' }, at), null);
  assert.equal(await s.call({ type: 'capture', username: '', password: 'x'.repeat(5000) }, at), null);
  await s.call({ type: 'lock', manual: true });
  assert.deepEqual(await s.call({ type: 'candidates' }, at), { locked: true, rows: [] });
  assert.equal(await s.call({ type: 'capture', username: '', password: 'made-up-1' }, at), true);
  assert.deepEqual(await setup().call({ type: 'candidates' }, at), { locked: true, rows: [], noVault: true });
});

// The last check, whatever the page script made of the form: a username is shown in lists and on the save card.
test('a username that is the password itself is never kept or shown', async () => {
  const s = await unlocked();
  const at = page('https://shop.example.com/', 7);
  for (const c of [{ username: PW2, password: PW2 }, { username: ` ${PW2}`, password: PW2 }, { username: PW1, password: PW2, change: true, current: PW1 }]) {
    await s.call({ type: 'capture', ...c }, at);
    assert.equal((await s.call<Pending>({ type: 'pending', tabId: 7 })).username, '');
  }
  await s.call({ type: 'resolvePending', tabId: 7, action: 'save' });
  assert.deepEqual((await s.call<{ rows: Row[] }>({ type: 'list' })).rows.map((r) => r.username), ['']);
});

test('an oversized capture is ignored, so a page cannot fill the session store', async () => {
  const s = await unlocked();
  await s.call({ type: 'capture', username: 'a'.repeat(2000), password: 'x' }, page('https://shop.example.com/', 11));
  await s.call({ type: 'capture', username: 'ann', password: 'x'.repeat(5000) }, page('https://shop.example.com/', 12));
  assert.equal(await s.call({ type: 'pending', tabId: 11 }), null);
  assert.equal(await s.call({ type: 'pending', tabId: 12 }), null);
});

// The owner's rule of 2026-12-29: 30 minutes, it was five.
test('a capture made while locked waits for the unlock, but expires after thirty minutes', async () => {
  const s = await unlocked();
  await s.call({ type: 'lock' });
  await s.call({ type: 'capture', username: 'ann', password: 'secret-1' }, page('https://shop.example.com/', 8));
  assert.deepEqual(card(await s.call<Pending>({ type: 'pending', tabId: 8 })), { intent: null, host: 'shop.example.com', username: 'ann', name: null, locked: true });
  await assert.rejects(s.call({ type: 'resolvePending', tabId: 8, action: 'save' }), /locked/i);
  await s.call({ type: 'unlock', password: PASSWORD });
  s.clock.t += 30 * 60_000;
  assert.equal((await s.call<Pending>({ type: 'pending', tabId: 8 })).intent, 'new');
  s.clock.t += 1;
  assert.equal(await s.call({ type: 'pending', tabId: 8 }), null);
  await assert.rejects(s.call({ type: 'resolvePending', tabId: 8, action: 'save' }), /no longer waiting/);
});

test('an expired capture is wiped from memory, not only hidden, and says when nothing waits any more', async () => {
  const s = await unlocked();
  const held = () => [...s.session.data.values()].join();
  await s.call({ type: 'capture', username: 'ann', password: 'secret-1' }, page('https://shop.example.com/', 8));
  s.clock.t += 20 * 60_000;
  await s.call({ type: 'capture', username: 'bea', password: 'secret-2' }, page('https://shop.example.com/', 9));
  assert.equal(await s.call({ type: 'forgetExpired' }), true);
  assert.match(held(), /secret-1/);
  s.clock.t += 10 * 60_000 + 1;
  assert.equal(await s.call({ type: 'forgetExpired' }), true);
  assert.doesNotMatch(held(), /secret-1/);
  assert.match(held(), /secret-2/);
  s.clock.t += 20 * 60_000;
  assert.equal(await s.call({ type: 'forgetExpired' }), false);
  assert.doesNotMatch(held(), /secret/);
  await assert.rejects(s.call({ type: 'forgetExpired' }, page('https://shop.example.com/', 9)), /isn't allowed/);
});

// The owner's rule of 2026-12-29: the automatic lock used to wipe a sign-up that was waiting to be saved.
test('an automatic lock keeps a waiting sign-in, in session memory only, and says nothing about the vault until the unlock', async () => {
  const s = await unlocked(deviceVault());
  await add(s, { websites: 'https://shop.example.com', username: 'ann' });
  await s.call({ type: 'capture', username: 'ann', password: 'secret-1' }, page('https://shop.example.com/', 9));
  await s.call({ type: 'lock' });
  assert.ok(![...s.session.data.keys()].includes('vaultKey'));
  // Not a word on the login that is there: the card reads the same for a site with none. add says only that the popup may offer Save.
  assert.deepEqual(card(await s.call({ type: 'pending', tabId: 9 })), { intent: null, host: 'shop.example.com', username: 'ann', name: null, locked: true, add: true });
  await s.call({ type: 'capture', username: 'ann', password: 'secret-1' }, page('https://empty.example.org/', 10));
  assert.deepEqual(card(await s.call({ type: 'pending', tabId: 10 })), { intent: null, host: 'empty.example.org', username: 'ann', name: null, locked: true, add: true });
  await assert.rejects(s.call({ type: 'resolvePending', tabId: 9, action: 'save' }), /locked/i);
  assert.ok(![...s.settings.data.values()].some((v) => v.includes('secret-1')), 'never in storage that outlives the browser');
  await s.call({ type: 'unlock', password: PASSWORD });
  assert.equal((await s.call<Pending>({ type: 'pending', tabId: 9 })).intent, 'update');
});

// A suggestion taken on a change form can be in the vault already, as the phone keeps it: a login of its own with the new password and no username.
// The current password typed in the form comes first, so the owner's click updates the real login.
test('a change form without a username updates the login that has the current password, also when the new one is saved already', async () => {
  const s = await unlocked();
  const { id } = await add(s, { username: 'sam' });
  await add(s, { username: 'bea', password: 'made-up-bea' });
  await add(s, { username: '', password: PW2, note: SIGN_UP_NOTE });
  const at = page('https://login.bank.com/change', 6);
  await s.call({ type: 'capture', username: '', password: PW2, change: true, current: PW1 }, at);
  assert.deepEqual(card(await s.call<Pending>({ type: 'pending', tabId: 6 })), { intent: 'update', host: 'login.bank.com', username: 'sam', name: 'Bank', locked: false });
  assert.equal((await s.call<Detail>({ type: 'get', id })).password, PW1, 'only the click changes it');
  await s.call({ type: 'resolvePending', tabId: 6, action: 'save' });
  assert.equal((await s.call<Detail>({ type: 'get', id })).password, PW2);
  // A current password that two of them have names neither.
  await add(s, { username: 'twin', password: PW2 });
  await s.call({ type: 'capture', username: '', password: 'made-up-4', change: true, current: PW2 }, at);
  assert.equal((await s.call<Pending>({ type: 'pending', tabId: 6 })).intent, 'new');
});

// The confirmation email: a suggested password is taken, and then the person signs in to webmail in the same tab. There was one place per tab.
const WAITING = ['made', 'up', 'suggested'].join('-');
const take = (s: Tester, tabId = 31, password = WAITING) => s.call({ type: 'capture', username: '', password, suggested: true }, page('https://shop.example.com/join', tabId));
const cards = async (s: Tester, tabId: number) => {
  const out: string[] = [];
  for (let p = await s.call<Pending | null>({ type: 'pending', tabId }); p; p = await s.call<Pending | null>({ type: 'pending', tabId })) {
    out.push(`${p.host} ${p.username}${p.suggested ? ' suggested' : ''}`);
    await s.call({ type: 'resolvePending', tabId, id: p.id, action: 'dismiss' });
  }
  return out;
};
const waits = (s: Tester, password: string) => [...s.session.data.values()].some((v) => v.includes(password));

test('a suggested password waits on while other sites are signed in to in the same tab', async () => {
  const s = await unlocked();
  await take(s);
  await s.call({ type: 'capture', username: 'ann@mail.example', password: 'mail-pw' }, page('https://mail.example/login', 31));
  const first = await s.call<Pending>({ type: 'pending', tabId: 31 });
  assert.deepEqual([first.host, first.suggested], ['mail.example', undefined], 'the newest first');
  await s.call({ type: 'resolvePending', tabId: 31, id: first.id, action: 'save' });
  assert.deepEqual(card(await s.call({ type: 'pending', tabId: 31 })), { intent: 'new', host: 'shop.example.com', username: '', name: null, locked: false, suggested: true });
  await s.call({ type: 'resolvePending', tabId: 31, action: 'save' });
  const { rows } = await s.call<{ rows: Row[] }>({ type: 'list' });
  assert.equal(rows.length, 2);
  assert.equal((await s.call<Detail>({ type: 'get', id: rows.find((r) => r.sites[0] === 'shop.example.com')!.id })).password, WAITING);
});

test('sending the form gives the suggested password its username, and stays one card', async () => {
  const s = await unlocked();
  await take(s);
  await s.call({ type: 'capture', username: 'ann', password: WAITING }, page('https://www.shop.example.com/done', 31));
  await s.call({ type: 'capture', username: '', password: WAITING }, page('https://shop.example.com/', 31));
  assert.deepEqual(await cards(s, 31), ['shop.example.com ann suggested']);
});

test('nothing but its time, Lock now or the person drops a suggested password', async () => {
  const s = await unlocked();
  await take(s);
  await s.call({ type: 'capture', username: 'ann', password: 'typed-instead' }, page('https://shop.example.com/join', 31));
  await take(s, 31, `${WAITING}-2`);
  for (let i = 0; i < 20; i++) await s.call({ type: 'capture', username: 'x', password: `pw-of-${i}` }, page(`https://site${i}.example/`, 31));
  assert.ok(waits(s, WAITING) && waits(s, `${WAITING}-2`));
  const typed = [...Array(20).keys()].filter((i) => waits(s, `"pw-of-${i}"`));
  assert.deepEqual(typed, [12, 13, 14, 15, 16, 17, 18, 19], 'of the others the newest eight');
  await s.call({ type: 'lock' });
  assert.ok(waits(s, WAITING));
  s.clock.t += 30 * 60_000 + 1;
  await s.call({ type: 'forgetExpired' });
  assert.ok(!waits(s, WAITING));
  await take(s);
  await s.call({ type: 'lock', manual: true });
  assert.ok(!waits(s, WAITING));
});

test('a sign-in whose tab is closed is offered from any tab, after what that tab has itself', async () => {
  const s = await unlocked();
  await take(s);
  await s.call({ type: 'capture', username: 'bea', password: 'pw-b' }, page('https://b.example/', 32));
  assert.deepEqual(await cards(s, 33), [], 'an open tab speaks for itself');
  assert.equal(await s.call({ type: 'tabClosed', tabId: 99 }), false);
  assert.equal(await s.call({ type: 'tabClosed', tabId: 31 }), true);
  assert.deepEqual(await s.call({ type: 'waitingTabs' }), { tabs: [32], closed: true });
  assert.deepEqual(await cards(s, 32), ['b.example bea', 'shop.example.com  suggested']);
  assert.deepEqual(await s.call({ type: 'waitingTabs' }), { tabs: [], closed: false });
  for (const type of ['tabClosed', 'waitingTabs']) await assert.rejects(s.call({ type, tabId: 32 }, page('https://b.example/', 32)), /isn't allowed/);
});

test('a typed sign-in on the same site and tab does not take a waiting suggestion with it', async () => {
  const s = await unlocked();
  await take(s);
  await s.call({ type: 'capture', username: 'ann', password: 'typed-instead' }, page('https://shop.example.com/login', 31));
  await s.call({ type: 'capture', username: 'ann', password: 'typed-again' }, page('https://shop.example.com/login', 31));
  assert.deepEqual(await cards(s, 31), ['shop.example.com ann', 'shop.example.com  suggested'], 'of what was typed the last');
});

// The site wants a symbol, so the person adds one to the suggestion and saves that: the next card offered to put the refused password back.
test('saving a sign-in forgets the older ones of that login', async () => {
  for (const username of ['', 'ann']) {
    for (const locked of [false, true]) {
      const s = await unlocked(deviceVault());
      await s.call({ type: 'capture', username, password: WAITING, suggested: true }, page('https://shop.example.com/join', 31));
      if (locked) await s.call({ type: 'lock' });
      await s.call({ type: 'capture', username: 'ann', password: `${WAITING}!Z` }, page('https://shop.example.com/join', 31));
      await s.call({ type: 'resolvePending', tabId: 31, action: 'save', shown: { host: 'shop.example.com', username: 'ann' } });
      assert.equal(await s.call({ type: 'pending', tabId: 31 }), null, `username "${username}", locked ${locked}`);
      assert.ok(!waits(s, WAITING));
      if (locked) await s.call({ type: 'unlock', password: PASSWORD });
      const { rows } = await s.call<{ rows: Row[] }>({ type: 'list' });
      assert.equal((await s.call<Detail>({ type: 'get', id: rows[0].id })).password, `${WAITING}!Z`);
    }
  }
});

test('saving a sign-in keeps what can be the only copy of another password', async () => {
  const s = await unlocked();
  await s.call({ type: 'capture', username: 'bea', password: 'pw-bea', suggested: true }, page('https://shop.example.com/join', 31));
  await take(s, 32); // another tab, no username yet: it can be a new account
  await s.call({ type: 'capture', username: 'ann', password: 'pw-mail' }, page('https://mail.example/login', 31));
  await s.call({ type: 'capture', username: 'ann', password: 'pw-ann' }, page('https://shop.example.com/login', 31));
  const { id } = await s.call<Pending>({ type: 'pending', tabId: 31 });
  await s.call({ type: 'capture', username: 'ann', password: 'pw-newer' }, page('https://shop.example.com/login', 33));
  await s.call({ type: 'resolvePending', tabId: 31, id, action: 'save' });
  assert.deepEqual(await cards(s, 31), ['mail.example ann', 'shop.example.com bea suggested']);
  assert.deepEqual(await cards(s, 32), ['shop.example.com  suggested']);
  assert.deepEqual(await cards(s, 33), ['shop.example.com ann'], 'a newer one is newer than what was saved');
});

test('two accounts with one password on one site stay two sign-ins', async () => {
  const s = await unlocked();
  const signIn = (username: string, tabId: number) => s.call({ type: 'capture', username, password: 'one-for-both' }, page('https://shop.example.com/login', tabId));
  await signIn('ann', 31);
  await signIn('bea', 32);
  await signIn('', 31); // the next page of tab 31 shows no username: it is ann's, not a third one
  await signIn(' Bea ', 33); // the same account once more
  assert.deepEqual(await cards(s, 31), ['shop.example.com ann']);
  assert.deepEqual(await cards(s, 32), []);
  assert.deepEqual(await cards(s, 33), ['shop.example.com  Bea ']);
});

// One worker and one session memory serve both kinds of window, so each entry has to say which kind it came from.
const PRIVATE = { ...page('https://shop.example.com/join', 41), incognito: true };
test('a sign-in from a private window is offered in its own tab only, and is gone when that tab closes', async () => {
  const s = await unlocked();
  const capture = () => s.call({ type: 'capture', username: 'ann', password: WAITING, suggested: true }, PRIVATE);
  await capture();
  assert.equal(await s.call({ type: 'pending', tabId: 33 }), null);
  await s.call({ type: 'tabClosed', tabId: 41 });
  assert.equal(await s.call({ type: 'pending', tabId: 33 }), null, 'not offered in a normal window');
  assert.deepEqual(await s.call({ type: 'waitingTabs' }), { tabs: [], closed: false }, 'no badge in any other tab');
  assert.ok(!waits(s, WAITING) && !waits(s, 'shop.example.com'), 'nothing of it is left in memory');
  await capture();
  assert.deepEqual(card(await s.call({ type: 'pending', tabId: 41 })), { intent: 'new', host: 'shop.example.com', username: 'ann', name: null, locked: false, suggested: true, incognito: true });
});

test('a private tab that closes while its sign-in is still being put away leaves nothing behind', async () => {
  const s = await unlocked();
  await Promise.all([s.call({ type: 'capture', username: 'ann', password: WAITING, suggested: true }, PRIVATE), s.call({ type: 'tabClosed', tabId: 41 })]);
  assert.ok(!waits(s, WAITING));
});

test('the same password on the same site in a private and in a normal window stays two sign-ins', async () => {
  const s = await unlocked();
  await s.call({ type: 'capture', username: 'secret-ann', password: WAITING, suggested: true }, PRIVATE);
  await take(s);
  await s.call({ type: 'capture', username: '', password: WAITING }, PRIVATE);
  await s.call({ type: 'tabClosed', tabId: 41 });
  assert.deepEqual(await cards(s, 31), ['shop.example.com  suggested'], 'without the private username, and not lost with the private tab');
});

test('a card saves the sign-in it showed, not one the page put in its place meanwhile', async () => {
  const s = await unlocked();
  const at = page('https://b.example/', 32);
  await s.call({ type: 'capture', username: 'bea', password: 'pw-b' }, at);
  const { id } = await s.call<Pending>({ type: 'pending', tabId: 32 });
  await s.call({ type: 'capture', username: 'eve', password: 'pw-e' }, at);
  await assert.rejects(s.call({ type: 'resolvePending', tabId: 32, id, action: 'save' }), /no longer waiting/);
  assert.equal((await s.call<{ rows: Row[] }>({ type: 'list' })).rows.length, 0);
});

// Saving a new sign-up after an automatic lock: the owner's yes of 2026-12-29. It only ever adds, on the owner's click in the popup.
const SHOP = page('https://shop.example.com/join', 21);
const LOCKED_WORDS = 'Strongroom is locked. Unlock it first.';
type Tester = Awaited<ReturnType<typeof unlocked>>;
/** Counts how often the kept key is opened and keeps the opened copies, to see that they are wiped. */
function watchedVault(): DeviceVault & { opened: Uint8Array[] } {
  const inner = deviceVault();
  const opened: Uint8Array[] = [];
  return { ...inner, opened, loadKeys: async (prf) => {
    const k = await inner.loadKeys(prf);
    if (k) opened.push(k.vaultKey);
    return k;
  } };
}
const addLocked = (s: Tester, username = 'ann', host = 'shop.example.com') => s.call({ type: 'resolvePending', tabId: 21, action: 'save', shown: { host, username } });
const captureShop = (s: Tester, over: object = {}) => s.call({ type: 'capture', username: 'ann', password: 'secret-1', ...over }, SHOP);
const count = (s: Tester) => s.store.records.size;
/** Nothing written, the sign-in still waits, and the refusal reads the same whatever the reason. */
async function refusedQuietly(s: Tester, why: string, username = 'ann', host?: string) {
  const before = count(s);
  await assert.rejects(addLocked(s, username, host), (e: Error) => e.message === LOCKED_WORDS, why);
  assert.equal(count(s), before, why);
  assert.ok(await s.call({ type: 'pending', tabId: 21 }), `${why}: still waiting`);
}

test('after an automatic lock a new sign-up is added with the kept key, once, and the vault stays locked', async () => {
  const device = watchedVault();
  const s = await unlocked(device);
  await add(s, { websites: 'https://shop.example.com', username: 'someone else' });
  await s.call({ type: 'lock' });
  await captureShop(s);
  const resets = s.timer.resets;
  device.opened.length = 0;
  await addLocked(s);
  assert.equal(device.opened.length, 1, 'the kept key is opened for this write only');
  assert.ok(device.opened[0]!.every((b) => b === 0), 'and wiped after it');
  assert.ok(![...s.session.data.keys()].includes('vaultKey'));
  assert.equal(s.timer.resets, resets);
  assert.equal((await s.call<Status>({ type: 'status' })).state, 'locked');
  await assert.rejects(s.call({ type: 'list' }), /locked/i);
  assert.equal(await s.call({ type: 'pending', tabId: 21 }), null);
  await s.call({ type: 'unlock', password: PASSWORD });
  const { rows } = await s.call<{ rows: Row[] }>({ type: 'list' });
  assert.deepEqual(rows.map((r) => [r.name, r.username, r.sites]).sort(), [['Bank', 'someone else', ['shop.example.com']], ['example.com', 'ann', ['shop.example.com']]]);
  const mine = await s.call<Detail>({ type: 'get', id: rows.find((r) => r.username === 'ann')!.id });
  assert.equal(mine.password, 'secret-1');
});

test('while auto-locked nothing is written, and nothing said, when a login may be there already', async () => {
  const cases: [string, object, object, string?][] = [
    ['the same username', { username: 'ann' }, {}],
    ['the same but for case and spaces', { username: ' ANN' }, {}],
    ['the same login with this very password', { username: 'ann', password: 'secret-1' }, {}],
    ['one saved without a username', { username: '' }, {}],
    ['a sign-up without a username, beside any login of the site', { username: 'bea' }, { username: '' }, ''],
    ['a change of password', { username: 'bea' }, { change: true, current: 'secret-0' }],
  ];
  for (const [why, saved, captured, username] of cases) {
    const s = await unlocked(deviceVault());
    await add(s, { websites: 'https://www.shop.example.com', ...saved });
    await s.call({ type: 'lock' });
    await captureShop(s, captured);
    await refusedQuietly(s, why, username);
  }
  // Two near twins, and a page that dropped to http: neither can be ruled out.
  const twins = await unlocked(deviceVault());
  for (const username of ['Ann', 'ANN']) await add(twins, { websites: 'https://shop.example.com', username });
  await twins.call({ type: 'lock' });
  await captureShop(twins);
  await refusedQuietly(twins, 'two near twins');
  await twins.call({ type: 'capture', username: 'Ann', password: 'secret-1' }, page('http://shop.example.com/join', 21));
  await refusedQuietly(twins, 'the page is http, the login https', 'Ann');
  // A record this version can't read could be that login.
  const odd = await unlocked(deviceVault());
  odd.store.records.set('broken', new Uint8Array(40).fill(1));
  await odd.call({ type: 'lock' });
  await captureShop(odd);
  await refusedQuietly(odd, 'an unreadable record');
});

test('a new sign-up is added only after an automatic lock of this browser session', async () => {
  const manual = await unlocked(deviceVault());
  await manual.call({ type: 'lock', manual: true });
  await captureShop(manual);
  await refusedQuietly(manual, 'after Lock now');
  assert.ok(!('add' in (await manual.call<object>({ type: 'pending', tabId: 21 }))));

  // Lock now empties the kept key itself, so this one keeps a copy: the rule holds without that.
  const kept = deviceVault();
  const both = await unlocked({ ...kept, clearKeys: async () => {} });
  await both.call({ type: 'lock' });
  await both.call({ type: 'unlock', password: PASSWORD });
  await both.call({ type: 'lock', manual: true });
  await captureShop(both);
  await refusedQuietly(both, 'an automatic lock earlier, then Lock now');

  // Closing the browser empties the session; the auto-lock alarm of the day before may still ring.
  const device = deviceVault();
  const s = await unlocked(device);
  await s.call({ type: 'lock' });
  s.session.data.clear();
  await s.call({ type: 'lock' });
  await captureShop(s);
  await refusedQuietly(s, 'before the first unlock since the browser started');

  const none = await unlocked();
  await none.call({ type: 'lock' });
  await captureShop(none);
  await refusedQuietly(none, 'no kept key');
});

test('a kept key that is not the one of the vault last unlocked writes nothing', async () => {
  const other = deviceVault();
  await other.saveKeys({ vaultKey: randomBytes(32) });
  // As after a vault was replaced and keeping its key failed: with an empty vault nothing else would show it.
  const s = await unlocked({ ...other, saveKeys: async () => { throw new Error('IndexedDB is unavailable'); } });
  await s.call({ type: 'lock' });
  await captureShop(s);
  await refusedQuietly(s, 'another vault\'s key');
});

test('with the fingerprint on, a locked save asks for it, and a refused one writes nothing', async () => {
  for (const prf of [true, false]) {
    const x = await withFingerprint({ prf });
    await x.call({ type: 'lock' });
    await captureShop(x);
    const verifies = x.fp.verifies;
    x.fp.allow = false;
    const before = count(x);
    await assert.rejects(addLocked(x), /Fingerprint not recognised/);
    assert.equal(count(x), before);
    x.fp.allow = true;
    await addLocked(x);
    assert.equal(x.fp.verifies, verifies + 2);
    assert.equal(count(x), before + 1);
  }
});

test('a locked save writes only what the popup showed, and never for a page', async () => {
  const s = await unlocked(deviceVault());
  await s.call({ type: 'lock' });
  await captureShop(s);
  const shown = { host: 'shop.example.com', username: 'ann' };
  await assert.rejects(s.call({ type: 'resolvePending', tabId: 21, action: 'save', shown }, SHOP), /isn't allowed/);
  await assert.rejects(s.call({ type: 'pending', tabId: 21 }, SHOP), /isn't allowed/);
  await refusedQuietly(s, 'another username than the card', 'bea');
  await refusedQuietly(s, 'another site than the card', 'ann', 'evil.example');
  await assert.rejects(s.call({ type: 'resolvePending', tabId: 21, action: 'save' }), (e: Error) => e.message === LOCKED_WORDS);
  // The last checks of a capture hold here too: a password that stood where the username would is not kept as one.
  await s.call({ type: 'resolvePending', tabId: 21, action: 'dismiss' });
  await captureShop(s, { username: 'secret-1' });
  const pending = await s.call<Pending>({ type: 'pending', tabId: 21 });
  assert.equal(pending.username, '');
  assert.ok(!JSON.stringify(pending).includes('secret-1'));
  await addLocked(s, '');
  await s.call({ type: 'unlock', password: PASSWORD });
  assert.deepEqual((await s.call<{ rows: Row[] }>({ type: 'list' })).rows.map((r) => r.username), ['']);
});

test('Lock now wipes the vault key and every captured password; an unconfirmed recovery key waits in memory, unseen', async () => {
  const s = await unlocked();
  await s.call({ type: 'capture', username: 'ann', password: 'secret-1' }, page('https://shop.example.com/', 9));
  await s.call({ type: 'lock', manual: true });
  assert.ok(![...s.session.data.values()].some((v) => v.includes('secret-1')));
  assert.ok(![...s.session.data.keys()].includes('vaultKey'));
  assert.ok(s.session.data.has('recovery'));
  assert.equal((await s.call<Status>({ type: 'status' })).recoveryKey, null);
});

test('the auto-lock timer restarts on the owner\'s actions but not on a page asking for matches', async () => {
  const s = await unlocked();
  const base = s.timer.resets;
  assert.ok(base >= 1);
  await s.call({ type: 'candidates' }, page('https://login.bank.com/'));
  await s.call({ type: 'status' });
  assert.equal(s.timer.resets, base);
  await s.call({ type: 'list' });
  assert.equal(s.timer.resets, base + 1);
});

test('records that cannot be read are reported and left in place', async () => {
  const s = await unlocked();
  await add(s);
  s.store.records.set('broken', new Uint8Array(40).fill(1));
  const list = await s.call<{ rows: Row[]; unreadable: number }>({ type: 'list' });
  assert.equal(list.rows.length, 1);
  assert.equal(list.unreadable, 1);
  assert.ok(s.store.records.has('broken'));
});

test('password check lists flagged logins by site and username, never a password, and reads the common list only when asked', async () => {
  let reads = 0;
  const s = setup(undefined, undefined, { commonPasswords: async () => (reads++, new Set(['sunshine'])) });
  await s.call({ type: 'setup', password: PASSWORD });
  const shared = 'Same-Pass-word!93x';
  const a = await add(s, { name: 'Bank', username: 'me', password: shared, websites: 'https://login.bank.com' });
  const b = await add(s, { name: 'Mail', username: 'me@mail.example', password: shared, websites: 'https://mail.example' });
  const c = await add(s, { name: 'Shop', username: 'sam', password: 'Sunshine24!', websites: 'https://shop.example' });
  await add(s, { name: 'Strong', username: 'sam', password: 'Wv7!qRz2-1234-pXmT8&kL', websites: 'https://strong.example' });
  assert.equal(reads, 0);
  const resets = s.timer.resets;

  const r = await s.call<PasswordCheck>({ type: 'passwordCheck' });

  assert.equal(reads, 1);
  assert.deepEqual([r.checked, r.weak, r.reused, r.common], [4, 0, 2, 1]);
  const byId = Object.fromEntries(r.logins.map((l) => [l.id, l]));
  assert.deepEqual(byId[a.id], { id: a.id, site: 'login.bank.com', username: 'me', flags: ['reused'], group: 1 });
  assert.deepEqual(byId[b.id], { id: b.id, site: 'mail.example', username: 'me@mail.example', flags: ['reused'], group: 1 });
  assert.deepEqual(byId[c.id], { id: c.id, site: 'shop.example', username: 'sam', flags: ['common'], group: 0 });
  assert.equal(r.logins.length, 3);
  const text = JSON.stringify(r);
  for (const secret of [shared, 'Sunshine24!', 'Wv7!qRz2-1234-pXmT8&kL']) assert.equal(text.includes(secret), false);
  assert.equal(s.timer.resets, resets + 1);
});

test('password check needs an unlocked vault and is never answered to a page', async () => {
  const s = await unlocked();
  await add(s);
  await assert.rejects(s.call({ type: 'passwordCheck' }, page('https://login.bank.com/')), /isn't allowed/);
  assert.deepEqual((await s.call<PasswordCheck>({ type: 'passwordCheck' })).checked, 1); // without the list nothing is well known, the rest still runs
  await s.call({ type: 'lock', manual: true });
  await assert.rejects(s.call({ type: 'passwordCheck' }), /locked/);
});

test('setupRejectsCommonPassword', async () => {
  assert.equal(COMMON_PASSWORDS.size, 10);
  for (const common of COMMON_PASSWORDS) {
    for (const password of [common, common.toUpperCase(), common[0].toUpperCase() + common.slice(1)]) {
      const { call } = setup();
      await assert.rejects(call({ type: 'setup', password }), /too common/, password);
      assert.equal((await call<Status>({ type: 'status' })).state, 'no-vault');
    }
  }
  await assert.rejects(setup().call({ type: 'recover', recoveryKey: 'AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA', password: 'Masterbating' }), /too common/);
});

const NEW_PASSWORD = 'a second master password';
const THIRD_PASSWORD = 'a third master password';
const until = async (done: () => boolean) => {
  for (let i = 0; i < 500 && !done(); i++) await new Promise((resolve) => setTimeout(resolve, 10));
  assert.ok(done());
};

// Mirrors idbKeyStore's generate-on-first-use, but keyed on the fake chrome.storage.local so a restart (same local) keeps the same wrapper key, as the real IndexedDB would.
const deviceKeyStores = new WeakMap<ReturnType<typeof fakeChrome>, KeyStore>();
function deviceKeyStore(local: ReturnType<typeof fakeChrome>): KeyStore {
  let ks = deviceKeyStores.get(local);
  if (!ks) {
    let key: CryptoKey | undefined;
    ks = { get: async () => (key ??= await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])), put: async (k) => void (key = k) };
    deviceKeyStores.set(local, ks);
  }
  return ks;
}

function extension(world: World, local = fakeChrome(), fingerprint?: Fingerprint) {
  useChrome(local);
  const session = memoryKv();
  const alarms: boolean[] = [];
  const clock = { t: 1_000_000 };
  const device = createDeviceVault(localKv, deviceKeyStore(local));
  const store = createLocalStore(device);
  const service = createService({
    store, session, settings: localKv, now: () => clock.t, resetAutoLock() {}, syncAlarm: (on) => void alarms.push(on),
    sync: { store, transport: world.transport }, device, fingerprint, ...LOW,
  });
  const call = <T = unknown>(req: object, ctx?: Ctx) => service.handle(req as never, ctx) as Promise<T>;
  return { world, local, session, alarms, clock, service, store, device, call, restart: () => extension(world, local, fingerprint) };
}
type Ext = ReturnType<typeof extension>;

const signIn = (x: Ext, over: object = {}) => x.call({ type: 'signIn', password: PHONE_PASSWORD, accountKey: x.world.accountKeyText, ...over });
const recoverySignIn = (x: Ext, over: object = {}) =>
  x.call({ type: 'signInRecovery', recoveryKey: x.world.recoveryKeyText, newPassword: NEW_PASSWORD, accountKey: x.world.accountKeyText, ...over });
const names = async (x: Ext) => (await x.call<{ rows: Row[] }>({ type: 'list' })).rows.map((r) => r.name).sort();
const status = (x: Ext) => x.call<SyncStatus>({ type: 'syncStatus' });
const snapshot = (x: Ext) => JSON.stringify([...x.local.data]);
const headerNow = async (x: Ext) => headerToJson((await x.store.getHeader())!);

async function signedIn(world?: World) {
  const x = extension(world ?? (await newWorld()));
  assert.equal(await signIn(x), null);
  return x;
}

test('signInReplacesTheLocalVaultOnlyAfterConfirmation', async () => {
  const world = await newWorld();
  await world.phone.add('Mail');
  await world.phone.sync();
  const x = extension(world);
  await x.call({ type: 'setup', password: PASSWORD });
  await add(x);
  await add(x, { name: 'Second', websites: 'https://two.example' });
  const before = snapshot(x);
  assert.deepEqual(await signIn(x), { needsConfirm: true, entries: 2 });
  assert.equal(snapshot(x), before);
  assert.equal((await status(x)).state, 'off');

  x.local.setCalls.length = 0;
  assert.equal(await signIn(x, { replace: true }), null);
  const writes = x.local.setCalls.filter((keys) => keys.includes('header'));
  assert.equal(writes.length, 1);
  for (const key of ['records', 'quarantine', 'syncMeta']) assert.ok(writes[0].includes(key), key);
  assert.ok(x.local.setCalls.some((keys) => keys.includes('accountKeySealed')));
  assert.deepEqual(await names(x), ['Mail']);
  assert.equal(await headerNow(x), headerToJson(world.phone.store.header!));
  assert.deepEqual(await x.store.getSyncMeta(), { lastRev: 1, headerRev: 1 });
  assert.deepEqual((await x.store.getSyncLocal()).accountKey, world.accountKey);

  await x.call({ type: 'lock' });
  await assert.rejects(x.call({ type: 'unlock', password: PASSWORD }), /isn't right/);
  await x.call({ type: 'unlock', password: PHONE_PASSWORD });
  await x.service.settled();
  assert.equal((await status(x)).state, 'idle');
});

test('theConfirmationCountsWhatIsThereNotWhatWasDeleted', async () => {
  const x = extension(await newWorld());
  await x.call({ type: 'setup', password: PASSWORD });
  const { id } = await add(x);
  await add(x, { name: 'Second' });
  await add(x, { name: 'Third' });
  await x.call({ type: 'remove', id });
  assert.deepEqual(await signIn(x), { needsConfirm: true, entries: 2 });
  await x.call({ type: 'lock' });
  assert.deepEqual(await signIn(x), { needsConfirm: true, entries: 3 });
});

test('aServerHeaderThatDroppedTheAccountKeyFlagIsNeverTaken', async () => {
  const world = await newWorld();
  const x = extension(world);
  await x.call({ type: 'setup', password: PASSWORD });
  const before = snapshot(x);
  world.rewrite = (path, body) => (path === '/v1/records' ? { ...body, header: JSON.stringify({ ...JSON.parse(body.header), accountKey: undefined }) } : body);
  await assert.rejects(recoverySignIn(x, { replace: true }), /did not accept that recovery key/);
  await assert.rejects(signIn(x, { replace: true }), /password or account key/);
  assert.equal(snapshot(x), before);
});

test('signInAsksNothingWhenThereIsNothingToLose', async () => {
  const empty = extension(await newWorld());
  assert.equal(await signIn(empty), null);
  const withVault = extension(await newWorld());
  await withVault.call({ type: 'setup', password: PASSWORD });
  assert.equal(await signIn(withVault), null);
});

test('failedSignInKeepsTheOldVault', async () => {
  const world = await newWorld();
  const x = extension(world);
  await x.call({ type: 'setup', password: PASSWORD });
  await add(x, { name: 'Mine' });
  // deviceKeys is reread, not just the vault: each lock/unlock in the loop below reseals it with a fresh nonce, so it is left out of this comparison on purpose.
  const stable = () => JSON.stringify([...x.local.data].filter(([k]) => k !== 'deviceKeys'));
  const before = stable();
  const refused = async (over: object, message: RegExp) => {
    await assert.rejects(signIn(x, { replace: true, ...over }), message);
    assert.equal(stable(), before);
    assert.equal((await status(x)).state, 'off');
    await x.call({ type: 'lock' });
    await x.call({ type: 'unlock', password: PASSWORD });
    assert.deepEqual(await names(x), ['Mine']);
  };
  await refused({ password: 'not the password' }, /password or account key/);
  await refused({ accountKey: formatAccountKey(randomBytes(20)) }, /password or account key/);
  await refused({ accountKey: 'ABCD-EFGH' }, /account key isn't complete/);
  world.rewrite = (path, body) => (path === '/v1/prelogin' ? { ...body, kdf: { ...body.kdf, memoryKiB: 4_194_304 } } : body);
  await refused({}, /outside what Strongroom accepts/);
  world.rewrite = undefined;
  world.online = false;
  await refused({}, /could not be reached/);
  world.online = true;
  assert.equal(await signIn(x, { replace: true }), null);
  assert.deepEqual(await names(x), []);
});

test('syncMergesAndShowsRemoteEdits', async () => {
  const world = await newWorld();
  const mailId = await world.phone.add('Mail', 1000);
  await world.phone.sync();
  const x = await signedIn(world);
  assert.deepEqual(await names(x), ['Mail']);

  await world.phone.edit(mailId, loginEntry('Mail (work)', 5000));
  await world.phone.add('Bank');
  await world.phone.sync();
  assert.equal((await x.call<SyncReport>({ type: 'syncNow' })).pulled, 2);
  assert.deepEqual(await names(x), ['Bank', 'Mail (work)']);
  const shown = await status(x);
  assert.deepEqual([shown.state, shown.lastSyncAt, shown.pendingUpdate], ['idle', x.clock.t, false]);

  await add(x, { name: 'From the extension' });
  await x.service.settled();
  await world.phone.sync();
  assert.deepEqual(await world.phone.names(), ['Bank', 'From the extension', 'Mail (work)']);

  await world.phone.edit(mailId, { type: 'deleted', updatedAt: Date.now() });
  await world.phone.sync();
  await x.call({ type: 'syncNow' });
  assert.deepEqual(await names(x), ['Bank', 'From the extension']);
});

test('a manual lock clears the login token, the device-held keys, and stops syncing', async () => {
  const x = await signedIn();
  assert.ok(x.session.data.has('loginToken'));
  assert.equal(x.alarms.at(-1), true);
  await x.call({ type: 'lock', manual: true });
  assert.ok(!x.session.data.has('loginToken'));
  assert.ok(!x.session.data.has('vaultKey'));
  assert.equal(x.alarms.at(-1), false);

  const seen = x.world.requests.length;
  await assert.rejects(x.call({ type: 'syncNow' }), /locked/i);
  await x.service.settled();
  assert.equal(x.world.requests.length, seen);

  await x.call({ type: 'unlock', password: PHONE_PASSWORD });
  assert.ok(x.session.data.has('loginToken'));
  await x.call({ type: 'syncNow' });
  assert.ok(x.world.requests.length > seen);
});

test('sync runs from the device-held keys once the session is gone, after a plain (non-manual) lock', async () => {
  const x = await signedIn();
  assert.equal(x.alarms.at(-1), true);
  await x.call({ type: 'lock' });
  assert.ok(!x.session.data.has('loginToken'));
  assert.ok(!x.session.data.has('vaultKey'));
  assert.ok(await x.device.loadKeys());
  // A plain lock leaves background sync running, unlike a manual one: the sync alarm is not turned off.
  assert.equal(x.alarms.at(-1), true);

  const seen = x.world.requests.length;
  const report = await x.call<{ pulled: number }>({ type: 'syncNow' });
  assert.ok(report);
  assert.ok(x.world.requests.length > seen);
});

test('pageContextCannotSignInOrSync', async () => {
  const x = extension(await newWorld());
  const ctx = page('https://login.bank.com/');
  for (const req of [{ type: 'syncStatus' }, { type: 'signIn', password: PHONE_PASSWORD, accountKey: x.world.accountKeyText, replace: true },
    { type: 'signInRecovery', recoveryKey: x.world.recoveryKeyText, newPassword: NEW_PASSWORD, accountKey: x.world.accountKeyText }, { type: 'syncNow' }]) {
    await assert.rejects(x.call(req, ctx), /isn't allowed/, req.type);
  }
  assert.deepEqual(x.world.requests, []);
});

test('syncIsUnavailableWithoutAServerUrl', async () => {
  const s = setup();
  assert.deepEqual(await s.call({ type: 'syncStatus' }), { available: false, state: 'off', lastSyncAt: null, blocked: 0, quarantined: 0, pendingUpdate: false, error: null, keyLost: false, paused: false });
  for (const req of [{ type: 'signIn', password: PHONE_PASSWORD, accountKey: 'x' }, { type: 'signInRecovery', recoveryKey: 'x', newPassword: NEW_PASSWORD, accountKey: 'x' }, { type: 'syncNow' }]) {
    await assert.rejects(s.call(req), /isn't available in this build/, req.type);
  }
});

test('aVaultThatNeedsAnAccountKeyThisComputerLostSaysSo', async () => {
  const x = await signedIn();
  await x.call({ type: 'lock' });
  assert.equal((await status(x)).keyLost, false);
  x.local.data.delete('accountKeySealed'); // the sealed entry is the only copy once signed in, same as losing it from storage
  await assert.rejects(x.call({ type: 'unlock', password: PHONE_PASSWORD }), /Sign in with your account/);
  const lost = await status(x);
  assert.deepEqual([lost.state, lost.keyLost], ['off', true]);
  assert.equal(await signIn(x), null);
  assert.deepEqual([(await status(x)).state, (await status(x)).keyLost], ['idle', false]);
});

test('recoverySignInRefusesAKeyThatIsNotTheOneThisComputerHolds', async () => {
  const world = await newWorld();
  const x = await signedIn(world);
  const before = snapshot(x);
  world.requests.length = 0;
  await assert.rejects(recoverySignIn(x, { accountKey: formatAccountKey(randomBytes(20)) }), /account key doesn't match the one this computer uses/);
  assert.deepEqual(world.requests, []);
  assert.equal(snapshot(x), before);
  assert.equal(await recoverySignIn(x), null);
});

test('aRecoveryMadeWhileASyncIsSendingAnOlderUpdateWaitsForIt', async () => {
  const world = await newWorld();
  const x = extension(world);
  world.failPut = true;
  await recoverySignIn(x);
  world.failPut = false;
  let release = () => {};
  world.gate = new Promise<void>((resolve) => (release = resolve));
  const syncing = x.call({ type: 'syncNow' });
  await until(() => world.requests.includes('PUT /v1/account'));
  const stored = x.store.setAccount;
  const written = new Promise<void>((resolve) => (x.store.setAccount = async (a) => (await stored(a), resolve())));
  const recovering = x.call({ type: 'recover', recoveryKey: world.recoveryKeyText, password: THIRD_PASSWORD });
  await Promise.race([written, new Promise((resolve) => setTimeout(resolve, 2500))]);
  x.store.setAccount = stored;
  release();
  await Promise.all([syncing, recovering]);
  await x.service.settled();

  const landed = await status(x);
  assert.deepEqual([landed.state, landed.pendingUpdate], ['idle', false]);
  assert.ok(await signInWithPassword(world.phone.transport, THIRD_PASSWORD, world.accountKey));
  await x.call({ type: 'lock' });
  await x.call({ type: 'unlock', password: THIRD_PASSWORD });
  await x.call({ type: 'syncNow' });
});

test('recoverySignInReplacesOnlyAfterConfirmation', async () => {
  const x = extension(await newWorld());
  await x.call({ type: 'setup', password: PASSWORD });
  await add(x);
  const before = snapshot(x);
  assert.deepEqual(await recoverySignIn(x), { needsConfirm: true, entries: 1 });
  assert.equal(snapshot(x), before);
  assert.equal(await recoverySignIn(x, { replace: true }), null);
  assert.deepEqual(await names(x), []);
});

test('recoverySignInUpdatesTheServerWithTheNewPassword', async () => {
  const world = await newWorld();
  await world.phone.add('Mail');
  await world.phone.sync();
  const x = extension(world);
  assert.equal(await recoverySignIn(x), null);
  assert.deepEqual(await names(x), ['Mail']);
  const shown = await status(x);
  assert.deepEqual([shown.state, shown.pendingUpdate], ['idle', false]);

  const again = await signInWithPassword(world.phone.transport, NEW_PASSWORD, world.accountKey);
  assert.deepEqual(again.vaultKey, world.phone.vaultKey);
  assert.deepEqual(await x.store.getSyncMeta(), { lastRev: 1, headerRev: again.headerRev });
  await assert.rejects(signInWithPassword(world.phone.transport, PHONE_PASSWORD, world.accountKey), SyncAuthError);
  assert.ok(await signInWithRecovery(world.phone.transport, world.recoveryKey));
  const row = world.sqlite.prepare('SELECT recovery_hash FROM account').get() as { recovery_hash: string };
  assert.equal(row.recovery_hash, tokenHash(recoveryLoginToken(world.recoveryKey)));

  await x.call({ type: 'lock' });
  await x.call({ type: 'unlock', password: NEW_PASSWORD });
  await x.call({ type: 'syncNow' });
});

test('recoverySignInKeepsAPendingUpdateUntilItLands', async () => {
  const world = await newWorld();
  const x = extension(world);
  world.failPut = true;
  assert.equal(await recoverySignIn(x), null);
  assert.equal((await status(x)).pendingUpdate, true);

  world.requests.length = 0;
  await assert.rejects(x.call({ type: 'syncNow' }), /could not be reached/);
  assert.deepEqual(world.requests, ['PUT /v1/account']);
  assert.ok(!snapshot(x).includes(toBase64(recoveryLoginToken(world.recoveryKey))));

  const y = x.restart();
  world.requests.length = 0;
  await y.call({ type: 'unlock', password: NEW_PASSWORD });
  await y.service.settled();
  assert.deepEqual(world.requests, ['PUT /v1/account']);
  assert.equal((await status(y)).pendingUpdate, true);

  world.failPut = false;
  await y.call({ type: 'syncNow' });
  const landed = await status(y);
  assert.deepEqual([landed.state, landed.pendingUpdate], ['idle', false]);
  assert.ok(await signInWithPassword(world.phone.transport, NEW_PASSWORD, world.accountKey));
});

test('aRefusedTokenAsksToSignInButKeepsThePendingUpdate', async () => {
  const world = await newWorld();
  const x = extension(world);
  world.failPut = true;
  await recoverySignIn(x);
  world.failPut = false;
  world.sqlite.exec("UPDATE account SET recovery_hash = 'a recovery key replaced elsewhere'");

  await assert.rejects(x.call({ type: 'syncNow' }), /Sign in again/);
  const refused = await status(x);
  assert.deepEqual([refused.state, refused.pendingUpdate], ['needsSignIn', true]);
  const seen = world.requests.length;
  await assert.rejects(x.call({ type: 'syncNow' }), /Sign in again/);
  assert.equal(world.requests.length, seen);

  assert.equal(await signIn(x, { replace: true }), null);
  const after = await status(x);
  assert.deepEqual([after.state, after.pendingUpdate], ['idle', false]);
});

test('aLocalRecoveryOnASignedInExtensionQueuesTheServerUpdate', async () => {
  const world = await newWorld();
  const x = await signedIn(world);
  await x.call({ type: 'lock' });
  await x.call({ type: 'recover', recoveryKey: world.recoveryKeyText, password: NEW_PASSWORD });
  await x.service.settled();
  assert.equal((await status(x)).pendingUpdate, false);
  assert.ok(await signInWithPassword(world.phone.transport, NEW_PASSWORD, world.accountKey));
  await x.call({ type: 'lock' });
  await x.call({ type: 'unlock', password: NEW_PASSWORD });
  await x.call({ type: 'syncNow' });
});

test('aHeaderChangedElsewhereIsAdoptedOnlyAtAPasswordUnlock', async () => {
  const world = await newWorld();
  const x = await signedIn(world);
  const changed = { ...world.phone.store.header!, recoveryWrap: randomBytes(60) };
  await world.phone.putHeader(changed, tokenHash(world.tokens.loginToken));

  assert.equal((await x.call<SyncReport>({ type: 'syncNow' })).headerChanged, true);
  assert.notEqual(await headerNow(x), headerToJson(changed));
  await x.call({ type: 'lock' });
  await x.call({ type: 'unlock', password: PHONE_PASSWORD });
  await x.service.settled();
  assert.equal(await headerNow(x), headerToJson(changed));
  assert.equal((await x.store.getSyncMeta()).headerRev, 2);
  assert.equal((await status(x)).state, 'idle');
});

test('aHeaderThatDoesNotOpenToThisVaultKeyIsNeverAdopted', async () => {
  const world = await newWorld();
  const x = await signedIn(world);
  const before = await headerNow(x);
  const other = await createVault(PHONE_PASSWORD, randomBytes(20), { kdf: KDF_FLOOR, accountKey: world.accountKey });
  await world.phone.putHeader(other.header, tokenHash(world.tokens.loginToken));
  await x.call({ type: 'lock' });
  await x.call({ type: 'unlock', password: PHONE_PASSWORD });
  await x.service.settled();
  assert.equal(await headerNow(x), before);
  assert.equal((await x.store.getSyncMeta()).headerRev, 1);
});

test('aRefusedTokenAsksToSignInAndStopsRetrying', async () => {
  const world = await newWorld();
  await world.phone.add('Mail');
  await world.phone.sync();
  const x = await signedIn(world);
  await world.phone.changePassword(NEW_PASSWORD);

  await add(x, { name: 'Written before the 401' });
  await x.service.settled();
  assert.equal((await status(x)).state, 'needsSignIn');
  const seen = world.requests.length;
  await assert.rejects(x.call({ type: 'syncNow' }), /Sign in again/);
  await x.call({ type: 'lock' });
  await x.call({ type: 'unlock', password: PHONE_PASSWORD });
  await x.service.settled();
  assert.equal(world.requests.length, seen);

  assert.equal(await signIn(x, { password: NEW_PASSWORD }), null);
  assert.equal((await status(x)).state, 'idle');
  assert.deepEqual(await names(x), ['Mail', 'Written before the 401']);
  await world.phone.sync();
  assert.deepEqual(await world.phone.names(), ['Mail', 'Written before the 401']);
});

const codeOf = (text: string) => /code is ([A-Z2-7-]+)\./.exec(text)![1];
const enrol = (x: Ext, email = 'me@example.com') => x.call<{ recoveryKey: string }>({ type: 'emailRecovery', action: 'enrol', email, password: PHONE_PASSWORD });
const emailStatus = (x: Ext) => x.call<EmailRecoveryStatus>({ type: 'emailRecovery', action: 'status' });

test('enrol rotates the recovery key: the new key opens the vault, the old one does not', async () => {
  const world = await newWorld();
  const x = await signedIn(world);
  const { recoveryKey } = await enrol(x);
  const header = (await x.store.getHeader())!;
  assert.ok(await unlockWithRecovery(header, parseRecoveryKey(recoveryKey)!));
  assert.equal(await unlockWithRecovery(header, world.recoveryKey), null);
});

test('enrol sends the code to the mailer once and the server never stores it', async () => {
  const world = await newWorld();
  const x = await signedIn(world);
  await enrol(x);
  assert.equal(world.mail.sent.length, 1);
  assert.equal(world.mail.sent[0].to, 'me@example.com');
  const code = codeOf(world.mail.sent[0].text);
  const row = await world.env.DB.prepare('SELECT blob FROM escrow WHERE id = 1').first<{ blob: string }>();
  assert.ok(!row!.blob.includes(code));
});

test('enrol needs sync signed in', async () => {
  const x = extension(await newWorld());
  await x.call({ type: 'setup', password: PASSWORD });
  await assert.rejects(enrol(x), /Sign in to sync/);
});

test('enrol needs the vault unlocked', async () => {
  const x = await signedIn();
  await x.call({ type: 'lock' });
  await assert.rejects(enrol(x), /locked/i);
});

test('confirm with the right code marks it enrolled', async () => {
  const world = await newWorld();
  const x = await signedIn(world);
  await enrol(x);
  const before = await emailStatus(x);
  assert.deepEqual([before.enrolled, before.waitingForCode], [false, true]);
  await x.call({ type: 'emailRecovery', action: 'confirm', code: codeOf(world.mail.sent[0].text) });
  const after = await emailStatus(x);
  assert.deepEqual([after.enrolled, after.waitingForCode], [true, false]);
});

test('confirm removes the local escrow blob: storage.local plus the mailed code is no longer enough to open it, only the Worker wait can', async () => {
  const world = await newWorld();
  const x = await signedIn(world);
  await enrol(x);
  assert.ok(x.local.data.has('escrowBlob'));
  await x.call({ type: 'emailRecovery', action: 'confirm', code: codeOf(world.mail.sent[0].text) });
  assert.equal(x.local.data.has('escrowBlob'), false);
  assert.equal(x.local.data.get('escrowConfirmed'), 'true');
});

test('confirm with a wrong code does not', async () => {
  const world = await newWorld();
  const x = await signedIn(world);
  await enrol(x);
  await assert.rejects(x.call({ type: 'emailRecovery', action: 'confirm', code: 'AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA' }), /isn't right/);
  assert.equal((await emailStatus(x)).enrolled, false);
});

test('off deletes the escrow', async () => {
  const world = await newWorld();
  const x = await signedIn(world);
  await enrol(x);
  await x.call({ type: 'emailRecovery', action: 'confirm', code: codeOf(world.mail.sent[0].text) });
  await x.call({ type: 'emailRecovery', action: 'off' });
  assert.equal(await world.env.DB.prepare('SELECT 1 FROM escrow WHERE id = 1').first(), null);
  assert.equal((await emailStatus(x)).enrolled, false);
});

test('status shows wasTurnedOff after the server drops the escrow', async () => {
  const world = await newWorld();
  const x = await signedIn(world);
  await enrol(x);
  await x.call({ type: 'emailRecovery', action: 'confirm', code: codeOf(world.mail.sent[0].text) });

  // Simulates a recovery-key rotation landing from another device: same header, a recoveryHash that no longer matches the sealed escrow.
  const header = (await x.store.getHeader())!;
  const { headerRev } = await x.store.getSyncMeta();
  await world.phone.transport.putAccount(world.phone.token, {
    header: headerToJson(header), loginHash: tokenHash(world.phone.token), readHash: world.phone.readHash,
    recoveryHash: tokenHash(randomBytes(32)), ifRev: headerRev,
  });

  const after = await emailStatus(x);
  assert.deepEqual([after.enrolled, after.wasTurnedOff], [false, true]);
});

test('the pending-recovery banner still shows after a non-manual lock, from the device-held login token', async () => {
  const world = await newWorld();
  const x = await signedIn(world);
  await enrol(x);
  await x.call({ type: 'emailRecovery', action: 'confirm', code: codeOf(world.mail.sent[0].text) });

  await world.phone.transport.lostRequest(tokenHash(randomBytes(32)));
  await x.call({ type: 'lock' }); // non-manual: device-held keys remain, the popup session does not
  assert.deepEqual((await emailStatus(x)).pendingRecovery, { releaseAt: null });

  await x.call({ type: 'emailRecovery', action: 'cancelRecovery' });
  assert.equal((await emailStatus(x)).pendingRecovery, null);
});

// N2: emailRecoveryStatus must skip the Worker call exactly when doSync does (aRefusedTokenAsksToSignInAndStopsRetrying mirrors this
// for doSync itself), or a token invalidated elsewhere keeps hitting the Worker's auth-failure rate limiter every 5 minutes forever.
test('emailRecoveryStatus skips the Worker once this device needs to sign in again, same as doSync', async () => {
  const world = await newWorld();
  await world.phone.add('Mail');
  await world.phone.sync();
  const x = await signedIn(world);
  await world.phone.changePassword(NEW_PASSWORD);

  await add(x, { name: 'Written before the 401' });
  await x.service.settled();
  assert.equal((await status(x)).state, 'needsSignIn');

  const seen = world.requests.length;
  const s = await emailStatus(x);
  assert.equal(world.requests.length, seen);
  assert.deepEqual([s.available, s.enrolled, s.waitingForCode, s.pendingRecovery, s.wasTurnedOff], [true, false, false, null, false]);
});

test('status shows a pending recovery and cancelRecovery clears it', async () => {
  const world = await newWorld();
  const x = await signedIn(world);
  await enrol(x);
  await x.call({ type: 'emailRecovery', action: 'confirm', code: codeOf(world.mail.sent[0].text) });

  await world.phone.transport.lostRequest(tokenHash(randomBytes(32)));
  assert.deepEqual((await emailStatus(x)).pendingRecovery, { releaseAt: null });

  await x.call({ type: 'emailRecovery', action: 'cancelRecovery' });
  assert.equal((await emailStatus(x)).pendingRecovery, null);
});

test('enrol on a genuine 409 (the header changed elsewhere) pulls, adopts it, and a second attempt succeeds', async () => {
  const world = await newWorld();
  const x = await signedIn(world);

  // The phone rotates its own recovery key directly against the server: a real header change x does not yet know about.
  const rotatedByPhone = await rotateRecoveryKey(world.phone.store.header!, world.phone.vaultKey);
  const { headerRev, lastRev } = await world.phone.store.getSyncMeta();
  const put = await world.phone.transport.putAccount(world.phone.token, {
    header: headerToJson(rotatedByPhone.header), loginHash: tokenHash(world.phone.token), readHash: world.phone.readHash,
    recoveryHash: rotatedByPhone.recoveryHash, ifRev: headerRev,
  });
  await world.phone.store.applyPull({ header: rotatedByPhone.header, headerRev: put.headerRev, records: [], quarantine: [], rebase: [], lastRev });

  await assert.rejects(enrol(x), /changed on another device/);
  assert.equal(await headerNow(x), headerToJson(rotatedByPhone.header));
  assert.equal((await x.store.getSyncMeta()).headerRev, put.headerRev);
  assert.equal((await status(x)).state, 'idle');

  const { recoveryKey } = await enrol(x);
  assert.ok(await unlockWithRecovery((await x.store.getHeader())!, parseRecoveryKey(recoveryKey)!));
});

test('none of the email-recovery requests work from a page', async () => {
  const { call } = await unlocked();
  for (const action of ['status', 'enrol', 'confirm', 'off', 'cancelRecovery']) {
    await assert.rejects(call({ type: 'emailRecovery', action, email: 'a@b.com', password: PASSWORD, code: 'x' }, page('https://example.com')), /isn't allowed/);
  }
});

async function emailEnrolled() {
  const world = await newWorld();
  const owner = await signedIn(world);
  await enrol(owner);
  const code = codeOf(world.mail.sent[0].text);
  await owner.call({ type: 'emailRecovery', action: 'confirm', code });
  return { world, code };
}

type LostAccessState = { state: 'none' } | { state: 'waiting'; releaseAt: number | null } | { state: 'ready' };
const lostCheck = (x: Ext) => x.call<LostAccessState>({ type: 'lostAccess', action: 'check' });
const lostRequestNow = (x: Ext) => x.call({ type: 'lostAccess', action: 'request' });
// Simulates the account owner opening the mailed confirm link (a GET, now just a form) and submitting it, which starts the 24-hour wait.
async function confirmByEmail(world: World) {
  const token = decodeURIComponent(/t=([^&\s]+)/.exec(world.mail.sent.at(-1)!.text)![1]);
  await world.serve(new Request('https://vault.example/v1/lost/confirm', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `t=${encodeURIComponent(token)}`,
  }));
}
// Backdates the confirmed request's release time instead of a fake clock: the 24-hour wait is counted from real release_at, so this ends it early.
const releaseLostRequest = (world: World) => world.sqlite.exec(`UPDATE lost_request SET release_at = ${Date.now() - 1000}`);

test('a fresh device can request, wait, then open with the code and ends signed in with a new password', async () => {
  const { world, code } = await emailEnrolled();
  const fresh = extension(world);
  assert.deepEqual(await lostCheck(fresh), { state: 'none' });
  await lostRequestNow(fresh);
  assert.deepEqual(await lostCheck(fresh), { state: 'waiting', releaseAt: null });
  await confirmByEmail(world);
  const waiting = await lostCheck(fresh);
  assert.equal(waiting.state, 'waiting');
  assert.ok((waiting as { releaseAt: number }).releaseAt > Date.now());
  releaseLostRequest(world);
  assert.deepEqual(await lostCheck(fresh), { state: 'ready' });
  assert.equal(await fresh.call({ type: 'lostAccess', action: 'open', code, newPassword: NEW_PASSWORD }), null);
  assert.equal((await fresh.call<Status>({ type: 'status' })).state, 'unlocked');
  assert.deepEqual((await fresh.store.getSyncLocal()).accountKey, world.accountKey);
  assert.ok(!fresh.local.data.has('lostClaim'));
  assert.ok(!fresh.local.data.has('lostBlob'));
  await fresh.call({ type: 'lock', manual: true });
  await fresh.call({ type: 'unlock', password: NEW_PASSWORD });
  assert.equal((await fresh.call<Status>({ type: 'status' })).state, 'unlocked');
});

test('a device that recovered through lostAccessOpen reports enrolled from the server, not its own never-set local flag', async () => {
  const { world, code } = await emailEnrolled();
  const fresh = extension(world);
  await lostRequestNow(fresh);
  await confirmByEmail(world);
  releaseLostRequest(world);
  await lostCheck(fresh);
  assert.equal(await fresh.call({ type: 'lostAccess', action: 'open', code, newPassword: NEW_PASSWORD }), null);

  assert.equal(fresh.local.data.has('escrowBlob'), false);
  assert.deepEqual([(await emailStatus(fresh)).enrolled, (await emailStatus(fresh)).waitingForCode], [true, false]);
});

test('check before 24 hours reports waiting', async () => {
  const { world } = await emailEnrolled();
  const fresh = extension(world);
  await lostRequestNow(fresh);
  await confirmByEmail(world);
  const waiting = await lostCheck(fresh);
  assert.equal(waiting.state, 'waiting');
  assert.ok(typeof (waiting as { releaseAt: number | null }).releaseAt === 'number');
});

test('a wrong code leaves the claim and blob in place and says so in plain words', async () => {
  const { world } = await emailEnrolled();
  const fresh = extension(world);
  await lostRequestNow(fresh);
  await confirmByEmail(world);
  releaseLostRequest(world);
  assert.deepEqual(await lostCheck(fresh), { state: 'ready' });
  await assert.rejects(
    fresh.call({ type: 'lostAccess', action: 'open', code: 'AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA', newPassword: NEW_PASSWORD }),
    /isn't right/,
  );
  assert.ok(fresh.local.data.has('lostClaim'));
  assert.ok(fresh.local.data.has('lostBlob'));
  assert.deepEqual(await lostCheck(fresh), { state: 'ready' });
});

test('open without a ready blob is refused', async () => {
  const { world, code } = await emailEnrolled();
  const fresh = extension(world);
  await assert.rejects(fresh.call({ type: 'lostAccess', action: 'open', code, newPassword: NEW_PASSWORD }), /wait/i);
  await lostRequestNow(fresh);
  await assert.rejects(fresh.call({ type: 'lostAccess', action: 'open', code, newPassword: NEW_PASSWORD }), /wait/i);
  await confirmByEmail(world);
  await assert.rejects(fresh.call({ type: 'lostAccess', action: 'open', code, newPassword: NEW_PASSWORD }), /wait/i);
});

test('a failed request leaves an existing claim and blob untouched', async () => {
  const { world, code } = await emailEnrolled();
  const fresh = extension(world);
  await lostRequestNow(fresh);
  await confirmByEmail(world);
  releaseLostRequest(world);
  await lostCheck(fresh);
  const claimBefore = fresh.local.data.get('lostClaim');
  const blobBefore = fresh.local.data.get('lostBlob');
  world.online = false;
  await assert.rejects(lostRequestNow(fresh));
  world.online = true;
  assert.equal(fresh.local.data.get('lostClaim'), claimBefore);
  assert.equal(fresh.local.data.get('lostBlob'), blobBefore);
  assert.deepEqual(await lostCheck(fresh), { state: 'ready' });
  assert.equal(await fresh.call({ type: 'lostAccess', action: 'open', code, newPassword: NEW_PASSWORD }), null);
});

test('a request is refused once the existing claim is confirmed server-side, even if this device never re-checked', async () => {
  const { world } = await emailEnrolled();
  const fresh = extension(world);
  await lostRequestNow(fresh);
  await confirmByEmail(world);
  const claimBefore = fresh.local.data.get('lostClaim');
  await assert.rejects(lostRequestNow(fresh), /already confirmed/i);
  assert.equal(fresh.local.data.get('lostClaim'), claimBefore);
  assert.ok(!fresh.local.data.has('lostBlob'));
  releaseLostRequest(world);
  assert.deepEqual(await lostCheck(fresh), { state: 'ready' });
});

test('a request is refused once the existing claim is already released and ready to open', async () => {
  const { world, code } = await emailEnrolled();
  const fresh = extension(world);
  await lostRequestNow(fresh);
  await confirmByEmail(world);
  releaseLostRequest(world);
  await lostCheck(fresh);
  const claimBefore = fresh.local.data.get('lostClaim');
  const blobBefore = fresh.local.data.get('lostBlob');
  await assert.rejects(lostRequestNow(fresh), /already confirmed/i);
  assert.equal(fresh.local.data.get('lostClaim'), claimBefore);
  assert.equal(fresh.local.data.get('lostBlob'), blobBefore);
  assert.equal(await fresh.call({ type: 'lostAccess', action: 'open', code, newPassword: NEW_PASSWORD }), null);
});

test('lostAccess refuses to run while the vault is unlocked', async () => {
  const { world } = await emailEnrolled();
  const x = extension(world);
  await x.call({ type: 'setup', password: PASSWORD });
  for (const req of [{ action: 'request' }, { action: 'check' }, { action: 'open', code: 'x', newPassword: NEW_PASSWORD }]) {
    await assert.rejects(x.call({ type: 'lostAccess', ...req }), /already unlocked/);
  }
});

test('lostAccess is refused from a page', async () => {
  const { call } = await unlocked();
  for (const action of ['request', 'check', 'open']) {
    await assert.rejects(call({ type: 'lostAccess', action, code: 'x', newPassword: NEW_PASSWORD }, page('https://example.com')), /isn't allowed/);
  }
});

test('after open the old recovery key is the rotated one (the pasted blob key works, an earlier key does not)', async () => {
  const { world, code } = await emailEnrolled();
  const fresh = extension(world);
  await lostRequestNow(fresh);
  await confirmByEmail(world);
  releaseLostRequest(world);
  await lostCheck(fresh);
  const blob = fresh.local.data.get('lostBlob') as string;
  assert.equal(await fresh.call({ type: 'lostAccess', action: 'open', code, newPassword: NEW_PASSWORD }), null);
  const header = (await fresh.store.getHeader())!;
  const opened = await openEscrow(parseEmailCode(code)!, fromBase64(blob));
  assert.ok(await unlockWithRecovery(header, opened!.recoveryKey));
  assert.equal(await unlockWithRecovery(header, world.recoveryKey), null);
});

type EmailSignInState = { state: 'none' } | { state: 'waiting'; releaseAt: number | null } | { state: 'ready' };
const emailSignIn = <T = unknown>(x: Ext, action: string, over: object = {}) => x.call<T>({ type: 'emailSignIn', action, ...over });
// The owner opening the approve link from the newest sign-in mail and submitting its form.
async function approveByEmail(world: World) {
  const token = decodeURIComponent(/\/v1\/signin\/approve\?t=([^&\s]+)/.exec(world.mail.sent.at(-1)!.text)![1]);
  await world.serve(new Request('https://vault.example/v1/signin/approve', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `t=${encodeURIComponent(token)}`,
  }));
}

test('enrolling email recovery also uploads a sign-in blob that opens to the account key alone under the mailed code', async () => {
  const { world, code } = await emailEnrolled();
  const row = world.sqlite.prepare('SELECT blob FROM signin').get() as { blob: string };
  assert.deepEqual(await openSignin(parseEmailCode(code)!, fromBase64(row.blob)), world.accountKey);
});

test('a fresh device signs in with the email code and master password once the owner approves, and never types the account key', async () => {
  const { world, code } = await emailEnrolled();
  const fresh = extension(world);
  assert.deepEqual(await emailSignIn(fresh, 'check'), { state: 'none' });
  await emailSignIn(fresh, 'request');
  assert.match(world.mail.sent.at(-1)!.subject, /wants to sign in/);
  assert.deepEqual(await emailSignIn(fresh, 'check'), { state: 'waiting', releaseAt: null });
  await assert.rejects(emailSignIn(fresh, 'open', { code, password: PHONE_PASSWORD }), /approve/i);
  await approveByEmail(world);
  assert.deepEqual(await emailSignIn(fresh, 'check'), { state: 'ready' });
  assert.equal(await emailSignIn(fresh, 'open', { code, password: PHONE_PASSWORD }), null);
  assert.equal((await fresh.call<Status>({ type: 'status' })).state, 'unlocked');
  assert.deepEqual((await fresh.store.getSyncLocal()).accountKey, world.accountKey);
  assert.ok(!fresh.local.data.has('signinClaim'));
  assert.ok(!fresh.local.data.has('signinBlob'));
});

test('a wrong code or password leaves the released blob in place so the device can try again', async () => {
  const { world, code } = await emailEnrolled();
  const fresh = extension(world);
  await emailSignIn(fresh, 'request');
  await approveByEmail(world);
  await emailSignIn(fresh, 'check');
  await assert.rejects(emailSignIn(fresh, 'open', { code: 'AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA', password: PHONE_PASSWORD }), /code isn't right/);
  await assert.rejects(emailSignIn(fresh, 'open', { code, password: 'not the master password' }), /did not accept/);
  assert.ok(fresh.local.data.has('signinBlob'));
  assert.equal(await emailSignIn(fresh, 'open', { code, password: PHONE_PASSWORD }), null);
});

test('asking again never drops an approved sign-in, and a released blob stays usable after the server forgets it', async () => {
  const { world, code } = await emailEnrolled();
  const fresh = extension(world);
  await emailSignIn(fresh, 'request');
  await approveByEmail(world);
  await assert.rejects(emailSignIn(fresh, 'request'), /already approved/);
  assert.deepEqual(await emailSignIn(fresh, 'check'), { state: 'ready' });
  world.sqlite.exec('DELETE FROM signin_request');
  assert.deepEqual(await emailSignIn(fresh, 'check'), { state: 'ready' });
  assert.equal(await emailSignIn(fresh, 'open', { code, password: PHONE_PASSWORD }), null);
});

test('emailSignIn is refused from a page', async () => {
  const { call } = await unlocked();
  for (const action of ['request', 'check', 'open']) {
    await assert.rejects(call({ type: 'emailSignIn', action, code: 'x', password: PASSWORD }, page('https://example.com')), /isn't allowed/);
  }
});

// ---- Fingerprint: a touch before every fill, behind a toggle. The fake authenticator answers like a platform one, with or without PRF.
const PRF = new Uint8Array(32).fill(5);
function fakeFingerprint(o: { available?: boolean; prf?: boolean } = {}) {
  const f = {
    verifies: 0, enrolls: 0, allow: true,
    available: async () => o.available !== false,
    enroll: async () => (f.enrolls++, { credentialId: 'cred-1', ...(o.prf !== false && { prf: PRF }) }),
    verify: async (id: string) => (f.verifies++, f.allow && id === 'cred-1' ? { ...(o.prf !== false && { prf: PRF }) } : null),
  };
  return f;
}
const BANK = page('https://login.bank.com/signin');
const BANK_PASSWORD = login().password;
const fillBank = (s: { call<R>(req: object, ctx?: Ctx): Promise<R> }, id: string) => s.call<{ username: string; password: string }>({ type: 'fill', id }, BANK);
async function withFingerprint(o: { prf?: boolean } = {}) {
  const fp = fakeFingerprint(o);
  const device = deviceVault();
  const s = await unlocked(device, fp);
  const { id } = await add(s);
  await s.call({ type: 'fingerprintOn' });
  return { ...s, fp, device, id };
}

test('fingerprintStatus is unavailable when the port says so, and on is false until it is turned on', async () => {
  const s = await unlocked(deviceVault(), fakeFingerprint({ available: false }));
  assert.deepEqual(await s.call<FingerprintStatus>({ type: 'fingerprintStatus' }), { available: false, on: false, sealed: false });
  await assert.rejects(s.call({ type: 'fingerprintOn' }), /can't check a fingerprint/);
  const none = await unlocked(deviceVault());
  assert.equal((await none.call<FingerprintStatus>({ type: 'fingerprintStatus' })).available, false);
});

test('with the fingerprint on, each fill calls verify', async () => {
  const x = await withFingerprint({ prf: false });
  assert.equal(x.fp.verifies, 0);
  assert.equal((await fillBank(x, x.id)).password, BANK_PASSWORD);
  assert.equal((await fillBank(x, x.id)).password, BANK_PASSWORD);
  assert.equal(x.fp.verifies, 2);
});

test('a refused fingerprint refuses the fill and returns nothing', async () => {
  const x = await withFingerprint({ prf: false });
  x.fp.allow = false;
  await assert.rejects(fillBank(x, x.id), /Fingerprint not recognised/);
});

test('a page-context fill without a passing verify is refused, with PRF too', async () => {
  const x = await withFingerprint();
  await x.call({ type: 'lock' });
  x.fp.allow = false;
  await assert.rejects(fillBank(x, x.id), /Fingerprint not recognised/);
});

test('turning on with prf seals the keys and removes the device-sealed copy', async () => {
  const x = await withFingerprint();
  assert.deepEqual(await x.call<FingerprintStatus>({ type: 'fingerprintStatus' }), { available: true, on: true, sealed: true });
  assert.equal(await x.device.mode(), 'fingerprint');
  assert.equal(await x.device.loadKeys(), null);
  assert.ok(await x.device.loadKeys(PRF));
});

test('with prf, a fill after the popup locks opens the sealed copy from the same touch, and candidates stay locked', async () => {
  const x = await withFingerprint();
  await x.call({ type: 'lock' });
  assert.deepEqual(await x.call({ type: 'candidates' }, BANK), { locked: true, rows: [] });
  assert.equal((await fillBank(x, x.id)).password, BANK_PASSWORD);
});

test('turning on without prf keeps device mode and a fill still needs verify', async () => {
  const x = await withFingerprint({ prf: false });
  assert.equal((await x.call<FingerprintStatus>({ type: 'fingerprintStatus' })).sealed, false);
  assert.equal(await x.device.mode(), 'device');
  await x.call({ type: 'lock' });
  assert.equal((await x.call<{ rows: Row[] }>({ type: 'candidates' }, BANK)).rows.length, 1);
  x.fp.allow = false;
  await assert.rejects(fillBank(x, x.id), /Fingerprint not recognised/);
});

test('turning off needs a passing verify, and restores the device-sealed copy', async () => {
  const x = await withFingerprint();
  x.fp.allow = false;
  await assert.rejects(x.call({ type: 'fingerprintOff' }), /Fingerprint not recognised/);
  assert.equal((await x.call<FingerprintStatus>({ type: 'fingerprintStatus' })).on, true);
  x.fp.allow = true;
  await x.call({ type: 'fingerprintOff' });
  assert.equal((await x.call<FingerprintStatus>({ type: 'fingerprintStatus' })).on, false);
  assert.equal(await x.device.mode(), 'device');
  assert.ok(await x.device.loadKeys());
});

test('turning off with the master password works when the fingerprint is gone, and a wrong one changes nothing', async () => {
  const x = await withFingerprint();
  x.fp.allow = false;
  await assert.rejects(x.call({ type: 'fingerprintOff', password: `${PASSWORD} (wrong)` }), /isn't right/);
  assert.equal((await x.call<FingerprintStatus>({ type: 'fingerprintStatus' })).on, true);
  await x.call({ type: 'fingerprintOff', password: PASSWORD });
  assert.equal((await x.call<FingerprintStatus>({ type: 'fingerprintStatus' })).on, false);
  assert.equal(await x.device.mode(), 'device');
  assert.ok(await x.device.loadKeys());
});

test('master-password unlock still works while the fingerprint is on', async () => {
  const x = await withFingerprint();
  await x.call({ type: 'lock' });
  x.fp.allow = false;
  await x.call({ type: 'unlock', password: PASSWORD });
  assert.equal((await x.call<Status>({ type: 'status' })).state, 'unlocked');
});

test('unlockFingerprint opens the popup session, and a refused fingerprint does not', async () => {
  const x = await withFingerprint();
  await x.call({ type: 'lock' });
  x.fp.allow = false;
  await assert.rejects(x.call({ type: 'unlockFingerprint' }), /Fingerprint not recognised/);
  assert.equal((await x.call<Status>({ type: 'status' })).state, 'locked');
  x.fp.allow = true;
  await x.call({ type: 'unlockFingerprint' });
  assert.equal((await x.call<Status>({ type: 'status' })).state, 'unlocked');
  assert.equal((await x.call<{ rows: Row[] }>({ type: 'list' })).rows.length, 1);
});

test('a manual lock keeps the fingerprint-sealed copy, which still needs a touch to open', async () => {
  const x = await withFingerprint();
  await x.call({ type: 'lock', manual: true });
  assert.equal(await x.device.mode(), 'fingerprint');
  assert.equal((await fillBank(x, x.id)).password, BANK_PASSWORD);
});

test('export can be confirmed with the fingerprint instead of the password', async () => {
  const x = await withFingerprint({ prf: false });
  const out = await x.call<{ rows: number }>({ type: 'export', fingerprint: true });
  assert.equal(out.rows, 1);
  x.fp.allow = false;
  await assert.rejects(x.call({ type: 'export', fingerprint: true }), /Fingerprint not recognised/);
});

test('sync is paused, not failed, when keys are sealed and nothing is unlocked', async () => {
  const fp = fakeFingerprint();
  const x = extension(await newWorld(), undefined, fp);
  await signIn(x);
  await x.call({ type: 'fingerprintOn' });
  await x.call({ type: 'lock' });
  const paused = await x.call<SyncStatus>({ type: 'syncStatus' });
  assert.equal(paused.paused, true);
  await assert.rejects(x.call({ type: 'syncNow' }), /Unlock/);
  assert.notEqual((await x.call<SyncStatus>({ type: 'syncStatus' })).state, 'error');
  await x.call({ type: 'unlockFingerprint' });
  assert.equal((await x.call<SyncStatus>({ type: 'syncStatus' })).paused, false);
});

test('signing in with replace turns the fingerprint off, so no stale sealed key is left', async () => {
  const fp = fakeFingerprint();
  const x = extension(await newWorld(), undefined, fp);
  await x.call({ type: 'setup', password: PASSWORD });
  await x.call({ type: 'fingerprintOn' });
  await signIn(x, { replace: true });
  assert.equal((await x.call<FingerprintStatus>({ type: 'fingerprintStatus' })).on, false);
  assert.equal((await x.call<FingerprintStatus>({ type: 'fingerprintStatus' })).dropped, true, 'the popup is told it was turned off');
  await x.call({ type: 'fingerprintOn' });
  assert.equal((await x.call<FingerprintStatus>({ type: 'fingerprintStatus' })).dropped, undefined, 'turning it on again clears the note');
});

test('totpCode asks for the fingerprint too, and a refused check returns no code', async () => {
  const fp = fakeFingerprint({ prf: false });
  const s = await unlocked(deviceVault(), fp);
  const id = await addWithCode(s);
  await s.call({ type: 'fingerprintOn' });
  assert.deepEqual(await s.call<TotpState | null>({ type: 'totpCode', id }, BANK), codeAt(s.clock.t));
  assert.equal(fp.verifies, 1);
  fp.allow = false;
  await assert.rejects(s.call({ type: 'totpCode', id }, BANK), /Fingerprint not recognised/);
});

// A page's request for a code alone must not keep the popup's session unlocked.
test('a page asking for codes never holds off the auto-lock', async () => {
  const s = await unlocked(deviceVault());
  const id = await addWithCode(s);
  const base = s.timer.resets;
  for (let i = 0; i < 3; i++) assert.ok(await s.call<TotpState | null>({ type: 'totpCode', id }, page('https://login.bank.com/')));
  assert.equal(s.timer.resets, base);
});

// The detail screen asks again for the code at every rollover by itself: left open (the Import tab is a full tab), that must
// not keep the vault unlocked for good, while opening a login is still the owner's action.
test("the popup's code refresh never holds off the auto-lock, and opening a login still does", async () => {
  const s = await unlocked();
  const id = await addWithCode(s);
  const base = s.timer.resets;
  for (let i = 0; i < 3; i++) assert.ok((await s.call<Detail>({ type: 'get', id, refresh: true })).code);
  assert.equal(s.timer.resets, base);
  await s.call<Detail>({ type: 'get', id });
  assert.equal(s.timer.resets, base + 1);
});

// The worker answers messages concurrently: two tabs signing in at once, or a save on one tab while another is forgotten, must each keep the other's capture.
test('captures from two tabs at once are both kept, and forgetting one never drops another', async () => {
  const s = await unlocked();
  await Promise.all([
    s.call({ type: 'capture', username: 'ann', password: 'secret-1' }, page('https://shop.example.com/', 21)),
    s.call({ type: 'capture', username: 'bob', password: 'secret-2' }, page('https://mail.example.org/', 22)),
  ]);
  assert.equal((await s.call<Pending>({ type: 'pending', tabId: 21 }))?.username, 'ann');
  assert.equal((await s.call<Pending>({ type: 'pending', tabId: 22 }))?.username, 'bob');
  await Promise.all([
    s.call({ type: 'resolvePending', tabId: 21, action: 'dismiss' }),
    s.call({ type: 'capture', username: 'cy', password: 'secret-3' }, page('https://news.example.net/', 23)),
  ]);
  assert.equal(await s.call({ type: 'pending', tabId: 21 }), null);
  assert.equal((await s.call<Pending>({ type: 'pending', tabId: 22 }))?.username, 'bob');
  assert.equal((await s.call<Pending>({ type: 'pending', tabId: 23 }))?.username, 'cy');
});

// The phone's Saves.decide uses the same rule (username-cases.json), so a sign-in saved on either end updates the one synced login.
test('a captured username is matched as on the phone: case and edge spaces ignored, nothing else', async () => {
  const s = await unlocked();
  await add(s, { username: 'Me@Bank.com' });
  const at = page('https://login.bank.com/', 31);
  await s.call({ type: 'capture', username: ' me@bank.com\t', password: PW2 }, at);
  assert.equal((await s.call<Pending>({ type: 'pending', tabId: 31 })).intent, 'update');
  await s.call({ type: 'capture', username: 'me@bank.com​', password: PW2 }, at);
  assert.equal((await s.call<Pending>({ type: 'pending', tabId: 31 })).intent, 'new');
});

// capture-rules.ts picks the new password in the page; the worker then puts it on the login the form belongs to.
test('a changed password from a form with no username updates the site\'s one login, and never adds a login without a name', async () => {
  const s = await unlocked();
  const { id } = await add(s);
  const at = page('https://login.bank.com/account/password', 41);
  await s.call({ type: 'capture', username: '', password: PW2, change: true, current: PW1 }, at);
  assert.deepEqual(card(await s.call<Pending>({ type: 'pending', tabId: 41 })), { intent: 'update', host: 'login.bank.com', username: 'me', name: 'Bank', locked: false });
  await s.call({ type: 'resolvePending', tabId: 41, action: 'save' });
  assert.equal((await s.call<Detail>({ type: 'get', id })).password, PW2);
  assert.equal((await s.call<{ rows: Row[] }>({ type: 'list' })).rows.length, 1);

  // A named account still goes by its username; with two logins for the site and no name, it is offered as new, not guessed.
  await s.call({ type: 'capture', username: 'ME', password: 'pw-3', change: true }, at);
  assert.equal((await s.call<Pending>({ type: 'pending', tabId: 41 })).intent, 'update');
  await add(s, { username: 'other' });
  await s.call({ type: 'capture', username: '', password: 'pw-4', change: true, current: 'pw-3' }, at);
  assert.equal((await s.call<Pending>({ type: 'pending', tabId: 41 })).intent, 'new');
  // Without the change flag an empty username is an ordinary sign-in, as before.
  const lone = await unlocked();
  await add(lone);
  await lone.call({ type: 'capture', username: '', password: PW2, change: 'yes' }, at);
  assert.equal((await lone.call<Pending>({ type: 'pending', tabId: 41 })).intent, 'new');
});

// Same rule as the phone (username-cases.json "pick"): a case twin is never overwritten by a guess.
test('with "Bob" and "bob" saved, a sign-in updates the exact one, and a third spelling is offered as new', async () => {
  const s = await unlocked();
  const { id: lower } = await add(s, { username: 'bob' });
  const { id: upper } = await add(s, { username: 'Bob' });
  const at = page('https://login.bank.com/', 51);
  await s.call({ type: 'capture', username: 'Bob', password: PW2 }, at);
  await s.call({ type: 'resolvePending', tabId: 51, action: 'save' });
  assert.equal((await s.call<Detail>({ type: 'get', id: upper })).password, PW2);
  assert.equal((await s.call<Detail>({ type: 'get', id: lower })).password, PW1);
  await s.call({ type: 'capture', username: 'BOB', password: 'pw-3' }, at);
  assert.equal((await s.call<Pending>({ type: 'pending', tabId: 51 })).intent, 'new');
});

// A page can add hidden current- and new-password boxes of its own: without the saved password typed in, it gets only the "new login" card.
test('a change with no username names the site\'s login only when the typed current password is that login\'s saved one', async () => {
  const s = await unlocked();
  const { id } = await add(s);
  const at = page('https://login.bank.com/', 61);
  for (const current of [undefined, '', 'not-the-password', 42]) {
    await s.call({ type: 'capture', username: '', password: PW2, change: true, ...(current !== undefined && { current }) }, at);
    assert.deepEqual(card(await s.call<Pending>({ type: 'pending', tabId: 61 })), { intent: 'new', host: 'login.bank.com', username: '', name: null, locked: false }, String(current));
  }
  await s.call({ type: 'resolvePending', tabId: 61, action: 'save' });
  assert.equal((await s.call<Detail>({ type: 'get', id })).password, PW1);
  // The current password alone, without the change flag, proves nothing either.
  const fresh = await unlocked();
  await add(fresh);
  await fresh.call({ type: 'capture', username: '', password: PW2, current: PW1 }, at);
  assert.equal((await fresh.call<Pending>({ type: 'pending', tabId: 61 })).intent, 'new');
  await fresh.call({ type: 'capture', username: '', password: PW2, change: true, current: PW1 }, at);
  assert.equal((await fresh.call<Pending>({ type: 'pending', tabId: 61 })).intent, 'update');
  // A change form that names someone else is that person's new login, even when its current password is the saved one's.
  await fresh.call({ type: 'capture', username: 'someone-else', password: PW2, change: true, current: PW1 }, at);
  const other = await fresh.call<Pending>({ type: 'pending', tabId: 61 });
  assert.deepEqual([other.intent, other.username], ['new', 'someone-else']);
});
