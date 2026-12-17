// fixtures/reel-golden.json is what the Kotlin reel code is tested against; it must match the TypeScript planner.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { goldenText } from '../../tools/reel-golden.ts';

test('reel-golden.json is up to date (run node packages/media-core/tools/reel-golden.ts)', () => {
  assert.equal(readFileSync(new URL('../../fixtures/reel-golden.json', import.meta.url), 'utf8'), goldenText());
});
