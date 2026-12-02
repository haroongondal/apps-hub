import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatSize, meteredAsk } from '../download-size.ts';

test('sizes read as plain megabytes and never as 0', () => {
  assert.equal(formatSize(59_300_000), '59 MB');
  assert.equal(formatSize(84_600_000), '85 MB');
  assert.equal(formatSize(1), '1 MB');
});

test('no question on Wi-Fi or with nothing to download', () => {
  assert.equal(meteredAsk(false, [{ name: 'Inflow', sizeBytes: 59_000_000 }]), null);
  assert.equal(meteredAsk(true, []), null);
});

test('one app asks with its own size', () => {
  const ask = meteredAsk(true, [{ name: 'Inflow', sizeBytes: 59_000_000 }])!;
  assert.equal(ask.message, 'This is 59 MB on mobile data. Download now or wait for Wi-Fi?');
  assert.equal(ask.confirm, 'Download now');
  assert.equal(ask.cancel, 'Wait for Wi-Fi');
});

test('an update queue asks once with the total', () => {
  const ask = meteredAsk(true, [
    { name: 'A', sizeBytes: 59_000_000 },
    { name: 'B', sizeBytes: 84_000_000 },
  ])!;
  assert.equal(ask.message, 'These 2 updates are 143 MB on mobile data. Download now or wait for Wi-Fi?');
});

test('a missing size never shows a made-up number', () => {
  assert.equal(meteredAsk(true, [{ name: 'A', sizeBytes: null }])!.message, 'This download uses mobile data. Download now or wait for Wi-Fi?');
  assert.match(meteredAsk(true, [{ name: 'A', sizeBytes: 10_000_000 }, { name: 'B', sizeBytes: null }])!.message, /at least 10 MB/);
});
