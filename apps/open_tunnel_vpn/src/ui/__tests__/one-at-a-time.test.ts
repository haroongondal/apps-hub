/** One-at-a-time tests (node --test): a double tap starts one tunnel, not two. */
import test from 'node:test';
import assert from 'node:assert/strict';

import { oneAtATime } from '../one-at-a-time.ts';

function gate() {
  let open!: () => void;
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { opened, open };
}

test('a second tap while the first start is still on its way starts nothing', async () => {
  const running = { current: false };
  const started: string[] = [];
  const g = gate();
  const first = oneAtATime(running, async () => {
    started.push('relay A');
    await g.opened;
    return 'A';
  });
  const second = oneAtATime(running, async () => {
    started.push('relay B');
    return 'B';
  });
  assert.equal(await second, undefined);
  g.open();
  assert.equal(await first, 'A');
  assert.deepEqual(started, ['relay A']);
});

test('once the first start returned, the next tap starts again', async () => {
  const running = { current: false };
  await oneAtATime(running, async () => 'A');
  assert.equal(running.current, false);
  assert.equal(await oneAtATime(running, async () => 'B'), 'B');
});

test('a start that throws still lets the next tap start, and the error reaches the caller', async () => {
  const running = { current: false };
  await assert.rejects(
    oneAtATime(running, async () => {
      throw new Error('relay gone');
    }),
    /relay gone/,
  );
  assert.equal(running.current, false);
  assert.equal(await oneAtATime(running, async () => 'C'), 'C');
});
