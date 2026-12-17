import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { normalizeForSearch } from '../../../../packages/library-core/src/normalize.ts';

// The same file is read by ClipSearchTest.kt, so the Kotlin fold cannot drift from normalize.ts without one of the two failing.
const vectors = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'search-vectors.json'), 'utf8')) as {
  fold: Array<{ in: string; out: string }>;
  match: Array<{ clip: string; query: string; hit: boolean }>;
};

test('every fold vector is what normalize.ts produces, including Urdu and Arabic', () => {
  assert.ok(vectors.fold.length >= 20);
  for (const v of vectors.fold) assert.equal(normalizeForSearch(v.in), v.out, JSON.stringify(v.in));
  assert.ok(vectors.fold.some((v) => v.in.includes('ي') && v.out.includes('ی')), 'an Arabic yeh vector');
  assert.ok(vectors.fold.some((v) => v.in.includes('ك') && v.out.includes('ک')), 'an Arabic kaf vector');
});

test('match cases are well formed', () => {
  assert.ok(vectors.match.length >= 10);
  assert.ok(vectors.match.some((m) => m.hit) && vectors.match.some((m) => !m.hit));
});
