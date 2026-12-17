import assert from 'node:assert/strict';
import test from 'node:test';
import { assertRowShape, decideCaller, defineShare, validateResult } from '../index.ts';

// Edges a hand-run mutation pass (Wave 19) found untested: each test fails if its guard is loosened.

const base = { authority: 'com.haroon.inflow.applink', columns: { id: 'long' }, description: 'Test share' } as const;

test('a share path that is not text is refused, not read as zero segments that all pass', () => {
  for (const path of [undefined, null, 42, ['items'], { toString: () => 'items' }]) {
    assert.throws(() => defineShare<{ id: number }>()({ ...base, path } as never), /share path/, String(path));
  }
});

test('a result status is exactly done, cancelled or failed', () => {
  for (const status of ['done', 'cancelled', 'failed']) assert.equal(validateResult({ status }).ok, true, status);
  for (const status of ['queued', 'started', 'ok', 'Done', 'DONE', 'done ', 'canceled', 'fail', '', null, undefined, 1, true]) {
    assert.equal(validateResult({ status }).ok, false, String(status));
  }
});

test('a result that is an array is refused even when it carries a status key', () => {
  const arr = Object.assign([], { status: 'done' });
  assert.deepEqual(Object.keys(arr), ['status']);
  assert.equal(validateResult(arr).ok, false);
  assert.equal(validateResult(Object.assign(['x'], { status: 'done' })).ok, false);
});

test('holding the permission must be exactly true: a truthy stand-in is no permission', () => {
  for (const holdsPermission of [1, 'true', 'yes', {}, [], 'false']) {
    assert.deepEqual(
      decideCaller({ isSelf: false, holdsPermission: holdsPermission as never, signatureMatches: true }),
      { allow: false, reason: 'no-permission' },
      JSON.stringify(holdsPermission),
    );
  }
  assert.deepEqual(decideCaller({ isSelf: false, holdsPermission: true, signatureMatches: true }), { allow: true, reason: 'ok' });
});

test('a long column holds only safe integers: 2^53 and past it are refused', () => {
  const share = defineShare<{ id: number }>()({ ...base, path: 'items' });
  assertRowShape(share, { id: Number.MAX_SAFE_INTEGER });
  assertRowShape(share, { id: -Number.MAX_SAFE_INTEGER });
  for (const id of [2 ** 53, -(2 ** 53), 2 ** 60, 1e300]) assert.throws(() => assertRowShape(share, { id }), /column id/, String(id));
});
