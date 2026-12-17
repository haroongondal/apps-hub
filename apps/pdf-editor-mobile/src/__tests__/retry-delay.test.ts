import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { RunResult } from '@apps-hub/knowledge-core';

import { retryDelay } from '../nexus/retry-delay.ts';
import { workerPool } from '../nexus/worker-pool.ts';

test('each pause in a row waits longer, up to five minutes', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 50].map(retryDelay), [30_000, 60_000, 120_000, 300_000, 300_000, 300_000]);
});

test('a count below one is treated as the first pause', () => {
  assert.equal(retryDelay(0), 30_000);
  assert.equal(retryDelay(-3), 30_000);
});

function run(script: RunResult[], onPause: () => void) {
  const p = workerPool({
    size: 3,
    runNext: async () => {
      await new Promise((r) => setImmediate(r));
      return script.shift() ?? 'idle';
    },
    active: () => true,
    onTick: () => {},
    onIdle: () => {},
    onPause,
  });
  p.start();
  return async () => {
    while (p.running() > 0) await new Promise((r) => setImmediate(r));
  };
}

test('a kick that pauses tells the worker once, however many loops pause', async () => {
  let paused = 0;
  await run(['paused', 'paused', 'paused', 'ran'], () => paused++)();
  assert.equal(paused, 1);
});

test('a kick with no pause never asks for a retry', async () => {
  let paused = 0;
  await run(['ran', 'ran', 'ran'], () => paused++)();
  assert.equal(paused, 0);
});
