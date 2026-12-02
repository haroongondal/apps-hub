import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

// Inflow sits behind a fingerprint lock, but Android keeps a picture of the last screen for the recents list. Without this
// line that picture shows SMS, bank payments and health to anyone who opens recents on the unlocked phone, lock or not.
// Recents only, not FLAG_SECURE: the owner can still take a screenshot, and Deputy can still read Inflow's screens.
const activity = join(import.meta.dirname, '..', '..', 'android', 'app', 'src', 'main', 'java', 'com', 'haroon', 'inflow', 'MainActivity.kt');

test('the recents list never shows a picture of Inflow', () => {
  const source = readFileSync(activity, 'utf8');
  const onCreate = source.match(/override fun onCreate\(savedInstanceState: Bundle\?\) \{([\s\S]*?)\n  \}/)?.[1];
  assert.ok(onCreate, 'MainActivity.onCreate is missing');
  assert.match(onCreate, /^\s*setRecentsScreenshotEnabled\(false\)/m);
  assert.doesNotMatch(source, /FLAG_SECURE/);
});
