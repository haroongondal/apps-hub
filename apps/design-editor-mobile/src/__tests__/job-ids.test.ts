import assert from 'node:assert/strict';
import { test } from 'node:test';
import { jobStamp } from '../media/job-ids.ts';

test('two jobs started in the same millisecond get different ids', () => {
  const fixed = () => 0.5;
  const a = jobStamp(5_000_000, fixed);
  const b = jobStamp(5_000_000, fixed);
  assert.notEqual(a, b);
  assert.match(a, /^\d+-[0-9a-z]{4}$/);
  assert.match(b, /^\d+-[0-9a-z]{4}$/);
});

test('a clock moved back never gives an id used earlier in the run', () => {
  const seen = new Set<string>();
  for (const now of [9_000_000, 9_000_000, 8_000_000, 8_999_999, 9_000_001]) {
    const id = jobStamp(now, () => 0);
    assert.ok(!seen.has(id), id);
    seen.add(id);
  }
});

test('the random letters keep ids apart across a restart, and stay safe for a folder name', () => {
  const values = [0, 0.999999, 0.1, 0.35];
  let i = 0;
  const id = jobStamp(1, () => values[i++ % values.length]);
  assert.match(id, /^\d+-0z3c$/);
  assert.match(`${id}-0`, /^[0-9a-z-]+$/);
});
