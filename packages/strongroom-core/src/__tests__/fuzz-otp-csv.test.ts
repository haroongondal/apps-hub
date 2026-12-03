// Seeded fuzzing of the otpauth parser, base32, the CSV reader and the Google import: never a stray exception, bounded work, and
// every value that comes out keeps the bounds the parsers promise.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { formatCsv } from '../chrome-export.ts';
import { parseCsv } from '../csv.ts';
import { ImportError, parseGoogleExport } from '../google-import.ts';
import { loadPublicSuffixList } from '../public-suffix.ts';
import { codeFor, decodeBase32, MAX_PERIOD, MAX_SECRET_BYTES, MIN_PERIOD, MIN_SECRET_BYTES, parseTotp, totpRefusal, totpState } from '../otp.ts';
import { junk, mutate, rng, timed, type Rng } from './fuzz.ts';

loadPublicSuffixList(
  readFileSync(new URL('../../../../apps/strongroom/modules/strongroom-vault/android/src/main/resources/public_suffix_list.dat', import.meta.url), 'utf8'),
);

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function base32(bytes: Uint8Array): string {
  let out = '';
  let buffer = 0;
  let bits = 0;
  for (const b of bytes) {
    buffer = (buffer << 8) | b;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += ALPHABET[(buffer >>> bits) & 31];
    }
    buffer &= (1 << bits) - 1;
  }
  if (bits > 0) out += ALPHABET[(buffer << (5 - bits)) & 31];
  return out;
}
const randomBytes = (r: Rng, n: number) => Uint8Array.from({ length: n }, () => r.int(256));

const REFUSALS = new Set([
  'This QR is not an authenticator code',
  'Counter-based codes are not supported',
  'The QR holds no secret key',
  "The QR names an algorithm Strongroom doesn't know",
  "The QR's digit count is not a number",
  "The QR's period is not a number",
  "The QR's secret is not valid base32",
  'The secret is too short (needs at least 80 bits)',
  'The secret is too long (at most 512 bits)',
  'Digits must be 6 or 8',
  `The period must be ${MIN_PERIOD}–${MAX_PERIOD} seconds`,
  'This QR is malformed',
]);

/** A URI from the otpauth grammar with each part sometimes broken. */
function otpUri(r: Rng): string {
  if (r.chance(0.4)) {
    // A valid URI, sometimes with one extra parameter, so the accepting path is fuzzed as hard as the refusals.
    const label = r.pick(['Example:me@example.com', 'گوگل:میرا', 'only', '%F0%9F%98%80:x', ' A : b ']);
    let uri = `otpauth://totp/${label}?secret=${base32(randomBytes(r, 10 + r.int(55)))}`;
    if (r.chance(0.5)) uri += `&${r.pick(['algorithm=SHA256', 'digits=8', 'period=60', 'issuer=%D8%A7', 'issuer=', 'x'])}`;
    return uri;
  }
  const scheme = r.pick(['otpauth', 'otpauth', 'OTPAUTH', 'otpauth-migration', 'otp', '', ' otpauth']);
  const sep = r.pick(['://', '://', ':', ':/', ':///']);
  const type = r.pick(['totp', 'totp', 'TOTP', 'tOtP', 'hotp', 'tot', '']);
  const label = r.pick(['', 'Example', 'Example:me@example.com', 'Ex%3Ample', 'گوگل:میرا', '😀:a', ' : ', junk(r, 6)]);
  const params: string[] = [];
  const n = r.int(7);
  for (let i = 0; i < n; i++) {
    switch (r.int(8)) {
      case 0:
      case 1: {
        const len = r.pick([0, 5, 9, 10, 20, 32, 64, 65, 80]);
        let s = base32(randomBytes(r, len));
        if (r.chance(0.2)) s = s.toLowerCase();
        if (r.chance(0.2)) s = s.replace(/(.{4})/g, '$1 ');
        if (r.chance(0.2)) s += '===';
        if (r.chance(0.1)) s = mutate(r, s);
        params.push(`secret=${s}`);
        break;
      }
      case 2:
        params.push(`algorithm=${r.pick(['SHA1', 'sha256', 'Sha512', 'MD5', '', 'ſha1', 'SHA-1'])}`);
        break;
      case 3:
        params.push(`digits=${r.pick(['6', '8', '7', '+6', '06', '٦', '', '2147483648', '-6'])}`);
        break;
      case 4:
        params.push(`period=${r.pick(['30', '15', '14', '120', '121', '+30', '-30', '', '1e2', '６０'])}`);
        break;
      case 5:
        params.push(`issuer=${r.pick(['Example', '', '%20', 'گوگل', 'A%3AB', junk(r, 5)])}`);
        break;
      case 6:
        params.push(r.pick(['', 'secret', 'x=y', 'counter=1', 'image=https://x/y.png']));
        break;
      default:
        params.push(junk(r, 6));
    }
  }
  let uri = `${scheme}${sep}${type}/${label}`;
  if (params.length > 0 || r.chance(0.8)) uri += `?${params.join('&')}`;
  return r.chance(0.3) ? mutate(r, uri, junk(r, 8)) : uri;
}

const trimmedOrNull = (s: string | null) => s === null || (s.length > 0 && s.trim() === s.trim() && s !== '');

test('otpauth fuzz: parse and refusal agree, refusals are known words, and parsed codes stay in bounds', () => {
  const r = rng(0x5eed0001);
  let parsed = 0;
  for (let i = 0; i < 4000; i++) {
    const uri = otpUri(r);
    const t = timed(1000, () => JSON.stringify(uri), () => parseTotp(uri));
    const why = totpRefusal(uri);
    assert.equal(t === null, why !== null, JSON.stringify(uri));
    if (t === null) {
      assert.ok(REFUSALS.has(why!), `unknown refusal ${JSON.stringify(why)} for ${JSON.stringify(uri)}`);
      continue;
    }
    parsed++;
    assert.equal(t.raw, uri);
    assert.ok(t.digits === 6 || t.digits === 8);
    assert.ok(Number.isInteger(t.period) && t.period >= MIN_PERIOD && t.period <= MAX_PERIOD);
    assert.ok(t.secret.length >= MIN_SECRET_BYTES && t.secret.length <= MAX_SECRET_BYTES);
    assert.ok(['SHA1', 'SHA256', 'SHA512'].includes(t.algorithm));
    assert.ok(trimmedOrNull(t.issuer) && trimmedOrNull(t.account), JSON.stringify(uri));
    // The secret survives its own canonical encoding.
    assert.deepEqual(decodeBase32(base32(t.secret)), t.secret);
    for (const at of [0, 59, 1_700_000_000, 4_102_444_800]) {
      const code = codeFor(t, at);
      assert.match(code, t.digits === 6 ? /^[0-9]{6}$/ : /^[0-9]{8}$/);
      const s = totpState(t, at);
      assert.ok(s.secondsLeft >= 1 && s.secondsLeft <= t.period);
    }
  }
  assert.ok(parsed > 400, `only ${parsed} parsed; the generator should reach the valid path often`);
});

test('base32 fuzz: never throws, the length follows the symbol count, and canonical text round-trips', () => {
  const r = rng(0x5eed0002);
  for (let i = 0; i < 3000; i++) {
    const bytes = randomBytes(r, r.int(80));
    const text = base32(bytes);
    assert.deepEqual(decodeBase32(text), bytes.length === 0 ? null : bytes);
    const noisy = mutate(r, text, junk(r, 4));
    const out = decodeBase32(noisy);
    // Only base32 symbols count; anything else in a text that decodes was padding or Kotlin whitespace (which includes U+001C-U+001F).
    const symbols = [...noisy].filter((c) => /^[A-Za-z2-7]$/.test(c));
    if (out !== null) {
      const rest = [...noisy].filter((c) => !/^[A-Za-z2-7=]$/.test(c));
      assert.ok(rest.every((c) => c.trim() === '' || /^[\x1C-\x1F]$/.test(c)) && !rest.includes('﻿'), JSON.stringify(noisy));
      assert.equal(out.length, Math.floor((symbols.length * 5) / 8));
    }
  }
});

test('the same seed gives the same otpauth corpus, so a failure reproduces', () => {
  const a = rng(7);
  const b = rng(7);
  for (let i = 0; i < 50; i++) assert.equal(otpUri(a), otpUri(b));
});

/** Rows of nasty cells for the CSV round trip. */
function rows(r: Rng): string[][] {
  const table = Array.from({ length: 1 + r.int(5) }, () => Array.from({ length: 1 + r.int(6) }, () => junk(r, 8)));
  // A leading byte-order mark is dropped on purpose (Excel writes one), so the first cell never starts with one here.
  table[0]![0] = table[0]![0]!.replace(/^\uFEFF+/, '');
  return table;
}

test('csv fuzz: formatCsv then parseCsv gives back every cell, and mutated text only ever throws the documented error', () => {
  const r = rng(0x5eed0003);
  for (let i = 0; i < 3000; i++) {
    const table = rows(r);
    const text = formatCsv(table);
    assert.deepEqual(parseCsv(text), table, JSON.stringify(text));
    const broken = mutate(r, text, formatCsv(rows(r)));
    try {
      const out = timed(1000, () => JSON.stringify(broken), () => parseCsv(broken));
      for (const row of out) assert.ok(row.length >= 1 && row.every((c) => typeof c === 'string'));
    } catch (e) {
      assert.equal((e as Error).message, 'a quoted field never ends', JSON.stringify(broken));
    }
  }
});

test('csv: a long file with many quotes parses in linear time', () => {
  const text = formatCsv(Array.from({ length: 20_000 }, (_, i) => [`"${i}"`, 'a,b', 'x\ny']));
  const out = timed(2000, () => 'big csv', () => parseCsv(text));
  assert.equal(out.length, 20_000);
});

const GOOGLE = formatCsv([
  ['name', 'url', 'username', 'password', 'note'],
  ['Example', 'https://example.com/login', 'me@example.com', 'p,"ss', 'line1\nline2'],
  ['', 'https://accounts.google.com', 'me', 'pw', ''],
  ['App', 'android://AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=@com.example.app/', 'me', 'pw', ''],
  ['Raw', 'not a url', 'me', 'pw', ''],
  ['Example', 'https://example.com/', 'me@example.com', 'other', ''],
]);
const STRONGROOM = formatCsv([
  ['name', 'url', 'username', 'password', 'note', 'type', 'totp', 'app_domain'],
  ['Site', 'https://example.org', 'me', 'pw', '', 'login', `otpauth://totp/Site:me?secret=${'A'.repeat(32)}`, ''],
  ['Card', '', '', '', 'n', 'card', '', ''],
]);

test('google import fuzz: only ImportError, and every login keeps a readable shape', () => {
  const r = rng(0x5eed0004);
  for (let i = 0; i < 2500; i++) {
    let text = r.chance(0.5) ? GOOGLE : STRONGROOM;
    const steps = 1 + r.int(3);
    for (let s = 0; s < steps; s++) text = mutate(r, text, r.chance(0.5) ? GOOGLE : STRONGROOM);
    let result;
    try {
      result = timed(1000, () => JSON.stringify(text), () => parseGoogleExport(text, 1_700_000_000_000));
    } catch (e) {
      assert.ok(e instanceof ImportError, `${(e as Error).message} for ${JSON.stringify(text)}`);
      continue;
    }
    assert.ok(result.merged >= 0 && result.flagged >= 0 && result.flagged <= result.logins.length);
    for (const l of result.logins) {
      assert.equal(l.type, 'login');
      for (const k of ['name', 'username', 'password', 'note'] as const) assert.equal(typeof l[k], 'string');
      for (const s of l.sites) assert.ok(typeof s.https === 'boolean' && s.host.length > 0);
      for (const a of l.apps) assert.match(a.certSha256, /^[0-9a-f]{64}$/);
      if (l.totp !== undefined) assert.notEqual(parseTotp(l.totp), null);
    }
  }
});
