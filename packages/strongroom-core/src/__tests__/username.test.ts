import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { pickUsername, sameUsername } from '../username.ts';

const cases = JSON.parse(readFileSync(new URL('../../../../apps/strongroom/modules/strongroom-vault/android/src/test/resources/username-cases.json', import.meta.url), 'utf8')) as {
  same: [string, string][];
  different: [string, string][];
  pick: { why: string; saved: string[]; typed: string; want: number | null }[];
};

test('usernames are the same on both ends: the phone reads these cases too', () => {
  assert.ok(cases.same.length >= 9 && cases.different.length >= 8);
  for (const [a, b] of cases.same) assert.ok(sameUsername(a, b) && sameUsername(b, a), JSON.stringify([a, b]));
  for (const [a, b] of cases.different) assert.ok(!sameUsername(a, b) && !sameUsername(b, a), JSON.stringify([a, b]));
});

test('a sign-in updates the exact username first, else the only near match, else nothing (shared cases)', () => {
  assert.ok(cases.pick.length >= 7);
  for (const c of cases.pick) assert.equal(pickUsername(c.saved, c.typed), c.want ?? -1, c.why);
});
