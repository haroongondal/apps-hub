import assert from 'node:assert/strict';
import { test } from 'node:test';
import { passwordToSave } from '../capture-rules.ts';

const box = (value: string, autocomplete = '', typed = true) => ({ value, autocomplete, typed });

test('a plain sign-in saves its one password', () => {
  assert.deepEqual(passwordToSave([box('pw-1')]), { index: 0, change: false });
  assert.deepEqual(passwordToSave([box('pw-1', 'current-password')]), { index: 0, change: false });
  assert.deepEqual(passwordToSave([box(''), box('pw-1')]), { index: 1, change: false });
  assert.equal(passwordToSave([]), null);
  assert.equal(passwordToSave([box(''), box('')]), null);
});

test('a change form marked new-password saves the new password, never the current one', () => {
  assert.deepEqual(passwordToSave([box('old', 'current-password'), box('new', 'new-password'), box('new', 'new-password')]), { index: 1, change: true, current: 0 });
  assert.deepEqual(passwordToSave([box('old', 'current-password'), box('new', 'new-password')]), { index: 1, change: true, current: 0 });
  assert.deepEqual(passwordToSave([box('old'), box('new', 'section-x NEW-PASSWORD')]), { index: 1, change: true, current: 0 });
  assert.deepEqual(passwordToSave([box('new', 'new-password'), box('new', 'new-password')]), { index: 0, change: false });
});

test('a new password typed twice differently saves nothing', () => {
  assert.equal(passwordToSave([box('old', 'current-password'), box('new', 'new-password'), box('nwe', 'new-password')]), null);
  assert.equal(passwordToSave([box('old'), box('new'), box('nwe')]), null);
});

test('unmarked boxes: the last two matching are the new password and its repeat', () => {
  assert.deepEqual(passwordToSave([box('old'), box('new'), box('new')]), { index: 2, change: true, current: 0 });
  assert.deepEqual(passwordToSave([box('new'), box('new')]), { index: 1, change: false });
  assert.deepEqual(passwordToSave([box('old', 'current-password'), box('new'), box('new')]), { index: 2, change: true, current: 0 });
  assert.deepEqual(passwordToSave([box('old', 'current-password'), box('new')]), { index: 1, change: true, current: 0 });
});

test('when the new password cannot be told apart, nothing is saved rather than the current one', () => {
  assert.equal(passwordToSave([box('old'), box('new')]), null);
  assert.equal(passwordToSave([box('a'), box('b'), box('c'), box('c')]), null);
  assert.equal(passwordToSave([box('same', 'current-password'), box('same', 'current-password')]), null);
});

test('Urdu, Arabic and emoji passwords compare by their exact characters', () => {
  assert.deepEqual(passwordToSave([box('پرانا'), box('نیا۱۲۳'), box('نیا۱۲۳')]), { index: 2, change: true, current: 0 });
  assert.equal(passwordToSave([box('قديم'), box('نیا'), box('نيا')]), null);
  assert.deepEqual(passwordToSave([box('old', 'current-password'), box('🔑🔑', 'new-password'), box('🔑🔑', 'new-password')]), { index: 1, change: true, current: 0 });
});

// A page can add boxes and fill them from script; only what the person typed (or Strongroom filled) counts.
test('boxes the person never typed into are ignored, so a page cannot turn a sign-in into a change', () => {
  assert.deepEqual(passwordToSave([box('planted', 'current-password', false), box('typed', 'new-password'), box('typed', 'new-password')]), { index: 1, change: false });
  assert.deepEqual(passwordToSave([box('planted', '', false), box('typed')]), { index: 1, change: false });
  assert.equal(passwordToSave([box('planted', 'current-password', false), box('planted', 'new-password', false)]), null);
  assert.deepEqual(passwordToSave([box('old', 'current-password'), box('x', '', false), box('new', 'new-password')]), { index: 2, change: true, current: 0 });
});
