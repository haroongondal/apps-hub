// Autofill state machine: logins saved from the popup and from captured sign-ins, pages in tabs that navigate between the
// offer and the fill, and the popup's own offer. After every step the service must agree with an independent model of the
// documented rule (DESIGN §7): same registrable domain (a hand-written table here, not the public suffix code), or for a host
// with none the same host and port; a login saved over https never fills an http page. Page hosts come from the WHATWG URL
// parser, as Chrome canonicalises sender.url. On failure the seed and the steps so far are printed.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { loadPublicSuffixList, pickUsername } from 'strongroom-core';
import type { Header, RecordStore, StoredRecord } from 'strongroom-core';
import { createService } from '../service.ts';
import type { Ctx, Detail, KV, Pending, Row } from '../service.ts';

const android = '../../../strongroom/modules/strongroom-vault/android/src';
loadPublicSuffixList(readFileSync(new URL(`${android}/main/resources/public_suffix_list.dat`, import.meta.url), 'utf8'));

// hostname (as the URL parser gives it, without a trailing dot) -> registrable domain under the public suffix list, by hand.
const RD: Record<string, string | null> = {
  'bank.com': 'bank.com',
  'login.bank.com': 'bank.com',
  'www.login.bank.com': 'bank.com',
  'bank.com.evil.io': 'evil.io',
  'evilbank.com': 'evilbank.com',
  'xn--bnk-6cd.com': 'xn--bnk-6cd.com', // bаnk.com with a Cyrillic а
  'bank.co.uk': 'bank.co.uk',
  'a.bank.co.uk': 'bank.co.uk',
  'evil.co.uk': 'evil.co.uk',
  'co.uk': null,
  'github.io': null,
  'alice.github.io': 'alice.github.io',
  'bob.github.io': 'bob.github.io',
  'xn--bcher-kva.de': 'xn--bcher-kva.de',
  'www.xn--bcher-kva.de': 'xn--bcher-kva.de',
  'www.ck': 'www.ck', // !www.ck
  'b.ck': null, // *.ck
  'a.b.ck': 'a.b.ck',
  'city.kawasaki.jp': 'city.kawasaki.jp', // !city.kawasaki.jp
  'x.kawasaki.jp': null, // *.kawasaki.jp
  'y.x.kawasaki.jp': 'y.x.kawasaki.jp',
  'router.local': 'router.local',
  'intranet': null,
  '192.168.1.1': null,
  '192.168.1.10': null,
  '[::1]': null,
};
// What a page URL is written with; several spell one host (case, Unicode, a trailing dot, an IPv4 in octal).
const SPELLINGS: [string, string][] = [
  ['bank.com', 'bank.com'], ['BANK.com', 'bank.com'], ['bank.com.', 'bank.com'], ['login.bank.com', 'login.bank.com'],
  ['www.login.bank.com', 'www.login.bank.com'], ['bank.com.evil.io', 'bank.com.evil.io'], ['evilbank.com', 'evilbank.com'],
  ['bаnk.com', 'xn--bnk-6cd.com'], ['xn--bnk-6cd.com', 'xn--bnk-6cd.com'], ['bank.co.uk', 'bank.co.uk'], ['a.bank.co.uk', 'a.bank.co.uk'],
  ['evil.co.uk', 'evil.co.uk'], ['co.uk', 'co.uk'], ['github.io', 'github.io'], ['alice.github.io', 'alice.github.io'],
  ['bob.github.io', 'bob.github.io'], ['bücher.de', 'xn--bcher-kva.de'], ['WWW.Bücher.DE', 'www.xn--bcher-kva.de'],
  ['www.ck', 'www.ck'], ['b.ck', 'b.ck'], ['a.b.ck', 'a.b.ck'], ['city.kawasaki.jp', 'city.kawasaki.jp'], ['x.kawasaki.jp', 'x.kawasaki.jp'],
  ['y.x.kawasaki.jp', 'y.x.kawasaki.jp'], ['router.local', 'router.local'], ['intranet', 'intranet'], ['192.168.1.1', '192.168.1.1'],
  ['0300.0250.1.1', '192.168.1.1'], ['192.168.1.10', '192.168.1.10'], ['[::1]', '[::1]'],
];
const PORTS = ['', '', '', ':8443', ':8080', ':443', ':80'];
const TAILS = ['/', '/signin', '/a?next=https://bank.com/', '/#@bank.com', '/?u=x@bank.com', '\\@bank.com', ''];

type MSite = { https: boolean; hostname: string; port: string };

function rng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { next, int: (n: number) => Math.floor(next() * n), pick: <T>(xs: readonly T[]) => xs[Math.floor(next() * xs.length)] };
}
type R = ReturnType<typeof rng>;

function randomUrl(r: R): string {
  const [spelled] = r.pick(SPELLINGS);
  const scheme = r.pick(['https', 'https', 'http', 'HTTPS']);
  const userinfo = r.pick(['', '', '', 'me@', 'bank.com@', `${r.pick(SPELLINGS)[0]}:pw@`]);
  return `${scheme}://${userinfo}${spelled}${r.pick(PORTS)}${r.pick(TAILS)}`;
}

// The model's reading of a URL: Chrome's canonical host (WHATWG), default port gone, one trailing dot dropped.
function modelSite(url: string): MSite {
  const u = new URL(url);
  const hostname = u.hostname.replace(/\.$/, '');
  assert.ok(hostname in RD, `model table lacks ${hostname}`);
  return { https: u.protocol === 'https:', hostname, port: u.port };
}
const modelMatch = (saved: MSite, page: MSite): boolean => {
  if (saved.https && !page.https) return false;
  const a = RD[saved.hostname];
  const b = RD[page.hostname];
  return a !== null && b !== null ? a === b : a === null && b === null && saved.hostname === page.hostname && saved.port === page.port;
};

class MemoryStore implements RecordStore {
  header: Header | null = null;
  records = new Map<string, Uint8Array>();
  async getHeader() { return this.header; }
  async getRecords(): Promise<StoredRecord[]> { return [...this.records].map(([id, sealed]) => ({ id, sealed })); }
  async commit(change: { header?: Header; records?: StoredRecord[] }) {
    if (change.header) this.header = change.header;
    for (const rec of change.records ?? []) this.records.set(rec.id, rec.sealed);
  }
}
const memoryKv = (): KV => {
  const data = new Map<string, string>();
  return { get: async (k) => data.get(k), set: async (k, v) => void data.set(k, v), remove: async (k) => void data.delete(k) };
};
const LOW = { kdf: { memoryKiB: 1024, iterations: 1, parallelism: 1 }, floor: { memoryKiB: 8, iterations: 1, parallelism: 1 } };
const TTL = 30 * 60_000;
const USERNAMES = ['me', 'Me', 'you', ''];

type MLogin = { sites: MSite[]; username: string; password: string };
type Captured = { tab: number; url: string; username: string; password: string; at: number };
const MOST_WAITING = 8;
/** The site a sign-in waits for: one registrable domain, or this very address where there is none. */
const waitKey = (url: string) => {
  const s = modelSite(url);
  return RD[s.hostname] ?? `${s.hostname}:${s.port}`;
};

async function run(seed: number, steps: number) {
  const r = rng(seed);
  const clock = { t: 1_000_000 };
  const service = createService({ store: new MemoryStore(), session: memoryKv(), settings: memoryKv(), now: () => clock.t, resetAutoLock: () => {}, ...LOW });
  const call = <T>(req: object, ctx?: Ctx) => service.handle(req as never, ctx) as Promise<T>;
  const attempt = async <T>(req: object, ctx?: Ctx): Promise<T | 'refused'> => {
    try {
      return await call<T>(req, ctx);
    } catch (e) {
      if ((e as Error).name !== 'UserError' && !/isn't|not allowed|no longer/i.test(String((e as Error).message))) throw e;
      return 'refused';
    }
  };
  await call({ type: 'setup', password: 'a long master password' });

  const model = new Map<string, MLogin>();
  const tabs = new Map<number, string>([[1, randomUrl(r)], [2, randomUrl(r)]]);
  let captured: Captured[] = []; // oldest first; one per tab and site
  const log: string[] = [];
  let pwSeq = 0;
  const freshPassword = () => `pw-${seed}-${pwSeq++}-x`;
  const fillsOn = (id: string, url: string) => model.get(id)!.sites.some((s) => modelMatch(s, modelSite(url)));
  const expectedIds = (url: string) => [...model.keys()].filter((id) => fillsOn(id, url)).sort();
  const fail = (msg: string) => assert.fail(`seed ${seed}: ${msg}\nsteps:\n${log.join('\n')}`);

  async function check() {
    const rows = (await call<{ rows: Row[] }>({ type: 'list' })).rows;
    if (rows.length !== model.size) fail(`${rows.length} logins, model has ${model.size}`);
    for (const row of rows) {
      const m = model.get(row.id) ?? fail(`unknown login ${row.id}`);
      const d = await call<Detail>({ type: 'get', id: row.id });
      if (d.password !== m.password || d.username !== m.username) fail(`login ${row.id} changed outside the model`);
    }
  }

  async function capture(tab: number, username: string, password: string) {
    await call({ type: 'capture', username, password }, { url: tabs.get(tab)!, tabId: tab });
    const url = tabs.get(tab)!;
    captured = [...captured.filter((c) => clock.t - c.at <= TTL && !(c.tab === tab && waitKey(c.url) === waitKey(url))), { tab, url, username, password, at: clock.t }].slice(-MOST_WAITING);
  }

  for (let step = 0; step < steps; step++) {
    const tab = r.pick([1, 2]);
    const op = r.int(10);
    const ids = [...model.keys()];
    if (op === 0 || (op === 1 && ids.length === 0)) {
      // The popup's form: one or two website lines, or a bare host the popup reads as https.
      const urls = [randomUrl(r), ...(r.int(3) === 0 ? [randomUrl(r)] : [])];
      const bare = r.int(4) === 0;
      const lines = bare ? [new URL(urls[0]).host] : urls;
      const username = r.pick(USERNAMES);
      const password = freshPassword();
      log.push(`save ${JSON.stringify(lines)} ${JSON.stringify(username)}`);
      const { id } = await call<{ id: string }>({ type: 'save', id: null, login: { name: 'L', username, password, websites: lines.join('\n'), note: '' } });
      model.set(id, { sites: lines.map((l) => modelSite(bare ? `https://${l}` : l)), username, password });
    } else if (op === 1) {
      const url = randomUrl(r);
      log.push(`navigate tab ${tab} ${url}`);
      tabs.set(tab, url);
    } else if (op === 2) {
      const url = tabs.get(tab)!;
      log.push(`page candidates tab ${tab} ${url}`);
      const got = await call<{ locked: boolean; rows: Row[] }>({ type: 'candidates' }, { url, tabId: tab });
      const ids = got.rows.map((row) => row.id).sort();
      if (JSON.stringify(ids) !== JSON.stringify(expectedIds(url))) fail(`offered ${ids} on ${url}, model ${expectedIds(url)}`);
    } else if (op === 3 || op === 4) {
      // The popup offers what the tab showed when it opened; the page may move before the click, and the fill must follow the page.
      const shown = tabs.get(tab)!;
      const offered = (await call<{ rows: Row[] }>({ type: 'candidates', page: { url: shown, tabId: tab } })).rows.map((row) => row.id);
      if (JSON.stringify([...offered].sort()) !== JSON.stringify(expectedIds(shown))) fail(`popup offered ${offered} on ${shown}`);
      if (op === 4) tabs.set(tab, randomUrl(r));
      const id = offered.length > 0 && r.int(3) > 0 ? r.pick(offered) : ids.length > 0 ? r.pick(ids) : 'nope';
      const now = tabs.get(tab)!;
      log.push(`popup on ${shown}, fill ${id} on ${now}`);
      const got = await attempt<{ username: string; password: string }>({ type: 'fill', id }, { url: now, tabId: tab });
      const want = model.has(id) && fillsOn(id, now);
      if ((got !== 'refused') !== want) fail(`fill of ${id} on ${now}: ${got === 'refused' ? 'refused' : 'filled'}, model ${want}`);
      if (got !== 'refused' && got.password !== model.get(id)!.password) fail(`fill gave another login's password`);
      // The fill request never comes from the popup itself.
      if ((await attempt({ type: 'fill', id })) !== 'refused') fail('a fill without a page was answered');
    } else if (op === 5) {
      const reuse = ids.length > 0 && r.int(2) === 0 ? model.get(r.pick(ids))! : null;
      const username = reuse && r.int(2) === 0 ? reuse.username : r.pick(USERNAMES);
      log.push(`capture tab ${tab} ${tabs.get(tab)} ${JSON.stringify(username)}`);
      await capture(tab, username, freshPassword());
    } else if (op === 6 || op === 7) {
      // A sign-in navigates right after the capture; the card and the save stay with the page the password was typed on.
      if (op === 7) tabs.set(tab, randomUrl(r));
      // Without a username nothing names the login: only one that has the password already counts, and no other is replaced.
      const loginFor = (one: Captured) => {
        const forSite = [...model.entries()].filter(([, m]) => m.sites.some((s) => modelMatch(s, modelSite(one.url))));
        return forSite[one.username === '' ? forSite.findIndex(([, m]) => m.password === one.password) : pickUsername(forSite.map(([, m]) => m.username), one.username)];
      };
      // The newest of this tab; one whose password is saved already has nothing left to offer, and the next has its turn.
      captured = captured.filter((one) => one.tab !== tab || (clock.t - one.at <= TTL && loginFor(one)?.[1].password !== one.password));
      const c = captured.filter((one) => one.tab === tab).at(-1)!;
      const live = c !== undefined;
      const forget = () => void (captured = captured.filter((one) => one !== c));
      log.push(`pending tab ${tab}${live ? ` (captured on ${c.url})` : ''}`);
      const p = await call<Pending | null>({ type: 'pending', tabId: tab });
      const existing = live ? loginFor(c) : undefined;
      if (!live) {
        if (p !== null) fail(`a card with nothing captured: ${JSON.stringify(p)}`);
        continue;
      }
      if (p === null) fail('no card for a live capture');
      const capturedSite = modelSite(c.url);
      const shownHost = capturedSite.hostname + (capturedSite.port ? `:${capturedSite.port}` : '');
      if (p!.host !== shownHost) fail(`card host ${p!.host}, captured on ${shownHost}`);
      if (p!.intent !== (existing ? 'update' : 'new')) fail(`card intent ${p!.intent}, model ${existing ? 'update' : 'new'}`);
      if (r.int(3) === 0) {
        await call({ type: 'resolvePending', tabId: tab, action: 'dismiss' });
        forget();
        continue;
      }
      await call({ type: 'resolvePending', tabId: tab, action: 'save' });
      forget();
      if (existing) {
        existing[1].password = c.password;
      } else {
        const after = (await call<{ rows: Row[] }>({ type: 'list' })).rows.map((row) => row.id).filter((id) => !model.has(id));
        if (after.length !== 1) fail(`a save added ${after.length} logins`);
        model.set(after[0], { sites: [capturedSite], username: c.username, password: c.password });
      }
      // What was saved fills back where it was typed.
      const back = await attempt<{ password: string }>({ type: 'fill', id: existing?.[0] ?? [...model.keys()].at(-1)! }, { url: c.url, tabId: tab });
      if (back === 'refused' || back.password !== c.password) fail(`the saved sign-in does not fill back on ${c.url}`);
    } else if (op === 8) {
      clock.t += r.pick([1_000, 60_000, TTL + 1]);
      log.push(`clock +`);
    } else {
      // A fill for a random login from the page in the tab, as a page script could ask with any id it learnt.
      const id = ids.length > 0 ? r.pick(ids) : 'nope';
      const url = tabs.get(tab)!;
      log.push(`page fill ${id} on ${url}`);
      const got = await attempt<{ password: string }>({ type: 'fill', id }, { url, tabId: tab });
      const want = model.has(id) && fillsOn(id, url);
      if ((got !== 'refused') !== want) fail(`page fill of ${id} on ${url}: ${got === 'refused' ? 'refused' : 'filled'}, model ${want}`);
    }
    await check();
  }
}

test('autofill state machine: offers, fills and saves follow the documented rule through navigation between offer and fill', async () => {
  for (let seed = 1; seed <= 40; seed++) await run(seed, 45);
});

test('the model table agrees with the hand rule on a few anchors', () => {
  const s = (u: string) => modelSite(u);
  assert.equal(modelMatch(s('https://bank.com/'), s('https://login.bank.com/')), true);
  assert.equal(modelMatch(s('https://bank.com/'), s('http://bank.com/')), false);
  assert.equal(modelMatch(s('http://bank.com/'), s('https://bank.com/')), true);
  assert.equal(modelMatch(s('https://bank.com/'), s('https://bank.com.evil.io/')), false);
  assert.equal(modelMatch(s('https://bank.com/'), s('https://bаnk.com/')), false);
  assert.equal(modelMatch(s('https://alice.github.io/'), s('https://bob.github.io/')), false);
  assert.equal(modelMatch(s('https://192.168.1.1:8080/'), s('https://192.168.1.1/')), false);
  assert.equal(modelMatch(s('https://bank.com:8443/'), s('https://bank.com/')), true);
});
