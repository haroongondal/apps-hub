// Shared vectors of the entry and header JSON shapes older and newer builds write: a login from before codes (no totp), a pass
// from before expiry dates, a header from before the account key, a later build's extra keys and entry types, keys in any order
// and broken values. Each row is the stored text and what this reader keeps of it, written back by this encoder (null: refused).
// The phone's EntryShapeVectorsTest reads the same file, so both readers must keep, write back or refuse every row the same way:
// a record one side opens and the other drops would be lost on the next sync or edit.
// Regenerate with WRITE_SHAPE_VECTORS=1 only after a deliberate format change (and say so in the commit).
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { test } from 'node:test';
import { decodeEntry, encodeEntry } from '../entry.ts';
import { headerFromJson, headerToJson } from '../format.ts';

const file = new URL('../../../../apps/strongroom/modules/strongroom-vault/android/src/test/resources/entry-shape-vectors.json', import.meta.url);

function rng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { pick: <T>(xs: readonly T[]): T => xs[Math.floor(next() * xs.length)], chance: (p: number) => next() < p, int: (n: number) => Math.floor(next() * n) };
}
type Rng = ReturnType<typeof rng>;

const TEXT = ['', 'Bank', 'me@example.com', 'p@ss "w0rd" \\ ok', 'میرا پاس ورڈ', '🔑 key', 'line\nbreak', 'tab\there', '\u0001ctl', 'é', 'a'.repeat(80)];
const TOTP = [
  'otpauth://totp/Bank:me?secret=JBSWY3DPEHPK3PXP&issuer=Bank',
  'otpauth://totp/x?secret=JBSWY3DPEHPK3PXP&digits=8&period=60&algorithm=SHA256',
  'otpauth://hotp/x?secret=JBSWY3DPEHPK3PXP&counter=1',
  'otpauth://totp/x?secret=',
  'not a uri',
];
const CERT = ['a'.repeat(64), '0123456789abcdef'.repeat(4), 'A'.repeat(64), 'abc'];
const UPDATED = ['1764000000000', '0', '-5', '9007199254740991', '9007199254740992', '1.0', '1e3', '"1764000000000"', '01'];
const INT = ['null', '1', '12', '0', '13', '2031', '2147483647', '2147483648', '-2147483648', '"12"', '1.5'];
const DATE = ['"2027-03-31"', '"2027-02-30"', '"1999-12-31"', '"2027-3-31"', 'null', '7', '""'];
const EXTRA: [string, string][] = [['passkeys', '[]'], ['favorite', 'true'], ['folder', '"Work"'], ['tags', '["a","b"]'], ['v', '2']];

const str = (r: Rng) => JSON.stringify(r.pick(TEXT));
const site = (r: Rng) => `{"https":${r.pick(['true', 'false', '"true"'])},"host":${JSON.stringify(r.pick(['bank.com', 'login.bank.co.uk', 'xn--bcher-kva.de', '']))}}`;
const app = (r: Rng) => `{"pkg":${JSON.stringify(r.pick(['com.bank', 'pk.meezan']))},"certSha256":"${r.pick(CERT)}","domain":${r.pick(['null', '"bank.com"', '3'])}}`;
const list = (r: Rng, f: (r: Rng) => string) => `[${Array.from({ length: r.int(3) }, () => f(r)).join(',')}]`;

function fields(r: Rng): [string, string][] {
  const type = r.pick(['login', 'login', 'card', 'note', 'pass', 'pass', 'deleted', 'passkey']);
  const f: [string, string][] = [['type', JSON.stringify(type)]];
  switch (type) {
    case 'login':
      f.push(['name', str(r)], ['username', str(r)], ['password', str(r)], ['sites', list(r, site)], ['apps', list(r, app)], ['note', str(r)]);
      // From before codes: no totp key at all. Since: absent, a URI, or (from a broken writer) null or a non-string.
      if (r.chance(0.5)) f.push(['totp', r.chance(0.85) ? JSON.stringify(r.pick(TOTP)) : r.pick(['null', '5'])]);
      break;
    case 'card':
      f.push(['name', str(r)], ['holder', str(r)], ['number', JSON.stringify(r.pick(['4111111111111111', '', '5500 0000 0000 0004']))]);
      f.push(['expMonth', r.pick(INT)], ['expYear', r.pick(INT)], ['cvc', JSON.stringify(r.pick(['123', '']))], ['note', str(r)]);
      break;
    case 'note':
      f.push(['name', str(r)], ['text', str(r)]);
      break;
    case 'pass':
      f.push(['name', str(r)], ['code', str(r)], ['format', JSON.stringify(r.pick(['qr', 'code128', 'ean13', 'pdf417']))], ['note', str(r)]);
      // From before expiry dates: no key. Since: a day, or (broken) another value, which is dropped, not fatal.
      if (r.chance(0.6)) f.push(['expiresOn', r.pick(DATE)]);
      break;
    case 'passkey':
      f.push(['name', str(r)], ['rpId', '"bank.com"']);
      break;
  }
  f.push(['updatedAt', r.pick(UPDATED)]);
  // A later build's keys the readers must step over.
  if (r.chance(0.3)) f.push(r.pick(EXTRA));
  // A field an older or broken writer left out.
  if (r.chance(0.08)) f.splice(1 + r.int(f.length - 1), 1);
  return f;
}

function shuffle<T>(r: Rng, xs: T[]): T[] {
  const out = [...xs];
  for (let i = out.length - 1; i > 0; i--) {
    const j = r.int(i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function entryText(r: Rng): string {
  let f = fields(r);
  if (r.chance(0.3)) f = shuffle(r, f);
  const sp = r.chance(0.2) ? ' ' : '';
  return `{${f.map(([k, v]) => `"${k}":${sp}${v}`).join(`,${sp}`)}}`;
}

const B64 = (n: number, r: Rng) => Buffer.from(Array.from({ length: n }, () => r.int(256))).toString('base64');

function headerText(r: Rng): string {
  const f: [string, string][] = [
    ['version', r.pick(['1', '1', '1', '2', '0', '"1"'])],
    ['kdf', `{"memoryKiB":${r.pick(['19456', '65536', '2147483648', '1.0'])},"iterations":${r.pick(['2', '3', '0'])},"parallelism":${r.pick(['1', '4'])}}`],
    ['salt', JSON.stringify(r.chance(0.9) ? B64(16, r) : r.pick([B64(15, r), B64(16, r).replace(/=+$/, ''), '!!!!']))],
    ['passwordWrap', JSON.stringify(B64(60, r))],
    ['recoveryWrap', JSON.stringify(B64(60, r))],
  ];
  // Phase 1 headers have no accountKey; later ones carry true; a broken writer anything else.
  if (r.chance(0.4)) f.push(['accountKey', r.pick(['true', 'true', 'false', '"true"', 'null', '1'])]);
  if (r.chance(0.2)) f.push(['hint', '"later build"']);
  if (r.chance(0.05)) f.splice(r.int(f.length), 1);
  return `{${(r.chance(0.3) ? shuffle(r, f) : f).map(([k, v]) => `"${k}":${v}`).join(',')}}`;
}

type Row = [text: string, kept: string | null];

function generate(): { entries: Row[]; headers: Row[] } {
  const r = rng(22);
  const entries: Row[] = Array.from({ length: 2000 }, () => {
    const text = entryText(r);
    const e = decodeEntry(text);
    return [text, e === null ? null : encodeEntry(e)];
  });
  const headers: Row[] = Array.from({ length: 500 }, () => {
    const text = headerText(r);
    const h = headerFromJson(text);
    return [text, h === null ? null : headerToJson(h)];
  });
  return { entries, headers };
}

test('entry and header shape vectors: the extension keeps, writes back or refuses every row as the shared file says', () => {
  const now = generate();
  if (process.env.WRITE_SHAPE_VECTORS === '1') writeFileSync(file, `${JSON.stringify(now).replace(/\],\[/g, '],\n[')}\n`);
  const stored = JSON.parse(readFileSync(file, 'utf8')) as { entries: Row[]; headers: Row[] };
  assert.equal(stored.entries.length, 2000);
  assert.equal(stored.headers.length, 500);
  const wrong = [...now.entries, ...now.headers].filter((row, i) => JSON.stringify(row) !== JSON.stringify([...stored.entries, ...stored.headers][i]));
  assert.deepEqual(wrong.slice(0, 5), [], `${wrong.length} rows differ from the shared file`);
});

test('the shape vectors keep every older shape: a login without a code, a pass without a date, a header without the account key', () => {
  const { entries, headers } = generate();
  const kept = entries.filter((x) => x[1] !== null).map((x) => [JSON.parse(x[0]), JSON.parse(x[1]!)]);
  assert.ok(kept.some(([, k]) => k.type === 'login' && !('totp' in k)), 'a login without totp');
  assert.ok(kept.some(([, k]) => k.type === 'login' && 'totp' in k), 'a login with totp');
  assert.ok(kept.some(([, k]) => k.type === 'pass' && !('expiresOn' in k)), 'a pass without a date');
  assert.ok(kept.some(([, k]) => k.type === 'pass' && 'expiresOn' in k), 'a pass with a date');
  assert.ok(headers.some((h) => h[1] !== null && !h[1].includes('accountKey')) && headers.some((h) => h[1]?.includes('"accountKey":true')));
  assert.ok(entries.filter((x) => x[1] === null).length > 200, 'refusals');
  // Nothing an older build wrote is changed by reading it and writing it back, except a later build's extra keys and a
  // date that does not read: every field the reader knows comes back with the same value.
  for (const [o, k] of kept) {
    for (const key of Object.keys(k)) assert.deepEqual(k[key], o[key], `${key} of ${JSON.stringify(o)}`);
    for (const key of Object.keys(o)) {
      if (!(key in k)) assert.ok(EXTRA.some(([x]) => x === key) || key === 'expiresOn' || (key === 'totp' && o.totp === null), `dropped ${key} of ${JSON.stringify(o)}`);
    }
  }
  // Read, written back and read again: the same bytes.
  for (const [, k] of entries) if (k !== null) assert.equal(encodeEntry(decodeEntry(k)!), k);
  for (const [, k] of headers) if (k !== null) assert.equal(headerToJson(headerFromJson(k)!), k);
});
