/** Read-order tests (node --test): only the newest read may update the screen. */
import test from 'node:test';
import assert from 'node:assert/strict';

import { acceptResult, nextRequestId } from '../read-order.ts';

test('only the result of the newest request is accepted', () => {
  assert.equal(acceptResult(3, 3), true);
  assert.equal(acceptResult(3, 2), false);
  assert.equal(acceptResult(3, 1), false);
});

test('a slow read for an older period is dropped once a newer one started', () => {
  const latest = { current: 0 };
  const today = nextRequestId(latest);
  const month = nextRequestId(latest);
  // The month read lands first; the today read lands after it and must not replace it.
  assert.equal(acceptResult(latest.current, month), true);
  assert.equal(acceptResult(latest.current, today), false);
});

test('ids only go up, so an id is never reused', () => {
  const latest = { current: 0 };
  const ids = Array.from({ length: 5 }, () => nextRequestId(latest));
  assert.deepEqual(ids, [1, 2, 3, 4, 5]);
  assert.equal(latest.current, 5);
});

test('a result with an id that is not a whole number is never accepted', () => {
  assert.equal(acceptResult(1, Number.NaN), false);
  assert.equal(acceptResult(Number.NaN, Number.NaN), false);
  assert.equal(acceptResult(4, 5), false);
});
