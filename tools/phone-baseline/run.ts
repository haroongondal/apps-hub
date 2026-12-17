// Phone baseline: cold start, battery use and jank for every installed Store app. See README.md.
//   node tools/phone-baseline/run.ts --serial <serial> --i-claimed-device [--window-minutes 30] [--packages a,b] [--out dir]
// It does not call coord and never installs anything.

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { shell, type Runner, realRunner } from './adb.ts';
import { formatTable, isCharging, median, parseBatteryState, parseBatteryUse, parseGfxinfo, parseLauncherComponent, parsePackageUids, parseStartOutput, type Row } from './parse.ts';

export interface Options { serial: string; claimed: boolean; windowMinutes: number; packages: string[] | null; out: string; runs: number }

export function parseArgs(argv: string[]): Options | string {
  const o: Options = { serial: '', claimed: false, windowMinutes: 30, packages: null, out: join(import.meta.dirname, 'results'), runs: 3 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    const value = () => argv[++i] ?? '';
    if (a === '--serial') o.serial = value();
    else if (a === '--i-claimed-device') o.claimed = true;
    else if (a === '--window-minutes') o.windowMinutes = Number(value());
    else if (a === '--packages') o.packages = value().split(',').filter(Boolean);
    else if (a === '--out') o.out = value();
    else return `Unknown option ${a}.`;
  }
  if (!/^[\w.:-]+$/.test(o.serial)) return 'Give the phone with --serial <serial> (adb devices lists them).';
  if (!(o.windowMinutes >= 0 && o.windowMinutes <= 1440)) return '--window-minutes must be between 0 and 1440.';
  return o;
}

export const claimReminder = (serial: string): string =>
  `Claim the phone first so no other session drives it during the run:\n  coord claim device:${serial}\nThen run this again with --i-claimed-device. Release the claim when it finishes.`;

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export async function measure(o: Options, run: Runner = realRunner, wait: (ms: number) => Promise<void> = sleep, now: () => Date = () => new Date()) {
  const sh = (c: string) => shell(o.serial, c, run);
  const installed = parsePackageUids(sh('pm list packages -U com.haroon'));
  const pkgs = (o.packages ?? [...installed.keys()]).sort();
  const battery = parseBatteryState(sh('dumpsys battery'));
  const warnings: string[] = [];
  if (isCharging(battery)) warnings.push('The phone is charging, so the battery numbers do not mean much. Unplug it for the window.');
  for (const p of pkgs) if (!installed.has(p)) warnings.push(`${p} is not installed and was skipped.`);

  const rows: Row[] = [];
  for (const pkg of pkgs.filter((p) => installed.has(p))) {
    const component = parseLauncherComponent(sh(`cmd package resolve-activity --brief -c android.intent.category.LAUNCHER ${pkg}`));
    const coldRuns: number[] = [];
    if (component) {
      for (let i = 0; i < o.runs; i++) {
        sh(`am force-stop ${pkg}`);
        await wait(1500);
        const start = parseStartOutput(sh(`am start -W -n ${component}`));
        if (start && start.launchState === 'COLD') coldRuns.push(start.totalMs);
        await wait(2500);
      }
      sh(`am force-stop ${pkg}`);
    } else warnings.push(`${pkg} has no launcher screen, so no cold start.`);
    rows.push({ pkg, coldStartMs: median(coldRuns), coldRuns, mAh: null, gfx: null });
  }

  // The window starts after the cold starts so they do not count as use.
  const startedAt = now();
  sh('dumpsys batterystats --reset');
  for (const r of rows) sh(`dumpsys gfxinfo ${r.pkg} reset`);
  if (o.windowMinutes > 0) await wait(o.windowMinutes * 60_000);
  const use = parseBatteryUse(sh('dumpsys batterystats --charged'));
  for (const r of rows) {
    r.mAh = use.get(installed.get(r.pkg)!) ?? 0;
    r.gfx = parseGfxinfo(sh(`dumpsys gfxinfo ${r.pkg}`));
  }
  const endBattery = parseBatteryState(sh('dumpsys battery'));
  return { serial: o.serial, startedAt: startedAt.toISOString(), windowMinutes: o.windowMinutes, batteryStart: battery.level, batteryEnd: endBattery.level, warnings, rows };
}

export const resultFileName = (serial: string, now: Date): string => `baseline-${now.toISOString().slice(0, 10)}-${serial.replace(/[^\w.-]/g, '_')}.json`;

async function main(): Promise<void> {
  const o = parseArgs(process.argv.slice(2));
  if (typeof o === 'string') {
    console.error(o);
    process.exit(2);
  }
  if (!o.claimed) {
    console.error(claimReminder(o.serial));
    process.exit(2);
  }
  const result = await measure(o);
  for (const w of result.warnings) console.error(`Warning: ${w}`);
  console.log(formatTable(result.rows));
  mkdirSync(o.out, { recursive: true });
  const file = join(o.out, resultFileName(o.serial, new Date()));
  writeFileSync(file, JSON.stringify(result, null, 2));
  console.log(`\nSaved ${file}`);
}

if (process.argv[1] && import.meta.filename === process.argv[1]) await main();
