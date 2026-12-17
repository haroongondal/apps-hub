// Shared URL-level vectors: 2,000 seeded (saved URL, page URL) pairs with the site each end reads and whether the login
// fills. host-vectors.json covers single hosts; these cover what wraps them (scheme, user info, ports, paths, whitespace)
// and the match rule on top. The phone's UrlMatchVectorsTest reads the same file, so the two must agree on every pair.
// xn--paypal-.com is left out: Node 22 reads it and the browser rules refuse it (host-vectors.json pins it).
// Regenerate with WRITE_URL_VECTORS=1 after a deliberate rule change (and say so in the commit).
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { test } from 'node:test';
import { matches, siteFromUrl } from '../matching.ts';
import type { Site } from '../entry.ts';
import { loadPublicSuffixList } from '../public-suffix.ts';

const android = '../../../../apps/strongroom/modules/strongroom-vault/android/src';
const file = new URL(`${android}/test/resources/url-match-vectors.json`, import.meta.url);
loadPublicSuffixList(readFileSync(new URL(`${android}/main/resources/public_suffix_list.dat`, import.meta.url), 'utf8'));

const SCHEMES = ['https://', 'https://', 'http://', 'HTTPS://', 'Http://', 'https:/', 'https:///', 'ftp://', ' https://', 'https:\\\\', ''];
const USERINFO = ['', '', '', 'me@', 'bank.com@', 'me:pw@', 'a@b@', ':@', '@'];
const HOSTS = [
  'bank.com', 'BANK.COM', 'bank.com.', 'login.bank.com', 'bank.com.evil.io', 'evilbank.com', 'bаnk.com', 'xn--bnk-6cd.com',
  'bank.co.uk', 'a.bank.co.uk', 'co.uk', 'github.io', 'alice.github.io', 'bob.github.io', 'bücher.de', 'WWW.Bücher.DE', 'www.ck',
  'b.ck', 'a.b.ck', 'city.kawasaki.jp', 'x.kawasaki.jp', 'router.local', 'intranet', '192.168.1.1', '0300.0250.1.1', '127.1',
  '0x7f.1', '1.2.3.4.5', 'bank.123', '[::1]', '[::FFFF:192.168.1.1]', '[::1', 'bank。com', 'ＢＡＮＫ.com', 'bank.com..', '.bank.com',
  'bank..com', 'bank_x.com', 'bank-.com', '-bank.com', `${'a'.repeat(64)}.com`, 'bank%2ecom', 'ba nk.com', 'straße.de', 'faß.de',
  'xn--a.com', '😀.example', 'exa­mple.com', 'bank.com​', '',
];
const PORTS = ['', '', '', ':443', ':80', ':8443', ':0', ':65535', ':65536', ':0443', ':', ':x'];
// Hand-picked edges the random rows rarely reach: the 253-character limit on a whole name (each label at most 63), and
// bracketed hosts that are not IPv6 addresses. Each is saved and visited as the same URL.
const LONG = (n: number) => `${'a'.repeat(63)}.${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(n - 4 - 3 * 64)}.com`;
const EDGES = [LONG(253), LONG(254), `${LONG(253)}.`, '[bank.com]', '[g::1]', '[::1]:8443', '[::1.2.3.4]', '[]', '[:]'];
const TAILS = ['', '/', '/signin', '?a=@evil.com', '#@evil.com', '\\@evil.com', '/@evil.com', ' ', '\t', '\n/next'];
const LEAD = ['', '', '', ' ', '\u001c', '﻿', '\t'];

function rng(seed: number) {
  let a = seed >>> 0;
  return <T>(xs: readonly T[]): T => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return xs[Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * xs.length)];
  };
}

type VectorRow = [saved: string, page: string, savedSite: string | null, pageSite: string | null, fills: boolean | null];
const show = (s: Site | null) => (s === null ? null : `${s.https ? 'https' : 'http'} ${s.host}`);

function generate(): VectorRow[] {
  const pick = rng(21);
  const url = (host: string) => `${pick(LEAD)}${pick(SCHEMES)}${pick(USERINFO)}${host}${pick(PORTS)}${pick(TAILS)}`;
  const rows: VectorRow[] = [];
  while (rows.length < 2000) {
    const host = pick(HOSTS);
    const saved = url(host);
    // Half the pages are on the saved host spelled the same, so the vectors hold many fills as well as refusals.
    const page = url(pick([host, pick(HOSTS)]));
    const a = siteFromUrl(saved);
    const b = siteFromUrl(page);
    // Pairs where both ends read are the ones that test the rule; keep most rows there.
    if ((a === null || b === null) && rows.length % 4 !== 0) continue;
    rows.push([saved, page, show(a), show(b), a && b ? matches([a], b) : null]);
  }
  return rows;
}

function edges(): VectorRow[] {
  return EDGES.map((host) => {
    const url = `https://${host}/`;
    const site = siteFromUrl(url);
    return [url, url, show(site), show(site), site ? matches([site], site) : null];
  });
}

test('URL match vectors: the extension reads and matches all 2,000 pairs and the edges as the shared file says', () => {
  const rows = generate();
  const edgeRows = edges();
  if (process.env.WRITE_URL_VECTORS === '1') {
    writeFileSync(file, `${JSON.stringify({ rows, edges: edgeRows }, null, 0).replace(/\],\[/g, '],\n[')}\n`);
  }
  const stored = JSON.parse(readFileSync(file, 'utf8')) as { rows: VectorRow[]; edges: VectorRow[] };
  assert.equal(stored.rows.length, 2000);
  const wrong = rows.filter((row, i) => JSON.stringify(row) !== JSON.stringify(stored.rows[i]));
  assert.deepEqual(wrong.slice(0, 5), [], `${wrong.length} disagreements`);
  assert.deepEqual(edgeRows, stored.edges);
});

test('the edges: a name over 253 characters and a bracketed host that is not an IPv6 address read as no site', () => {
  const [ok, tooLong, dotted, ...bracketed] = edges();
  assert.equal(ok[2], `https ${LONG(253)}`);
  assert.equal(LONG(253).length, 253);
  assert.equal(tooLong[2], null);
  assert.equal(dotted[2], `https ${LONG(253)}`, 'a trailing dot does not count toward the limit');
  // Bracketed hosts are only checked for IPv6 characters, not canonicalised: '[::1.2.3.4]' and '[:]' read as written, which
  // the browser never sends (it sends '[::102:304]' or refuses), so such a saved login matches no page: closed, not open.
  assert.deepEqual(bracketed.map((r) => r[2]), [null, null, 'https [::1]:8443', 'https [::1.2.3.4]', null, 'https [:]']);
});

test('the URL vectors exercise both answers and refusals', () => {
  const rows = generate();
  assert.ok(rows.filter((r) => r[4] === true).length > 300);
  assert.ok(rows.filter((r) => r[4] === false).length > 600);
  assert.ok(rows.filter((r) => r[2] === null).length > 200);
});
