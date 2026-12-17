import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { APPS } from '../apps.ts';

// Every Store app ships arm64 only (the phone is arm64; four ABIs roughly doubled each APK).
// A fresh Expo prebuild writes all four back into gradle.properties, so this pins it.
test('every releasable Android app builds arm64-v8a only', () => {
  for (const [id, app] of Object.entries(APPS)) {
    const file = new URL(`../../../../${app.dir}/android/gradle.properties`, import.meta.url);
    if (!existsSync(file)) continue;
    const line = readFileSync(file, 'utf8').split('\n').find((l) => l.startsWith('reactNativeArchitectures='));
    assert.equal(line, 'reactNativeArchitectures=arm64-v8a', `${id}: ${app.dir}/android/gradle.properties`);
  }
});
