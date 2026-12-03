import { test } from 'node:test';
import assert from 'node:assert/strict';
import { acceptResult, nextRequestId } from '../read-order.ts';

/** Runs reads that land in the order given, and returns what the screen ends up showing. */
function screenAfter(landing: number[], results: Record<number, string>, latest: { current: number }): string | null {
  let shown: string | null = null;
  for (const id of landing) if (acceptResult(latest.current, id)) shown = results[id];
  return shown;
}

test('a read from coming back to the app that lands after the read made after turning an app on is dropped', () => {
  const latest = { current: 0 };
  const onReturn = nextRequestId(latest); // started when the hub came to the front: Nexus still off
  const afterToggle = nextRequestId(latest); // started after setAppEnabled(Nexus, true) finished
  const results = { [onReturn]: 'Nexus off', [afterToggle]: 'Nexus on' };
  assert.equal(screenAfter([afterToggle, onReturn], results, latest), 'Nexus on');
  assert.equal(screenAfter([onReturn, afterToggle], results, latest), 'Nexus on');
});

test('a log read started before Clear does not bring the cleared requests back', () => {
  const latest = { current: 0 };
  const before = nextRequestId(latest);
  const afterClear = nextRequestId(latest);
  assert.equal(screenAfter([afterClear, before], { [before]: '12 requests', [afterClear]: 'none' }, latest), 'none');
});

test('ids only go up and a result with no whole-number id is never accepted', () => {
  const latest = { current: 0 };
  assert.deepEqual([nextRequestId(latest), nextRequestId(latest), nextRequestId(latest)], [1, 2, 3]);
  assert.equal(acceptResult(3, Number.NaN), false);
  assert.equal(acceptResult(Number.NaN, Number.NaN), false);
  assert.equal(acceptResult(3, 4), false);
});
