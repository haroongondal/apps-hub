// The phone's ImportVectorsTest reads this same file, so both importers treat blank names and notes alike.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parseGoogleExport } from '../google-import.ts';
import { loadPublicSuffixList } from '../public-suffix.ts';

const android = '../../../../apps/strongroom/modules/strongroom-vault/android/src';
const read = (rel: string) => readFileSync(new URL(`${android}/${rel}`, import.meta.url), 'utf8');
loadPublicSuffixList(read('main/resources/public_suffix_list.dat'));
type Case = { why: string; csv: string; logins: [string, string][]; merged: number };
const { cases } = JSON.parse(read('test/resources/import-vectors.json')) as { cases: Case[] };

test('names and notes of only whitespace or format characters are blank, the same as on the phone', () => {
  for (const c of cases) {
    const r = parseGoogleExport(c.csv, 1);
    assert.deepEqual(r.logins.map((l) => [l.name, l.note]), c.logins, c.why);
    assert.equal(r.merged, c.merged, c.why);
  }
});
