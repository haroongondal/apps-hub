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

test('an undone delete leaves no timer behind: the next delete gets its full window', () => {
  const { d, ran } = make();
  d.schedule('a');
  mock.timers.tick(3000);
  d.undo();
  d.schedule('b');
  mock.timers.tick(2000); // when a's window would have closed
  assert.deepEqual(ran, []);
  assert.equal(d.pending(), 'b');
  mock.timers.tick(3000);
  assert.deepEqual(ran, ['b']);
});

test('a delete that throws has already hidden the bar and is not retried', () => {
  const shown: Array<string | null> = [];
  let calls = 0;
  const d = createDeferredDelete<string>({ run: () => { calls++; throw new Error('disk full'); }, onChange: (p) => shown.push(p) });
  d.schedule('a');
  assert.throws(() => d.flush(), /disk full/);
  assert.deepEqual(shown, ['a', null]);
  assert.equal(d.pending(), null);
  d.flush();
  mock.timers.tick(10000);
  assert.equal(calls, 1);
});

test('the window is measured from the newest delete, with the injected timer', () => {
  const timers: Array<{ fn: () => void; ms: number }> = [];
  const ran: string[] = [];
  const d = createDeferredDelete<string>({ ms: 7000, run: (i) => ran.push(i), setTimer: (fn, ms) => timers.push({ fn, ms }), clearTimer: () => {} });
  d.schedule('a');
  assert.equal(timers[0].ms, 7000);
  d.undo();
  // A clearTimer that cannot cancel: the stale callback fires, but nothing is pending, so nothing runs.
  timers[0].fn();
  assert.deepEqual(ran, []);
});

test('a delete that fails puts the item back and reports a plain error once, with no retry', () => {
  const shown: Array<string | null> = [];
  const errors: Array<[string, string]> = [];
  let calls = 0;
  const d = createDeferredDelete<string>({
    run: () => { calls++; throw new Error('SQLITE_FULL'); },
    onChange: (p) => shown.push(p),
    onError: (item, e) => errors.push([item, (e as Error).message]),
  });
  d.schedule('a');
  mock.timers.tick(5000);
  assert.deepEqual(shown, ['a', null]); // no longer hidden: the screen shows it again
  assert.deepEqual(errors, [['a', 'SQLITE_FULL']]);
  assert.equal(d.pending(), null);
  mock.timers.tick(60000);
  d.flush();
  assert.equal(calls, 1);
});

test('a newer delete still gets its window when committing the older one fails', () => {
  const ran: string[] = [];
  const errors: string[] = [];
  const d = createDeferredDelete<string>({
    run: (i) => { if (i === 'a') throw new Error('locked'); ran.push(i); },
    onError: (item) => errors.push(item),
  });
  d.schedule('a');
  d.schedule('b');
  assert.deepEqual(errors, ['a']);
  assert.equal(d.pending(), 'b');
  assert.equal(d.undo(), 'b');
  assert.deepEqual(ran, []);
  // Without onError the failure still reaches the caller, but the newer delete is scheduled first.
  const bare = createDeferredDelete<string>({ run: (i) => { if (i === 'a') throw new Error('locked'); } });
  bare.schedule('a');
  assert.throws(() => bare.schedule('b'), /locked/);
  assert.equal(bare.pending(), 'b');
});

test('the screen hook reports a failed delete in plain words and clears it on the next remove or undo', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../undo-bar.tsx', import.meta.url), 'utf8');
  assert.match(src, /export const DELETE_FAILED_MESSAGE = 'Could not delete it, so it is back in the list\. Try again\.';/);
  assert.match(src, /onError: \(\) => setError\(DELETE_FAILED_MESSAGE\)/);
  assert.match(src, /remove: \(item: T\) => \{\s*setError\(null\);\s*controller\.schedule\(item\);/);
  assert.match(src, /undo: \(\) => \{\s*setError\(null\);\s*return controller\.undo\(\);/);
});
