import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';

import { createDeferredDelete } from '../undo.ts';

beforeEach(() => mock.timers.enable({ apis: ['setTimeout'] }));
afterEach(() => mock.timers.reset());

function make(ms = 5000) {
  const ran: string[] = [];
  const shown: Array<string | null> = [];
  const d = createDeferredDelete<string>({ ms, run: (i) => ran.push(i), onChange: (p) => shown.push(p) });
  return { d, ran, shown };
}

test('runs the delete only when the window closes', () => {
  const { d, ran } = make();
  d.schedule('a');
  mock.timers.tick(4999);
  assert.deepEqual(ran, []);
  assert.equal(d.pending(), 'a');
  mock.timers.tick(1);
  assert.deepEqual(ran, ['a']);
  assert.equal(d.pending(), null);
});

test('undo cancels and returns the item, and nothing runs later', () => {
  const { d, ran, shown } = make();
  d.schedule('a');
  assert.equal(d.undo(), 'a');
  mock.timers.tick(10000);
  assert.deepEqual(ran, []);
  assert.deepEqual(shown, ['a', null]);
  assert.equal(d.undo(), null);
});

test('a second delete commits the first at once and restarts the window', () => {
  const { d, ran } = make();
  d.schedule('a');
  mock.timers.tick(3000);
  d.schedule('b');
  assert.deepEqual(ran, ['a']);
  mock.timers.tick(4999);
  assert.deepEqual(ran, ['a']);
  mock.timers.tick(1);
  assert.deepEqual(ran, ['a', 'b']);
});

test('flush (leaving the screen) runs the waiting delete once', () => {
  const { d, ran } = make();
  d.schedule('a');
  d.flush();
  d.flush();
  mock.timers.tick(10000);
  assert.deepEqual(ran, ['a']);
});

test('discard drops the delete without running it', () => {
  const { d, ran } = make();
  d.schedule('a');
  d.discard();
  mock.timers.tick(10000);
  assert.deepEqual(ran, []);
  assert.equal(d.pending(), null);
});

test('a falsy item still counts as pending', () => {
  const ran: number[] = [];
  const d = createDeferredDelete<number>({ run: (i) => ran.push(i) });
  d.schedule(0);
  assert.equal(d.pending(), 0);
  mock.timers.tick(5000);
  assert.deepEqual(ran, [0]);
});
