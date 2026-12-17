/**
 * TOTP (RFC 6238) and the `otpauth://totp/` URIs that carry its secrets — the TypeScript port of
 * the vault's Otp.kt (DESIGN §15.1). Both ends must refuse exactly the same URIs with the same
 * words, so every message and bound here mirrors Kotlin, and both compute the same codes from the
 * same RFC 4226 truncation.
 */

import { hmac } from '@noble/hashes/hmac.js';
import { sha1 } from '@noble/hashes/legacy.js';
import { sha256, sha512 } from '@noble/hashes/sha2.js';

export type Digest = 'SHA1' | 'SHA256' | 'SHA512';

/** A parsed `otpauth://totp/` URI, validated field by field. */
export type TotpUri = {
  /** The URI exactly as it was scanned; the vault stores this string. */
  raw: string;
  secret: Uint8Array;
  algorithm: Digest;
  digits: number;
  period: number;
  /** From the `issuer` parameter, else the label's prefix; control and format characters dropped (`raw` keeps them). */
  issuer: string | null;
  /** The label's account part, if any; control and format characters dropped (`raw` keeps them). */
  account: string | null;
};

export const MIN_SECRET_BYTES = 10; // 80 bits
export const MAX_SECRET_BYTES = 64; // 512 bits
export const MIN_PERIOD = 15;
export const MAX_PERIOD = 120;

/** A code and how long it stays valid — what the entry screen shows (§15.5). */
export type TotpState = { code: string; secondsLeft: number; period: number };

class OtpRefused extends Error {}

const bad = (why: string): never => {
  throw new OtpRefused(why);
};

/** null when the URI is not a valid TOTP URI. */
export function parseTotp(uri: string): TotpUri | null {
  try {
    return checked(uri);
  } catch (e) {
    if (e instanceof OtpRefused) return null;
    throw e;
  }
}

/** Why the URI is refused, or null when it parses. The scan screen shows this. */
export function totpRefusal(uri: string): string | null {
  try {
    checked(uri);
    return null;
  } catch (e) {
    if (e instanceof OtpRefused) return e.message;
    throw e;
  }
}

const HASHES = { SHA1: sha1, SHA256: sha256, SHA512: sha512 };

/** The 6 or 8 digit code for `unixSeconds`, e.g. "012345"; mirrors Kotlin's `Otp.code`. */
export function codeFor(totp: TotpUri, unixSeconds: number): string {
  // Kotlin divides Longs; Unix seconds and the counter stay exact as JS numbers well past any real date.
  let counter = Math.floor(unixSeconds / totp.period);
  const message = new Uint8Array(8);
  for (let i = 7; i >= 0; i--) {
    message[i] = counter % 256;
    counter = Math.floor(counter / 256);
  }
  const hash = hmac(HASHES[totp.algorithm], totp.secret, message);
  const offset = hash[hash.length - 1]! & 0x0f;
  // RFC 4226 dynamic truncation: the top bit is cleared, so the result cannot go negative.
  const binary = ((hash[offset]! & 0x7f) << 24) | ((hash[offset + 1]! & 0xff) << 16) | ((hash[offset + 2]! & 0xff) << 8) | (hash[offset + 3]! & 0xff);
  return String(binary % 10 ** totp.digits).padStart(totp.digits, '0');
}

/**
 * `codeFor` at `unixSeconds` plus the seconds left before the period turns over:
 * a fresh period starts at the full period, the last second reads 1 (never 0).
 */
export function totpState(totp: TotpUri, unixSeconds: number): TotpState {
  return { code: codeFor(totp, unixSeconds), secondsLeft: totp.period - (unixSeconds % totp.period), period: totp.period };
}

/** Convenience for callers that hold the stored string: null only if it stopped parsing (it was validated on save). */
export function totpCode(uri: string, unixSeconds: number): string | null {
  const totp = parseTotp(uri);
  return totp && codeFor(totp, unixSeconds);
}

// Kotlin's String.equals(ignoreCase) compares chars case-insensitively; uppercasing both matches it here.
const eqIgnoreCase = (a: string, b: string): boolean => a.toUpperCase() === b.toUpperCase();

const DIGESTS: readonly Digest[] = ['SHA1', 'SHA256', 'SHA512'];
const digestOf = (s: string): Digest | null => DIGESTS.find((d) => eqIgnoreCase(s, d)) ?? null;

// Kotlin's Char.isWhitespace (what it trims and filters on): Java's Character.isWhitespace plus every space separator, so the
// non-breaking U+00A0 and U+202F count; not JavaScript's \s, which also eats U+FEFF.
const WS = '\\t\\n\\x0B\\f\\r\\x1C-\\x1F \\u00A0\\u1680\\u2000-\\u200A\\u2028\\u2029\\u202F\\u205F\\u3000';
const LEFT_WS = new RegExp(`^[${WS}]+`);
const RIGHT_WS = new RegExp(`[${WS}]+$`);
const WS_GLOBAL = new RegExp(`[${WS}]`, 'g');
/** Kotlin's String.trim(): what the phone trims, so the extension trims the same characters. */
export const trim = (s: string): string => s.replace(LEFT_WS, '').replace(RIGHT_WS, '');
const BLANK = new RegExp(`^[${WS}\\p{Cf}]*$`, 'u');
/** Blank as both importers read a name or note: only (Kotlin's) whitespace and invisible format characters (\p{Cf}, such as U+FEFF). */
export const isBlankText = (s: string): boolean => BLANK.test(s);

// Kotlin String.toIntOrNull: an optional sign, then decimal digits, inside Int's range.
const intOrNull = (text: string): number | null => {
  if (!/^[+-]?[0-9]+$/.test(text)) return null;
  const n = Number(text);
  return Number.isSafeInteger(n) && n >= -2147483648 && n <= 2147483647 ? n : null;
};

/** A name as the screens show it: control (Cc) and format (Cf) characters, such as a NUL or a U+202E bidi override, dropped,
 * then trimmed; the stored URI keeps them. Mirrors Kotlin. */
const shown = (text: string): string | null => trim(text.replace(/[\p{Cc}\p{Cf}]/gu, '')) || null;

function checked(uri: string): TotpUri {
  const trimmed = trim(uri);
  const schemeEnd = trimmed.indexOf(':');
  if (schemeEnd <= 0 || !eqIgnoreCase(trimmed.slice(0, schemeEnd), 'otpauth')) {
    bad('This QR is not an authenticator code');
  }
  const rest = trimmed.slice(schemeEnd + 1);
  const afterSlashes = rest.startsWith('//') ? rest.slice(2) : rest;
  const typeEnd = afterSlashes.indexOf('/');
  if (typeEnd < 0) bad('This QR is not an authenticator code');
  const type = afterSlashes.slice(0, typeEnd);
  if (eqIgnoreCase(type, 'hotp')) bad('Counter-based codes are not supported');
  if (!eqIgnoreCase(type, 'totp')) bad('This QR is not an authenticator code');

  const body = afterSlashes.slice(typeEnd + 1);
  const queryStart = body.indexOf('?');
  if (queryStart < 0) bad('The QR holds no secret key');

  let secretText: string | null = null;
  let algorithm: Digest | null = null;
  let digits: number | null = null;
  let period: number | null = null;
  let issuerParam: string | null = null;
  for (const pair of body.slice(queryStart + 1).split('&')) {
    if (pair === '') continue;
    const eq = pair.indexOf('=');
    const key = eq < 0 ? pair : pair.slice(0, eq);
    const value = eq < 0 ? '' : percentDecode(pair.slice(eq + 1));
    switch (key.toLowerCase()) {
      case 'secret':
        if (secretText === null) secretText = value.replaceAll(' ', '');
        break;
      case 'algorithm':
        if (algorithm === null && value !== '') {
          algorithm = digestOf(value);
          if (algorithm === null) bad("The QR names an algorithm Strongroom doesn't know");
        }
        break;
      case 'digits':
        if (digits === null) {
          digits = intOrNull(value);
          if (digits === null) bad("The QR's digit count is not a number");
        }
        break;
      case 'period':
        if (period === null) {
          period = intOrNull(value);
          if (period === null) bad("The QR's period is not a number");
        }
        break;
      case 'issuer':
        if (issuerParam === null) issuerParam = shown(value);
        break;
      default:
        break; // unknown parameters are ignored (§15.1)
    }
  }
  const label = trim(percentDecode(body.slice(0, queryStart)));
  let issuer = issuerParam;
  if (issuer === null && label.includes(':')) issuer = shown(label.slice(0, label.indexOf(':')));

  const secret = decodeBase32(secretText ?? bad('The QR holds no secret key')) ?? bad("The QR's secret is not valid base32");
  if (secret.length < MIN_SECRET_BYTES) bad('The secret is too short (needs at least 80 bits)');
  if (secret.length > MAX_SECRET_BYTES) bad('The secret is too long (at most 512 bits)');
  const digitCount = digits ?? 6;
  const periodSeconds = period ?? 30;
  if (digitCount !== 6 && digitCount !== 8) bad('Digits must be 6 or 8');
  if (periodSeconds < MIN_PERIOD || periodSeconds > MAX_PERIOD) bad(`The period must be ${MIN_PERIOD}–${MAX_PERIOD} seconds`);

  const colon = label.indexOf(':');
  const account = shown(colon < 0 ? label : label.slice(colon + 1));
  return { raw: uri, secret, algorithm: algorithm ?? 'SHA1', digits: digitCount, period: periodSeconds, issuer, account };
}

/** RFC 4648 base32: case-insensitive, `=` padding optional, whitespace ignored, non-canonical trailing bits discarded. */
export function decodeBase32(text: string): Uint8Array | null {
  const chars = text.replace(WS_GLOBAL, '').replaceAll('=', '');
  if (chars.length === 0) return null;
  const out = new Uint8Array(Math.floor((chars.length * 5) / 8));
  let buffer = 0;
  let bits = 0;
  let next = 0;
  for (const c of chars) {
    const value = c >= 'A' && c <= 'Z'
      ? c.charCodeAt(0) - 65
      : c >= 'a' && c <= 'z'
      ? c.charCodeAt(0) - 97
      : c >= '2' && c <= '7'
      ? c.charCodeAt(0) - 50 + 26
      : -1;
    if (value < 0) return null;
    buffer = (buffer << 5) | value;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out[next++] = (buffer >> bits) & 0xff;
      buffer &= (1 << bits) - 1;
    }
  }
  return out;
}

// Percent-decoding for the label and parameter values: `+` stays a plus, malformed escapes fail.
// A char that is not escaped keeps its UTF-8 bytes (a lone surrogate becomes U+FFFD), as on the phone.
const HEX_ESCAPE = /^([+-]?)([0-9a-fA-F]+)$/;
// ignoreBOM keeps a leading U+FEFF as content, like Kotlin's String(bytes, UTF_8).
const UTF8 = new TextDecoder('utf-8', { ignoreBOM: true });
const UTF8_OUT = new TextEncoder();

function percentDecode(text: string): string {
  if (!text.includes('%')) return text;
  const bytes: number[] = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c !== '%') {
      const next = text.indexOf('%', i);
      const end = next < 0 ? text.length : next;
      for (const b of UTF8_OUT.encode(text.slice(i, end))) bytes.push(b);
      i = end;
      continue;
    }
    if (i + 2 >= text.length) bad('This QR is malformed');
    // Kotlin parses the two chars after % with toIntOrNull(16), sign included; the byte keeps the low 8 bits.
    const match = HEX_ESCAPE.exec(text.slice(i + 1, i + 3));
    const [sign, digits] = match === null ? bad('This QR is malformed') : [match[1], match[2]];
    let value = 0;
    for (const digit of digits) value = value * 16 + parseInt(digit, 16);
    bytes.push((sign === '-' ? -value : value) & 0xff);
    i += 3;
  }
  return UTF8.decode(new Uint8Array(bytes));
}
