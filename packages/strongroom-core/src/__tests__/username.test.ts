import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { sameUsername } from '../username.ts';

const cases = JSON.parse(readFileSync(new URL('../../../../apps/strongroom/modules/strongroom-vault/android/src/test/resources/username-cases.json', import.meta.url), 'utf8')) as {
  same: [string, string][];
  different: [string, string][];
};

test('usernames are the same on both ends: the phone reads these cases too', () => {
  assert.ok(cases.same.length >= 9 && cases.different.length >= 8);
  for (const [a, b] of cases.same) assert.ok(sameUsername(a, b) && sameUsername(b, a), JSON.stringify([a, b]));
  for (const [a, b] of cases.different) assert.ok(!sameUsername(a, b) && !sameUsername(b, a), JSON.stringify([a, b]));
});
