import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { daysFor, describeDays, describeWhen, parseTime, presetOf, toggleDay } from '../repeat.ts';

const HERE = dirname(fileURLToPath(import.meta.url));

test('a typed time reads with or without a separator, and out-of-range times are refused', () => {
  assert.deepEqual(parseTime('8'), { hour: 8, minute: 0 });
  assert.deepEqual(parseTime(' 8:05 '), { hour: 8, minute: 5 });
  assert.deepEqual(parseTime('21.30'), { hour: 21, minute: 30 });
  assert.deepEqual(parseTime('0745'), { hour: 7, minute: 45 });
  for (const bad of ['', '24:00', '7:60', '7:5', 'seven', '7pm']) assert.equal(parseTime(bad), null, bad);
});

test('day sets read in plain words', () => {
  assert.equal(describeDays([7, 6, 5, 4, 3, 2, 1]), 'Every day');
  assert.equal(describeDays([1, 2, 3, 4, 5]), 'Weekdays');
  assert.equal(describeDays([6, 7]), 'Weekends');
  assert.equal(describeDays([1]), 'Mondays');
  assert.equal(describeDays([5, 1, 3]), 'Mon, Wed and Fri');
  assert.equal(describeWhen({ hour: 8, minute: 5, days: [1] }), 'Mondays at 08:05');
});

test('presets pick their days, and choosing days keeps what was picked', () => {
  assert.equal(presetOf([1, 2, 3, 4, 5]), 'weekdays');
  assert.equal(presetOf([1, 3]), 'days');
  assert.deepEqual(daysFor('daily', [1]), [1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(daysFor('days', [3, 1, 3]), [1, 3]);
  assert.deepEqual(toggleDay([1, 3], 3), [1]);
  assert.deepEqual(toggleDay([3], 1), [1, 3]);
});

// Owner decision 2026-12-03: a repeating task that reads like a payment never starts by itself. Kotlin decides (the
// existing classifier in ScheduledRun) and saveSchedule hands back one sentence, which every place that saves one shows.
test('saving a payment-like repeating task shows the native notice in the tab it was saved from', () => {
  const read = (p: string) => readFileSync(join(HERE, p), 'utf8');
  const contract = read('../../modules/deputy-agent/src/index.ts');
  assert.match(contract, /saveSchedule\([^)]*\): \{ id: string \| null; error: string \| null; notice: string \| null \}/);
  const kotlin = read('../../modules/deputy-agent/android/src/main/java/expo/modules/deputyagent/android/Schedules.kt');
  assert.match(kotlin, /"notice" to ScheduledRun\.paymentNotice\(s\.task\)/);
  assert.doesNotMatch(kotlin, /paymentRefusal\(s\.task\)\?\.let \{ return/, 'a payment-like task is saved, not refused');
  assert.match(kotlin, /start\(c, it, System\.currentTimeMillis\(\), byOwner = true\)/, 'only Run now starts it');

  const sheet = read('../ScheduleSheet.tsx');
  assert.match(sheet, /onSaved\(r\.notice\)/);
  for (const screen of ['../Repeating.tsx', '../History.tsx']) {
    const src = read(screen);
    assert.match(src, /setNotice\((next|enabled \? r\.notice : null)\)/, screen);
    assert.match(src, /\{notice && \(\s*<Notice tone="warn" title="Runs only when you tap Run now"/, screen);
  }
  // Switching a payment-like task back on says it again; switching it off clears the line.
  assert.match(read('../Repeating.tsx'), /setNotice\(enabled \? r\.notice : null\)/);
});

// Wave 29 review: only the owner's Run now tap may start a payment-like repeating task. Schedules needs Android
// (WorkManager, KeyguardManager), so the JVM harness cannot reach it; these pin its source instead.
test('only Run now passes byOwner = true; a scheduled fire never does, and the default is false', () => {
  const kotlin = readFileSync(join(HERE, '../../modules/deputy-agent/android/src/main/java/expo/modules/deputyagent/android/Schedules.kt'), 'utf8');
  assert.equal(kotlin.match(/byOwner = true/g)?.length, 1, 'exactly one byOwner = true');
  assert.match(kotlin, /fun runNow\(c: Context, id: String\) \{\s*list\(c\)\.firstOrNull \{ it\.id == id \}\?\.let \{ start\(c, it, System\.currentTimeMillis\(\), byOwner = true\) \}/);
  assert.match(kotlin, /private fun start\(c: Context, s: Schedule, dueAt: Long, byOwner: Boolean = false\)/);
  const fire = /fun fire\(c: Context, id: String, dueAt: Long\) \{([\s\S]*?)\n  \}\n/.exec(kotlin)?.[1] ?? '';
  assert.match(fire, /\bstart\(c, s, dueAt\)/, 'fire starts with the default');
  assert.doesNotMatch(fire, /byOwner/, 'fire never sets byOwner');
  assert.equal(kotlin.match(/(?<!\.|fun )\bstart\(c, /g)?.length, 2, 'Schedules.start is called from fire and runNow only');
});
