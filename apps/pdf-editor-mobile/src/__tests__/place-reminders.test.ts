import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { withoutAlerts, type PlacePort } from '../places/alerts.ts';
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

function phoneWith(active: { id: string; itemId: string }[], fail: (list: { id: string }[]) => unknown = () => null) {
  const log: string[] = [];
  const phone: PlacePort = {
    active: async () => active,
    setAlerts: async (list) => {
      log.push(`alerts ${list.map((r) => r.id).join(',')}`);
      const err = fail(list);
      if (err) throw err;
    },
  };
  return { phone, log, remove: async () => void log.push('removed') };
}
const [a, b] = [{ id: 'a', itemId: 'one' }, { id: 'b', itemId: 'two' }];
const one = (r: { itemId: string }) => r.itemId === 'one';
const denied = Object.assign(new Error('Allow precise location for Nexus in Settings'), { code: 'permission_denied' });

test('deleting an item without a place reminder never touches location', async () => {
  const p = phoneWith([b], () => denied);
  await withoutAlerts(p.phone, one, p.remove);
  assert.deepEqual(p.log, ['removed']);
});

test('deleting an item takes its alert off the phone first, and works without the location permission', async () => {
  const p = phoneWith([a, b], () => denied);
  await withoutAlerts(p.phone, one, p.remove);
  assert.deepEqual(p.log, ['alerts b', 'removed']);
});

test('an alert that could not be turned off stops the delete, in words about the reminder', async () => {
  const p = phoneWith([a], () => new Error('dead object'));
  await assert.rejects(withoutAlerts(p.phone, one, p.remove), /place reminder could not be turned off, so nothing was removed/);
  assert.deepEqual(p.log, ['alerts ']);
});

test('an item that could not be deleted gets its alert back, and the real reason is shown', async () => {
  const p = phoneWith([a, b]);
  await assert.rejects(
    withoutAlerts(p.phone, one, async () => {
      throw new Error('The disk is full');
    }),
    /The disk is full/,
  );
  assert.deepEqual(p.log, ['alerts b', 'alerts a,b']);
});

test('every screen that removes an item or a place reminder does it through the alerts', () => {
  const read = (file: string) => readFileSync(join(import.meta.dirname, '..', '..', file), 'utf8');
  for (const screen of ['app/(tabs)/library.tsx', 'app/(tabs)/index.tsx']) {
    assert.match(read(screen), /removeStored\(/);
    assert.doesNotMatch(read(screen), /\.deleteItem\(/);
  }
  assert.match(read('src/library/remove-stored.ts'), /import \{ deleteItem \} from '\.\.\/places\/sync';/);
  assert.match(read('app/item.tsx'), /await removePlaceReminder\(place\.id\)/);
  assert.doesNotMatch(read('app/item.tsx'), /\)\.removeReminder\(/);
  const receiver = read('modules/place-reminders/android/src/main/java/expo/modules/placereminders/android/PlaceReminderReceiver.kt');
  assert.match(receiver, /if \(!PlaceAlerts\.isSaved\(/, 'an alert whose reminder is gone never notifies');
});
