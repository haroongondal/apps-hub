import assert from 'node:assert/strict';
import { test } from 'node:test';
import { newestOnly, singleFlight } from '../timeline/latest.ts';

function gate<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((a, b) => { resolve = a; reject = b; });
  return { promise, resolve, reject };
}
const tick = () => new Promise(r => setTimeout(r, 0));

test('singleFlight: one request runs at a time, only the newest waiting one is kept, and a stale answer is dropped', async () => {
  const gates = { a: gate<string>(), c: gate<string>() } as Record<string, ReturnType<typeof gate<string>>>;
  const ran: string[] = [];
  const got: string[] = [];
  const call = singleFlight((arg: string) => { ran.push(arg); return gates[arg].promise; }, v => got.push(v));
  call('a'); call('b'); call('c');
  assert.deepEqual(ran, ['a']);
  gates.a.resolve('A');
  await tick();
  assert.deepEqual(ran, ['a', 'c']);
  assert.deepEqual(got, []);
  gates.c.resolve('C');
  await tick();
  assert.deepEqual(got, ['C']);
});

test('singleFlight: with nothing newer waiting the answer is delivered, with the argument it was asked for', async () => {
  const g = gate<string>();
  const got: [string, number][] = [];
  singleFlight((_: number) => g.promise, (v, arg) => got.push([v, arg]))(7);
  g.resolve('ok');
  await tick();
  assert.deepEqual(got, [['ok', 7]]);
});

test('singleFlight: a failure is reported only when nothing newer waits, and the next request still runs', async () => {
  const a = gate<string>();
  const b = gate<string>();
  const got: string[] = [];
  const failed: unknown[] = [];
  const call = singleFlight((arg: string) => (arg === 'a' ? a.promise : b.promise), v => got.push(v), e => failed.push(e));
  call('a'); call('b');
  a.reject(new Error('a failed'));
  await tick();
  assert.deepEqual(failed, []);
  b.reject(new Error('b failed'));
  await tick();
  assert.equal(failed.length, 1);
  assert.match(String(failed[0]), /b failed/);
  assert.deepEqual(got, []);
});

test('newestOnly: the keyframe for 1 s landing after the one for 65 s is dropped', () => {
  const reads = newestOnly();
  const at1 = reads.take(); // typing "1:05" asks for 1 s first
  const at65 = reads.take();
  assert.equal(at65(), true);
  assert.equal(at1(), false);
});

test('newestOnly: after drop no answer lands, and a later read lands again', () => {
  const reads = newestOnly();
  const before = reads.take();
  reads.drop(); // the start time was cleared
  assert.equal(before(), false);
  const next = reads.take();
  assert.equal(next(), true);
  assert.equal(before(), false);
});

test('newestOnly: a search for page 2 of the old words does not land after a new search', () => {
  const reads = newestOnly();
  const more = reads.take();
  const fresh = reads.take();
  assert.deepEqual([more(), fresh()], [false, true]);
});

test('newestOnly: a queue read answered after a job-finished event is dropped, so the job does not show as running again', () => {
  const reads = newestOnly();
  const read = reads.take(); // the Queue tab opened and asked for the whole list
  reads.drop(); // onQueue: the job finished, with the full new list
  assert.equal(read(), false);
});
