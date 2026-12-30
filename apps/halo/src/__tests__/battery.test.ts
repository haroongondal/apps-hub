import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { DEFAULT_SETTINGS } from 'halo-engine/src/settings.ts';
import type { BatteryCharge, BatteryNow } from '../../modules/halo-engine/src/index.ts';
import { accessLine, advice, chargeLine, chargeTitle, estimate, estimateLine, howLong, nowLine, parseSize, sizeError, wearLine } from '../battery.ts';

// Every number here is made up.
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const t0 = Date.UTC(2026, 0, 1);
const charge = (day: number, mahFull: number | null, over: Partial<BatteryCharge> = {}): BatteryCharge => ({
  start: t0 + day * DAY,
  end: t0 + day * DAY + HOUR,
  from: 30,
  to: 80,
  celsius: 33,
  fullMs: 0,
  hotMs: 0,
  points: 50,
  mah: mahFull === null ? null : mahFull / 2,
  moved: true,
  ...over,
});
const now: BatteryNow = { percent: 72, plugged: false, charging: false, celsius: 31.2, watts: null, minutesToFull: null, minutesLeft: 540, cycles: 210 };
const alerts = DEFAULT_SETTINGS.battery;

test('the size is learned from three long charges, early until ten, and only then a single number', () => {
  assert.deepEqual(estimate([]), { kind: 'learning', have: 0 });
  assert.deepEqual(estimate([charge(0, 4800), charge(1, 4800), charge(2, 4800, { points: 39 })]), { kind: 'learning', have: 2 });
  assert.deepEqual(estimate([charge(0, 4620), charge(1, 4980), charge(2, 4800)]), { kind: 'early', low: 4600, high: 5000 });
  const ten = Array.from({ length: 10 }, (_, i) => charge(i * 2, 4750 + i * 10));
  assert.deepEqual(estimate(ten), { kind: 'known', mah: 4800, give: 50 });
  assert.equal(estimate(ten.map((c, i) => ({ ...c, start: t0 + i * DAY }))).kind, 'early', 'ten in nine days is too soon');
  assert.equal(estimate(ten.map((c, i) => charge(i * 2, i % 2 ? 4000 : 5600))).kind, 'early', 'far apart');
  assert.deepEqual(estimate([...ten].reverse()), estimate(ten), 'the order does not matter');
});

test('only the last ten long charges count, so an old size fades out', () => {
  const old = Array.from({ length: 10 }, (_, i) => charge(i, 6000));
  const recent = Array.from({ length: 10 }, (_, i) => charge(20 + i * 2, 4800));
  assert.deepEqual(estimate([...old, ...recent]), { kind: 'known', mah: 4800, give: 50 });
});

test('a counter that only copies the percentage, or gives nothing, never becomes a size', () => {
  const copy = [0, 1, 2].map((d) => charge(d, 5000, { moved: false }));
  assert.deepEqual(estimate(copy), { kind: 'cannot' });
  assert.deepEqual(estimate([0, 1, 2].map((d) => charge(d, null))), { kind: 'cannot' });
  assert.deepEqual(estimate(copy.slice(0, 2)), { kind: 'learning', have: 0 }, 'too early to say');
  assert.deepEqual(estimate([charge(0, 400), charge(1, 90_000)]), { kind: 'learning', have: 0 }, 'no phone battery has that size');
});

test('the estimate reads as what it is, and a percentage needs the size when new', () => {
  assert.equal(estimateLine({ kind: 'learning', have: 2 }, null), 'Learning. 2 of 3 long charges so far. A long charge adds 40 points or more.');
  assert.equal(estimateLine({ kind: 'early', low: 4600, high: 5000 }, 5000), 'Early estimate: 4,600 to 5,000 mAh.');
  assert.equal(estimateLine({ kind: 'known', mah: 4800, give: 100 }, null), 'About 4,800 mAh, give or take 100.');
  assert.equal(estimateLine({ kind: 'known', mah: 4800, give: 100 }, 5000), 'About 4,800 mAh, give or take 100. That is about 96% of its size when new.');
  assert.match(estimateLine({ kind: 'cannot' }, 5000), /^This phone does not measure/);
});

test('the first line and the advice', () => {
  assert.equal(nowLine(now), '72%, 31 °C, about 9 hours left');
  assert.equal(nowLine({ ...now, minutesLeft: null }), '72%, 31 °C');
  assert.equal(nowLine({ ...now, plugged: true, charging: true, minutesLeft: null, minutesToFull: 45 }), '72%, 31 °C, full in 45 minutes');
  assert.equal(advice(now, alerts), 'Nothing needs your attention.');
  assert.match(advice({ ...now, plugged: true, percent: 85 }, alerts), /^Charged to 80% or more\. You can unplug it\.$/);
  assert.match(advice({ ...now, celsius: 40 }, alerts), /^The battery is hot\. Keep the phone out of the sun/);
  assert.match(advice({ ...now, celsius: 40, plugged: true, percent: 90 }, alerts), /^The battery is hot\. Unplug the charger/, 'heat first');
  assert.match(advice({ ...now, percent: 15 }, alerts), /^Charge it soon\.$/);
  assert.equal(advice({ ...now, plugged: true, percent: 100 }, { ...alerts, unplugAt: 100 }), 'Fully charged. You can unplug it.');
});

test('times and charges in words', () => {
  assert.deepEqual([0, 59_000, 60_000, 90 * 60_000, HOUR, 5 * HOUR].map(howLong), ['under a minute', 'under a minute', '1 minute', '1 hour 30 minutes', '1 hour', '5 hours']);
  assert.equal(chargeTitle(charge(0, 4800)), '30% to 80%');
  assert.equal(chargeLine(charge(0, 4800), t0 + 9 * HOUR), '1 hour, up to 33 °C');
  assert.equal(chargeLine(charge(0, 4800, { fullMs: 5 * HOUR, end: t0 + 7 * HOUR }), t0 + 9 * HOUR), '7 hours, up to 33 °C, full for 5 hours');
  assert.equal(chargeLine(charge(0, 4800, { end: null }), t0 + 2 * HOUR), 'Charging for 2 hours, up to 33 °C');
  const month = (fullMs: number, hotMs: number, points: number, charges: BatteryCharge[] = []) => wearLine({ month: { fullMs, hotMs, points }, charges }, t0 + 20 * DAY);
  assert.equal(month(0, 0, 0), 'No charges yet this month.');
  assert.equal(month(12 * HOUR, 0, 850), 'Full on the charger for 12 hours, never at 40 °C or more. The charges add up to 8.5 full ones.');
  assert.equal(month(0, 30 * 60_000, 100), 'Never full on the charger, at 40 °C or more for 30 minutes. The charges add up to 1 full one.');
  const brief = 'Never full on the charger, under a minute at 40 °C or more. The charges add up to 1 full one.';
  assert.equal(month(0, 20_000, 100), brief);
  assert.match(month(0, 20_000, 0), /under a minute at 40 °C or more/);
  // Its time is saved a reading later, but the row below already says "up to 41 °C".
  assert.equal(month(0, 0, 100, [charge(10, 4800, { celsius: 41 })]), brief);
  assert.match(month(0, 0, 100, [charge(10, 4800, { celsius: 39.9 }), charge(-10, 4800, { celsius: 41 })]), /never at 40 °C or more/);
});

test('the size when new takes a plain number in range, or nothing', () => {
  assert.deepEqual(['', ' 5000 ', '5,000', '900', '40000', '50a'].map(parseSize), [null, 5000, 5000, undefined, undefined, undefined]);
  assert.equal(sizeError(''), null);
  assert.equal(sizeError('12'), 'Give the size in mAh, from 1,000 to 30,000.');
});

test('the access check says what worked in plain words', () => {
  assert.deepEqual(accessLine({ id: 'report', ok: true, ms: 1240 }), { title: 'Use per app', detail: 'Works. It took 1.2 seconds.' });
  assert.deepEqual(accessLine({ id: 'health', ok: false, ms: 3 }), { title: "The phone's own health figure", detail: 'Not available.' });
});

const read = (rel: string) => readFileSync(join(import.meta.dirname, rel), 'utf8');
const engine = '../../modules/halo-engine/android/src/main/';
const kotlin = (rel: string) => read(`${engine}java/expo/modules/haloengine/${rel}`);

test('the watch runs with the lights off, before they are looked at, and ends with the service', () => {
  const service = kotlin('android/HaloService.kt');
  const apply = /private fun apply\(s: Settings\) \{[\s\S]*?\n  \}/.exec(service)?.[0] ?? '';
  assert.ok(apply.indexOf('battery.sync(s.battery.copy(enabled = s.battery.enabled && !stopped))') > 0);
  assert.ok(apply.indexOf('battery.sync(') < apply.indexOf('lightsOff()'));
  assert.match(service, /override fun onDestroy\(\) \{[\s\S]*?battery\.stop\(\)/);
});

test('charges over 90 days go when the history is read too, not only when a charge ends', () => {
  const history = /fun history\([\s\S]*?\n    \}/.exec(kotlin('android/BatteryWatch.kt'))?.[0] ?? '';
  assert.ok(history.indexOf('store.prune()') > 0);
  assert.ok(history.indexOf('store.prune()') < history.indexOf('store.charges('));
  // A storage that takes no writes must still show the history.
  assert.match(history, /runCatching \{ store\.prune\(\) \}/);
});

test('nothing in the battery page keeps the phone awake or wakes it', () => {
  const files = readdirSync(join(import.meta.dirname, `${engine}java/expo/modules/haloengine/android`)).filter((f) => f.startsWith('Battery'));
  assert.deepEqual(files.sort(), ['BatteryAccess.kt', 'BatteryNotes.kt', 'BatteryStore.kt', 'BatteryWatch.kt']);
  for (const f of files) assert.doesNotMatch(kotlin(`android/${f}`), /WakeLock|AlarmManager|JobScheduler|postDelayed|scheduleAt|ACQUIRE_CAUSES/, f);
});

test('Halo asks for no internet, and the three permissions from a computer are used by the check alone', () => {
  const manifests = [`${engine}AndroidManifest.xml`, '../../modules/notch-island/android/src/main/AndroidManifest.xml'].map(read);
  for (const m of manifests) assert.doesNotMatch(m, /permission\.INTERNET/);
  assert.match(read('../../android/app/src/release/AndroidManifest.xml'), /permission\.INTERNET" tools:node="remove"/);
  for (const p of ['DUMP', 'BATTERY_STATS', 'PACKAGE_USAGE_STATS']) assert.match(manifests[0], new RegExp(`android\\.permission\\.${p}"`));
  for (const f of ['android/BatteryWatch.kt', 'android/BatteryStore.kt', 'android/BatteryNotes.kt', 'core/Battery.kt']) assert.doesNotMatch(kotlin(f), /permission\.|dumpsys|SystemHealth/, f);
});

test('the history stays on the phone and can be deleted; the page never imports a bare switch', () => {
  assert.doesNotMatch(kotlin('android/ThemeFiles.kt') + kotlin('core/SettingsFile.kt') + kotlin('android/HaloLinkProvider.kt'), /BatteryStore|battery\.db/);
  const page = read('../BatteryScreen.tsx');
  assert.match(page, /confirmAction\(\{/);
  assert.match(page, /deleteBatteryHistory\(\)/);
  assert.doesNotMatch(page, /Switch[^R][^;]*from 'react-native'/);
});
