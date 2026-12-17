import assert from 'node:assert/strict';
import test from 'node:test';
import { acceptResult, nextRequestId } from '../read-order.ts';

test('a health read started before the owner turned on accessibility does not replace the read made on coming back', () => {
  const latest = { current: 0 };
  const pulled = nextRequestId(latest); // pull to refresh, then the owner opened Settings
  const back = nextRequestId(latest); // Store came back to the front
  let shown = '';
  for (const [id, text] of [[back, 'Deputy: all set'], [pulled, 'Deputy: needs a look']] as const) {
    if (acceptResult(latest.current, id)) shown = text;
  }
  assert.equal(shown, 'Deputy: all set');
});

test('only the newest read may end the busy state, and ids are never reused', () => {
  const latest = { current: 0 };
  const a = nextRequestId(latest);
  const b = nextRequestId(latest);
  assert.equal(acceptResult(latest.current, a), false);
  assert.equal(acceptResult(latest.current, b), true);
  assert.equal(acceptResult(latest.current, Number.NaN), false);
  assert.deepEqual([a, b], [1, 2]);
});
