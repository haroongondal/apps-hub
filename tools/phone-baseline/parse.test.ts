import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { isAllowedShell, shell } from './adb.ts';
import { formatTable, isCharging, median, parseBatteryState, parseBatteryUse, parseGfxinfo, parseLauncherComponent, parsePackageUids, parseStartOutput, uidFromLabel } from './parse.ts';
import { claimReminder, measure, parseArgs, resultFileName } from './run.ts';

const fx = (name: string) => readFileSync(join(import.meta.dirname, 'fixtures', name), 'utf8');

test('am start -W gives the cold start time, and an error gives nothing', () => {
  assert.deepEqual(parseStartOutput(fx('am-start-cold.txt')), { status: 'ok', launchState: 'COLD', totalMs: 842, waitMs: 851 });
  assert.equal(parseStartOutput(fx('am-start-error.txt')), null);
});

test('the median of three runs is the middle one, and of an even count the mean of the middle two', () => {
  assert.equal(median([900, 800, 1000]), 900);
  assert.equal(median([1, 2, 3, 4]), 2.5);
  assert.equal(median([]), null);
});

test('package uids and the launcher component are read from the listing', () => {
  const uids = parsePackageUids(fx('pm-list-uids.txt'));
  assert.equal(uids.get('com.haroon.inflow'), 10234);
  assert.equal(uids.size, 3);
  assert.equal(parseLauncherComponent(fx('resolve-activity.txt')), 'com.haroon.inflow/.MainActivity');
  assert.equal(parseLauncherComponent('No activity found'), null);
});

test('uid labels turn into numbers', () => {
  assert.equal(uidFromLabel('u0a234'), 10234);
  assert.equal(uidFromLabel('u10a234'), 1010234);
  assert.equal(uidFromLabel('1000'), 1000);
  assert.equal(uidFromLabel('u0i5'), null);
});

test('batterystats power use is read per uid and stops at the blank line', () => {
  const use = parseBatteryUse(fx('batterystats.txt'));
  assert.equal(use.get(10234), 12.34);
  assert.equal(use.get(10231), 0.52);
  assert.equal(use.get(1000), 7.8);
  assert.equal(use.get(1010234), 1001.5);
  assert.equal(use.size, 5);
  assert.equal(parseBatteryUse('nothing here').size, 0);
});

test('gfxinfo gives frames, janky share and percentiles, and an idle app gives nothing', () => {
  assert.deepEqual(parseGfxinfo(fx('gfxinfo.txt')), { totalFrames: 1234, jankyFrames: 56, jankyPercent: 4.54, p50: 9, p90: 17, p95: 24, p99: 48 });
  assert.equal(parseGfxinfo(fx('gfxinfo-idle.txt')), null);
});

test('the battery state says whether the phone is charging', () => {
  const s = parseBatteryState(fx('dumpsys-battery.txt'));
  assert.deepEqual(s, { level: 87, acPowered: false, usbPowered: true, wirelessPowered: false });
  assert.equal(isCharging(s), true);
});

test('the table has one line per app and dashes for missing numbers', () => {
  const table = formatTable([
    { pkg: 'com.haroon.inflow', coldStartMs: 842, coldRuns: [842], mAh: 12.34, gfx: parseGfxinfo(fx('gfxinfo.txt')) },
    { pkg: 'com.haroon.clipboard', coldStartMs: null, coldRuns: [], mAh: null, gfx: null },
  ]);
  const lines = table.split('\n');
  assert.equal(lines.length, 4);
  assert.match(lines[2]!, /com\.haroon\.inflow +842 +12\.34 +1234 +4\.54 +17 +48$/);
  assert.match(lines[3]!, /com\.haroon\.clipboard +- +- +- +- +- +-$/);
});

test('only the listed read-only commands run, and nothing can install', () => {
  for (const bad of ['pm install /sdcard/a.apk', 'install a.apk', 'pm uninstall com.haroon.inflow', 'pm clear com.haroon.inflow', 'am start -W -n a/b; rm -rf /', 'settings put global x 1', 'dumpsys gfxinfo a; reboot']) {
    assert.equal(isAllowedShell(bad), false, bad);
    assert.throws(() => shell('S1', bad, () => 'ran'), /never runs/);
  }
  for (const ok of ['am force-stop com.haroon.inflow', 'am start -W -n com.haroon.inflow/.MainActivity', 'dumpsys batterystats --reset', 'dumpsys gfxinfo com.haroon.inflow reset']) assert.equal(isAllowedShell(ok), true, ok);
  assert.deepEqual(shell('S1', 'dumpsys battery', (a) => a.join(' ')), '-s S1 shell dumpsys battery'.split(' ').join(' '));
});

test('the script needs a serial and shows the coord reminder instead of running without the claim flag', () => {
  assert.match(String(parseArgs([])), /--serial/);
  const o = parseArgs(['--serial', 'ABC123']);
  assert.ok(typeof o === 'object' && o.claimed === false);
  assert.match(claimReminder('ABC123'), /coord claim device:ABC123/);
  assert.equal(parseArgs(['--serial', 'ABC123', '--bogus']), 'Unknown option --bogus.');
  assert.equal(resultFileName('AB C', new Date('2026-12-02T10:00:00Z')), 'baseline-2026-12-02-AB_C.json');
});

test('a whole run against a fake phone takes the median of three cold starts and reads the window', async () => {
  const starts = [900, 700, 800];
  const calls: string[] = [];
  const fake = (args: string[]) => {
    const c = args[3]!;
    calls.push(c);
    if (c.startsWith('pm list')) return fx('pm-list-uids.txt');
    if (c.startsWith('cmd package')) return `x\n${c.split(' ').pop()}/.MainActivity\n`;
    if (c.startsWith('am start')) return fx('am-start-cold.txt').replace('842', String(starts.shift() ?? 800));
    if (c === 'dumpsys batterystats --charged') return fx('batterystats.txt');
    if (c === 'dumpsys battery') return fx('dumpsys-battery.txt');
    if (c === 'dumpsys gfxinfo com.haroon.inflow') return fx('gfxinfo.txt');
    return '';
  };
  const waits: number[] = [];
  const result = await measure({ serial: 'S1', claimed: true, windowMinutes: 10, packages: ['com.haroon.inflow'], out: '', runs: 3 }, fake, async (ms) => void waits.push(ms), () => new Date('2026-12-02T10:00:00Z'));
  assert.equal(result.rows[0]!.coldStartMs, 800);
  assert.deepEqual(result.rows[0]!.coldRuns, [900, 700, 800]);
  assert.equal(result.rows[0]!.mAh, 12.34);
  assert.equal(result.rows[0]!.gfx?.totalFrames, 1234);
  assert.ok(waits.includes(600_000));
  assert.ok(result.warnings.some((w) => /charging/.test(w)));
  assert.ok(calls.indexOf('dumpsys batterystats --reset') > calls.lastIndexOf('am force-stop com.haroon.inflow') - 1);
  assert.ok(!calls.some((c) => /install|clear|settings/.test(c)));
});
