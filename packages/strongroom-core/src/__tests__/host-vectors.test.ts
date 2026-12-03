// The phone's HostVectorsTest reads this same file: 6,000 seeded hosts with the answers of the browser's URL host rules, so
// the phone and the extension read every host the same. On Node 22, whose own URL parser (Ada 2.9.2) skips RFC 5893 for some
// labels, a few rows carry what Node gives instead; on a browser the extension gets the main answer.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { normalizeHost, registrableDomain, siteFromUrl } from '../matching.ts';
import { loadPublicSuffixList } from '../public-suffix.ts';

const android = '../../../../apps/strongroom/modules/strongroom-vault/android/src';
const read = (rel: string) => readFileSync(new URL(`${android}/${rel}`, import.meta.url), 'utf8');
loadPublicSuffixList(read('main/resources/public_suffix_list.dat'));
type Row = [string, string | null, string | null] | [string, string | null, string | null, string | null, string | null];
const { rows } = JSON.parse(read('test/resources/host-vectors.json')) as { rows: Row[] };

test('host fuzz vectors: the extension reads all 6,000 hosts as the vectors say', () => {
  assert.equal(rows.length, 6000);
  const wrong: string[] = [];
  for (const row of rows) {
    const [host, n, d] = row.length === 5 ? [row[0], row[3], row[4]] : row;
    if (normalizeHost(host) !== n || registrableDomain(host) !== d) wrong.push(JSON.stringify(row));
  }
  assert.deepEqual(wrong, [], `${wrong.length} disagreements`);
});

test('a Node-only row is always a host the browser rules refuse in a right-to-left domain, never anything else', () => {
  for (const row of rows.filter((r) => r.length === 5)) {
    assert.equal(row[1], null, row[0]);
    assert.notEqual(row[3], null, row[0]);
    assert.match(row[3]!, /xn--/, row[0]); // a right-to-left label is always encoded
  }
});

test('siteFromUrl trims what the phone trims: a leading byte-order mark is not whitespace', () => {
  assert.equal(siteFromUrl('﻿https://example.com'), null);
  assert.deepEqual(siteFromUrl('\u001C https://example.com  '), { https: true, host: 'example.com' });
});
