import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const src = readFileSync(join(import.meta.dirname, '../DiagnosticsScreen.tsx'), 'utf8');

test('silence is reported as silence now, and a stopped Halo as not listening', () => {
  assert.doesNotMatch(src, /No sound has reached Halo yet/);
  assert.match(src, /idle: 'No sound right now\./);
  assert.match(src, /status\.running \? AUDIO_COPY\[status\.audio\] : 'Halo listens only while it is running\.'/);
});

test('Battery use shows its state like the permission rows', () => {
  assert.match(src, /title="Battery use"[\s\S]{0,200}status\.batteryUnrestricted \? 'No restrictions' : 'Limited'/);
});
