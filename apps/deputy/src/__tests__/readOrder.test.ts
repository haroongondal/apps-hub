import { test } from 'node:test';
import assert from 'node:assert/strict';
import { acceptResult, nextRequestId } from '../readOrder.ts';

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

// The Apps tab's load: listApps can be slow, and a save or coming back to Deputy starts another.
function loader(latest: { current: number }, shown: string[]) {
  return async (read: Promise<string>) => {
    const mine = nextRequestId(latest);
    const value = await read;
    if (acceptResult(latest.current, mine)) shown.push(value);
  };
}

test('a list read before a trust change, landing after the read that follows it, is dropped', async () => {
  const latest = { current: 0 };
  const shown: string[] = [];
  const load = loader(latest, shown);
  const before = deferred<string>();
  const after = deferred<string>();
  const a = load(before.promise);
  const b = load(after.promise);
  after.resolve('Bank: read-only');
  await b;
  before.resolve('Bank: blocked');
  await a;
  assert.deepEqual(shown, ['Bank: read-only']);
});

test('leaving the tab drops a read in flight', async () => {
  const latest = { current: 0 };
  const shown: string[] = [];
  const slow = deferred<string>();
  const a = loader(latest, shown)(slow.promise);
  nextRequestId(latest);
  slow.resolve('late');
  await a;
  assert.deepEqual(shown, []);
});

test('only the newest whole-number id is accepted', () => {
  const latest = { current: 0 };
  assert.equal(nextRequestId(latest), 1);
  assert.equal(acceptResult(latest.current, 1), true);
  assert.equal(acceptResult(nextRequestId(latest), 1), false);
  assert.equal(acceptResult(Number.NaN, Number.NaN), false);
});
