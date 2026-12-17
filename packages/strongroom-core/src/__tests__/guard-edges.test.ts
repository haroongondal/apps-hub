import assert from 'node:assert/strict';
import { test } from 'node:test';
import { KDF_FLOOR, equalBytes, kdfInRange, type KdfParams } from '../crypto.ts';
import { openEscrow, sealEscrow } from '../escrow.ts';
import { fromBase64 } from '../format.ts';
import { formatRecoveryKey } from '../recovery-key.ts';

// Edges a hand-run mutation pass (Wave 19) found untested: each test fails if its check is loosened by one.

const MAX: KdfParams = { memoryKiB: 1048576, iterations: 16, parallelism: 4 };
const axes = ['memoryKiB', 'iterations', 'parallelism'] as const;

test('kdfInRange takes each axis exactly at the floor and the ceiling, and not one past either', () => {
  assert.equal(kdfInRange(KDF_FLOOR), true);
  assert.equal(kdfInRange(MAX), true);
  for (const axis of axes) {
    assert.equal(kdfInRange({ ...KDF_FLOOR, [axis]: KDF_FLOOR[axis] - 1 }), false, `${axis} below the floor`);
    assert.equal(kdfInRange({ ...MAX, [axis]: MAX[axis] + 1 }), false, `${axis} above the ceiling`);
  }
  const floor: KdfParams = { memoryKiB: 65536, iterations: 3, parallelism: 2 };
  assert.equal(kdfInRange(floor, floor), true);
  for (const axis of axes) assert.equal(kdfInRange({ ...floor, [axis]: floor[axis] - 1 }, floor), false, `${axis} below a caller's floor`);
});

test('equalBytes is false when one array is a prefix of the other', () => {
  assert.equal(equalBytes(Uint8Array.of(1, 2), Uint8Array.of(1, 2)), true);
  assert.equal(equalBytes(Uint8Array.of(1), Uint8Array.of(1, 2)), false);
  assert.equal(equalBytes(new Uint8Array(0), Uint8Array.of(0)), false);
});

test('an escrow blob that opens to anything but 40 bytes is refused', async () => {
  const code = new Uint8Array(16).fill(7);
  const twenty = new Uint8Array(20).fill(1);
  assert.ok(await openEscrow(code, await sealEscrow(code, { recoveryKey: twenty, accountKey: twenty })));
  for (const [r, a] of [[19, 20], [20, 21], [0, 20]]) {
    const blob = await sealEscrow(code, { recoveryKey: new Uint8Array(r), accountKey: new Uint8Array(a) });
    assert.equal(await openEscrow(code, blob), null, `${r}+${a} bytes`);
  }
});

test('a recovery key of any length but 20 bytes cannot be formatted', () => {
  assert.equal(formatRecoveryKey(new Uint8Array(20)).replaceAll('-', '').length, 32);
  for (const n of [0, 19, 21, 32]) assert.throws(() => formatRecoveryKey(new Uint8Array(n)), /20 bytes/, String(n));
});

test('fromBase64 refuses the URL-safe alphabet with its own SyntaxError', () => {
  for (const s of ['ab-_', 'AB-C', '____']) assert.throws(() => fromBase64(s), (e: unknown) => e instanceof SyntaxError && e.message === 'bad base64', s);
});
