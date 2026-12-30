import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { generatePassword, pickBelow, suggestionLength } from '../password-generator.ts';

// No message or comparison here prints a generated password, not even a failing one.
const kotlin = readFileSync(
  new URL('../../../../apps/strongroom/modules/strongroom-vault/android/src/main/java/expo/modules/strongroomvault/core/PasswordGenerator.kt', import.meta.url),
  'utf8',
);
const strings = (line: string) => [...(kotlin.split('\n').find((l) => l.includes(line)) ?? '').matchAll(/"([^"]+)"/g)].map((m) => m[1]!);
const SETS = [...strings('val LETTERS_AND_DIGITS ='), ...strings('val SYMBOLS =')];

test("a suggested password is the phone's kind: 20 characters from the phone's four sets, one of each at least", () => {
  assert.equal(SETS.length, 4, "the phone's character sets were not found");
  const all = new Set(SETS.join(''));
  const seen = new Set<string>();
  for (let i = 0; i < 500; i++) {
    const chars = [...generatePassword()];
    assert.equal(chars.length, 20);
    assert.ok(chars.every((c) => all.has(c)), 'a character the phone never uses');
    for (const set of SETS) assert.ok(chars.some((c) => set.includes(c)), 'a set is missing');
    for (const c of chars) seen.add(c);
  }
  assert.equal(seen.size, all.size, "a character of the phone's sets never comes up");
});

test('two suggestions differ', () => {
  assert.ok(generatePassword() !== generatePassword());
});

test('the length is kept between 8 and 64, and fits the smallest box it fills', () => {
  assert.deepEqual([3, 8, 32, 64, 500].map((n) => generatePassword(n).length), [8, 8, 32, 64, 64]);
  assert.deepEqual([[], [-1, -1], [100], [-1, 16], [30, 12], [8]].map((caps) => suggestionLength(caps)), [20, 20, 20, 16, 12, 8]);
  // A box under 8 gets none.
  assert.deepEqual([[7], [-1, 4], [0]].map((caps) => suggestionLength(caps)), [null, null, null]);
});

// 256 is no multiple of 62: a plain remainder would pick the first characters more often than the last.
test('a random byte that would favour the first characters is thrown away, never wrapped', () => {
  const bytes = (...values: number[]) => () => values.shift()!;
  assert.equal(pickBelow(62, bytes(247)), 61);
  assert.equal(pickBelow(62, bytes(248, 255, 3)), 3);
  assert.equal(pickBelow(64, bytes(255)), 63);
  assert.equal(pickBelow(1, bytes(200)), 0);
});

test('every place in the password can hold every kind of character', () => {
  const digitAt = new Set<number>();
  for (let i = 0; i < 2000 && digitAt.size < 8; i++) [...generatePassword(8)].forEach((c, at) => SETS[2]!.includes(c) && digitAt.add(at));
  assert.equal(digitAt.size, 8);
});
