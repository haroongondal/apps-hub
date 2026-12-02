import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isPaused, pausedText, pickerRows } from '../pause.ts';

test('paused only while the end time is ahead', () => {
  assert.equal(isPaused(0, 1000), false);
  assert.equal(isPaused(1000, 1000), false);
  assert.equal(isPaused(1001, 1000), true);
});

test('the notice says how long is left, or that it waits for the owner', () => {
  assert.equal(pausedText(0, 5), '');
  assert.match(pausedText(5 + 3 * 60000, 5), /about 3 minutes more/);
  assert.match(pausedText(5 + 60000, 5), /about 1 minute more/);
  assert.match(pausedText(5 + 2 * 3600000, 5), /about 2 hours more/);
  assert.match(pausedText(Number.MAX_SAFE_INTEGER, 5), /until you resume/);
  assert.match(pausedText(Number.MAX_SAFE_INTEGER, 5), /bubble still pastes/);
});

test('the picker lists chosen apps first and filters by name or package', () => {
  const apps = [
    { pkg: 'com.b', label: 'Bank' },
    { pkg: 'com.a', label: 'Alpha' },
    { pkg: 'com.c', label: 'Chat' },
  ];
  assert.deepEqual(pickerRows(apps, ['com.c'], '').map((a) => a.pkg), ['com.c', 'com.a', 'com.b']);
  assert.deepEqual(pickerRows(apps, [], 'ban').map((a) => a.pkg), ['com.b']);
  assert.deepEqual(pickerRows(apps, [], 'COM.A').map((a) => a.pkg), ['com.a']);
});
