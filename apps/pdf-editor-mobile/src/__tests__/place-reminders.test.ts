import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { describePlace, formatRadius } from '../places/describe.ts';

test('radii read as metres below a kilometre and in km above', () => {
  assert.equal(formatRadius(100), '100 m');
  assert.equal(formatRadius(250), '250 m');
  assert.equal(formatRadius(1000), '1 km');
  assert.equal(formatRadius(1500), '1.5 km');
});

test('a place reminder says when it fires and how close', () => {
  assert.equal(describePlace({ trigger: 'arrive', radiusM: 250 }), 'When I arrive, within 250 m');
  assert.equal(describePlace({ trigger: 'leave', radiusM: 1000 }), 'When I leave, within 1 km');
});

// Android 12+ ignores a request for precise location that does not ask for approximate location in the same
// request, and grants neither; the manifest must declare both too. Then the owner can never allow a place reminder.
test('place reminders ask for precise and approximate location together, and declare both', () => {
  const root = join(import.meta.dirname, '..', '..');
  const ask = readFileSync(join(root, 'src', 'places', 'permissions.ts'), 'utf8');
  assert.match(ask, /requestMultiple\(\[FINE, COARSE\]\)/);
  assert.match(ask, /const COARSE: Permission = 'android\.permission\.ACCESS_COARSE_LOCATION'/);
  assert.doesNotMatch(ask, /ask\(FINE\)/, 'precise location is never asked for alone');
  const manifest = readFileSync(join(root, 'modules', 'place-reminders', 'android', 'src', 'main', 'AndroidManifest.xml'), 'utf8');
  for (const name of ['ACCESS_FINE_LOCATION', 'ACCESS_COARSE_LOCATION', 'ACCESS_BACKGROUND_LOCATION']) {
    assert.match(manifest, new RegExp(`<uses-permission android:name="android\\.permission\\.${name}" />`), name);
  }
});
