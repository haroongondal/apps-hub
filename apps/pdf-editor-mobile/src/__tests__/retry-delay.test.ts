import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import type { RunResult } from '@apps-hub/knowledge-core';

import { OFFLINE_CHECK_MS, retryDelay, retryTimer } from '../nexus/retry-delay.ts';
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

function phoneWithTimer(t: { mock: typeof import('node:test').mock }) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const phone = { offline: true, front: true, tries: 0 };
  const timer = retryTimer({ retry: () => phone.tries++, offline: () => phone.offline, active: () => phone.front });
  return { phone, timer, pass: (ms: number) => t.mock.timers.tick(ms) };
}

test('with no connection it looks every 15 seconds, sends nothing, and tries again as soon as there is one', (t) => {
  const { phone, timer, pass } = phoneWithTimer(t);
  timer.later();
  for (let i = 0; i < 40; i++) pass(OFFLINE_CHECK_MS);
  assert.equal(phone.tries, 0, 'ten minutes offline: AI hub was not called once');
  phone.offline = false;
  pass(OFFLINE_CHECK_MS - 1);
  assert.equal(phone.tries, 0);
  pass(1);
  assert.equal(phone.tries, 1);
  // the time offline did not count as pauses: the next wait is the first step again
  timer.later();
  pass(29_999);
  assert.equal(phone.tries, 1);
  pass(1);
  assert.equal(phone.tries, 2);
});

test('online, each pause in a row waits longer until something worked, and one timer runs at a time', (t) => {
  const { phone, timer, pass } = phoneWithTimer(t);
  phone.offline = false;
  timer.later();
  timer.later();
  pass(30_000);
  assert.equal(phone.tries, 1);
  timer.later();
  pass(30_000);
  assert.equal(phone.tries, 1, 'the second wait is a minute');
  pass(30_000);
  assert.equal(phone.tries, 2);
  timer.worked();
  timer.later();
  pass(30_000);
  assert.equal(phone.tries, 3, 'a job that ran starts the steps over');
});

test('nothing is tried while another app is in front, online or not', (t) => {
  const { phone, timer, pass } = phoneWithTimer(t);
  phone.front = false;
  timer.later();
  pass(OFFLINE_CHECK_MS);
  phone.offline = false;
  timer.later();
  pass(300_000);
  assert.equal(phone.tries, 0);
});

test('the worker uses that timer, and Stream looks again when a try starts', () => {
  const worker = readFileSync(path.join(import.meta.dirname, '../nexus/worker.ts'), 'utf8');
  assert.match(worker, /retryTimer\(\{\s*retry: \(\) => \{\s*emit\(\);[^\n]*\n\s*void kick\(\);\s*\},\s*offline: phoneOffline,/);
  assert.match(worker, /onPause: retry\.later/);
  assert.match(worker, /retry\.worked\(\);\s*emit\(\);/);
  assert.doesNotMatch(worker, /setTimeout/);
});
