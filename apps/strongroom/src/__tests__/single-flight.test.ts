import assert from 'node:assert/strict';
import test from 'node:test';
import { singleFlight } from '../single-flight.ts';

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => ((resolve = res), (reject = rej)));
  return { promise, resolve, reject };
}

test('a second tap while the scanner is open starts nothing', async () => {
  const flight = singleFlight();
  const scan = deferred<string | null>();
  let calls = 0;
  const first = flight(() => (calls++, scan.promise));
  assert.equal(flight(() => (calls++, Promise.resolve('second'))), null);
  assert.equal(calls, 1);
  scan.resolve('otpauth://totp/x');
  assert.equal(await first, 'otpauth://totp/x');
});

test('after the scan ends, cancelled or failed, the next tap starts one again', async () => {
  const flight = singleFlight();
  assert.equal(await flight(() => Promise.resolve(null)), null);
  await assert.rejects(flight(() => Promise.reject(new Error('That QR is not an authenticator code.')))!, /not an authenticator/);
  assert.equal(await flight(() => Promise.resolve('again')), 'again');
});

test('a call that throws before it starts does not leave the button stuck', async () => {
  const flight = singleFlight();
  await assert.rejects(
    flight(() => {
      throw new Error('no activity');
    })!,
    /no activity/,
  );
  assert.equal(await flight(() => Promise.resolve(1)), 1);
});
