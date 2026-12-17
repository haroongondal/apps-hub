import assert from 'node:assert/strict';
import { test } from 'node:test';

import { acceptResult, nextRequestId } from '../library/read-order.ts';

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

// The item screen's load as it now runs: read, then set only if still the newest.
function loader(latest: { current: number }, shown: string[]) {
  return async (read: Promise<string>) => {
    const mine = nextRequestId(latest);
    const value = await read;
    if (acceptResult(latest.current, mine)) shown.push(value);
  };
}

test('an older read that lands last does not overwrite the newer one', async () => {
  const latest = { current: 0 };
  const shown: string[] = [];
  const load = loader(latest, shown);
  const old = deferred<string>();
  const fresh = deferred<string>();
  const a = load(old.promise); // started before the minutes were saved
  const b = load(fresh.promise); // started by the queue change after they were
  fresh.resolve('minutes saved');
  await b;
  old.resolve('no minutes, not making');
  await a;
  assert.deepEqual(shown, ['minutes saved']);
});

test('reads that land in order all show, the last one last', async () => {
  const latest = { current: 0 };
  const shown: string[] = [];
  const load = loader(latest, shown);
  await load(Promise.resolve('one'));
  await load(Promise.resolve('two'));
  assert.deepEqual(shown, ['one', 'two']);
});

test('leaving the screen takes an id, so a read in flight is dropped', async () => {
  const latest = { current: 0 };
  const shown: string[] = [];
  const load = loader(latest, shown);
  const slow = deferred<string>();
  const a = load(slow.promise);
  nextRequestId(latest); // unmount
  slow.resolve('late');
  await a;
  assert.deepEqual(shown, []);
});

test('ids only go up and only a whole number can be accepted', () => {
  const latest = { current: 0 };
  assert.equal(nextRequestId(latest), 1);
  assert.equal(nextRequestId(latest), 2);
  assert.equal(acceptResult(2, 2), true);
  assert.equal(acceptResult(2, 1), false);
  assert.equal(acceptResult(Number.NaN, Number.NaN), false);
  assert.equal(acceptResult(2.5, 2.5), false);
});
