// The phone's JsonVectorsTest reads this same file, so both readers take or refuse exactly the same header and entry JSON.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { decodeEntry } from '../entry.ts';
import { headerFromJson } from '../format.ts';

const path = new URL('../../../../apps/strongroom/modules/strongroom-vault/android/src/test/resources/json-vectors.json', import.meta.url);
type Row = { why: string; text: string; ok: boolean };
const vectors = JSON.parse(readFileSync(path, 'utf8')) as { header: Row[]; entry: Row[] };

test('header JSON: strict and the same as the phone', () => {
  for (const row of vectors.header) assert.equal(headerFromJson(row.text) !== null, row.ok, row.why);
});

test('entry JSON: strict and the same as the phone', () => {
  for (const row of vectors.entry) assert.equal(decodeEntry(row.text) !== null, row.ok, row.why);
});
