import assert from 'node:assert/strict';
import test from 'node:test';
import { freshActive } from '../active-installs.ts';

const snapshot = [
  { packageName: 'com.haroon.inflow', bytes: 10, total: 100 },
  { packageName: 'com.haroon.halo', bytes: 5, total: 50 },
];

test('an install that finished while the active list was being read is not shown as downloading again', () => {
  // The SUCCESS for Inflow arrived after the read started and before it answered.
  const kept = freshActive(snapshot, new Set(['com.haroon.inflow']));
  assert.deepEqual(kept.map((e) => e.packageName), ['com.haroon.halo']);
});

test('a newer progress event wins over the older bytes in the read', () => {
  assert.deepEqual(freshActive(snapshot, new Set(['com.haroon.halo'])).map((e) => e.packageName), ['com.haroon.inflow']);
});

test('with nothing heard meanwhile the whole read is used, and an empty read stays empty', () => {
  assert.deepEqual(freshActive(snapshot, new Set()), snapshot);
  assert.deepEqual(freshActive([], new Set(['com.haroon.inflow'])), []);
});
