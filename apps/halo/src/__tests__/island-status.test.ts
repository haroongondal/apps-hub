import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { accessLine, notchStatus, STATUS_ROW, WENT_OFF } from '../island/status.ts';

test('the status follows the accessibility service', () => {
  assert.equal(notchStatus(true), 'on');
  assert.equal(notchStatus(false), 'off');
});

test('the access line says what to do when access is off', () => {
  assert.equal(accessLine(true), 'Notch can show now playing and calls.');
  assert.ok(accessLine(false).includes('Turn it on'));
});

test('enabled in Settings but not running is stopped', () => {
  assert.equal(notchStatus(false, true), 'stopped');
  assert.equal(notchStatus(false, false), 'off');
  assert.equal(notchStatus(true, true), 'on');
  assert.equal(notchStatus(true, false), 'on');
});

test('every status has a row and the stopped one names Autostart', () => {
  assert.ok(STATUS_ROW.stopped.subtitle.includes('Autostart'));
  assert.equal(STATUS_ROW.on.title, 'On');
  assert.equal(STATUS_ROW.off.title, 'Off');
});

const read = (rel: string) => readFileSync(join(import.meta.dirname, rel), 'utf8');

test('a Notch that went off is said on Home, with the way back and a way to leave it off, and no guess about who did it', () => {
  assert.equal(WENT_OFF.title, 'The Notch was turned off');
  assert.match(WENT_OFF.body, /Turn on[^.]*Downloaded apps, tap Notch and turn on its switch/);
  assert.doesNotMatch(WENT_OFF.title + WENT_OFF.body, /phone|system|Android|Xiaomi|cleaned|update/i);
  const home = read('../HomeScreen.tsx');
  assert.match(home, /wentOff && \(/);
  assert.match(home, /NotchIsland\.openAccessibilitySettings\(\)/);
  assert.match(home, /NotchIsland\.keepOff\(\)/);
});

test('Home looks once more after the wait, so a Notch that came back by itself is not called off', () => {
  const home = read('../HomeScreen.tsx');
  const again = /if \(!wentOff\) return;\s+const t = setTimeout\(refresh, (\d[\d_]*)\);\s+return \(\) => clearTimeout\(t\);\s+\}, \[wentOff, refresh\]\);/.exec(home);
  assert.ok(again);
  const settle = /SETTLE_MS = ([\d_]+)L/.exec(read('../../modules/notch-island/android/src/main/java/expo/modules/notchisland/android/NotchWatch.kt'));
  assert.ok(Number(again[1].replaceAll('_', '')) > Number(settle?.[1].replaceAll('_', '')));
});

test('the notification names the way to leave the Notch off, and swiping it away promises nothing', () => {
  const watch = read('../../modules/notch-island/android/src/main/java/expo/modules/notchisland/android/NotchWatch.kt');
  const text = /val text = "([^"]+)"/.exec(watch)?.[1] ?? '';
  assert.match(text, /open Downloaded apps, tap Notch and turn on its switch\./);
  assert.match(text, /If you want it off, open Halo and tap Keep it off\.$/);
  assert.doesNotMatch(text, /swipe/i);
});

test('the switch is watched while Halo runs and looked at on every path that wakes it', () => {
  const engine = '../../modules/halo-engine/android/src/main/java/expo/modules/haloengine/';
  const comebacks = read(`${engine}android/Comebacks.kt`);
  // Before the early return of a running Halo, else the 15 minute check never looks.
  assert.match(comebacks, /onStartJob\(params: JobParameters\): Boolean \{\s+Comebacks\.lookAtNotch\(this, "check"\)/);
  assert.match(comebacks, /fun ran\([\s\S]*?lookAtNotch\(ctx, "service"\)[\s\S]*?\n  \}/);
  assert.match(read(`${engine}android/HaloListener.kt`), /onListenerConnected[\s\S]*?lookAtNotch\(this, "listener"\)/);
  assert.match(read(`${engine}HaloEngineModule.kt`), /Function\("getStatus"\)[\s\S]*?lookAtNotch\(context, "app"\)/);
  const watch = read('../../modules/notch-island/android/src/main/java/expo/modules/notchisland/android/NotchWatch.kt');
  assert.match(watch, /registerContentObserver\(uri/);
  assert.match(watch, /postAtTime\(\{ record\(app, path\) \}, this, SystemClock\.uptimeMillis\(\) \+ SETTLE_MS\)/);
  assert.doesNotMatch(watch, /Settings\.Secure\.put/, 'Halo never writes that list: it holds the switches of other apps too');
});
