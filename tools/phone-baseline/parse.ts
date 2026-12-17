// Pure parsers for the phone baseline: they take the text adb printed and return numbers. No adb, no files.

export interface StartTime { status: string; launchState: string; totalMs: number; waitMs: number | null }
export interface GfxSummary { totalFrames: number; jankyFrames: number; jankyPercent: number; p50: number | null; p90: number | null; p95: number | null; p99: number | null }
export interface BatteryState { level: number | null; acPowered: boolean; usbPowered: boolean; wirelessPowered: boolean }

const num = (text: string | undefined): number | null => (text === undefined ? null : Number(text.replace(/,/g, '')));

/** `am start -W` output. Null when there is no TotalTime or the start did not report ok. */
export function parseStartOutput(out: string): StartTime | null {
  const total = /^\s*TotalTime:\s*(\d+)/m.exec(out);
  if (!total) return null;
  const status = /^\s*Status:\s*(\S+)/m.exec(out)?.[1] ?? 'ok';
  if (status !== 'ok') return null;
  const launchState = /^\s*LaunchState:\s*(\S+)/m.exec(out)?.[1] ?? 'UNKNOWN';
  return { status, launchState, totalMs: Number(total[1]), waitMs: num(/^\s*WaitTime:\s*(\d+)/m.exec(out)?.[1]) };
}

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** `pm list packages -U <prefix>`: package name to uid. */
export function parsePackageUids(out: string): Map<string, number> {
  const map = new Map<string, number>();
  for (const m of out.matchAll(/^package:(\S+)\s+uid:(\d+)/gm)) map.set(m[1]!, Number(m[2]));
  return map;
}

/** `cmd package resolve-activity --brief -c android.intent.category.LAUNCHER <pkg>`: the component, or null. */
export function parseLauncherComponent(out: string): string | null {
  const lines = out.split('\n').map((l) => l.trim()).filter(Boolean);
  const last = lines[lines.length - 1];
  return last && /^[\w.]+\/[\w.$]+$/.test(last) ? last : null;
}

/** "u0a234" is user 0, app 234, so uid 10234. A plain number is kept. Null for anything else (isolated and shared uids). */
export function uidFromLabel(label: string): number | null {
  if (/^\d+$/.test(label)) return Number(label);
  const m = /^u(\d+)a(\d+)$/.exec(label);
  return m ? Number(m[1]) * 100000 + 10000 + Number(m[2]) : null;
}

/** The "Estimated power use (mAh)" block of `dumpsys batterystats`: milliamp-hours per uid. Uids listed twice are added. */
export function parseBatteryUse(out: string): Map<number, number> {
  const map = new Map<number, number>();
  const start = out.indexOf('Estimated power use (mAh)');
  if (start < 0) return map;
  for (const line of out.slice(start).split('\n').slice(1)) {
    if (line.trim() === '') break;
    const m = /^\s*Uid\s+(\S+?):\s*([\d.,]+)/.exec(line);
    if (!m) continue;
    const uid = uidFromLabel(m[1]!);
    if (uid !== null) map.set(uid, (map.get(uid) ?? 0) + Number(m[2]!.replace(/,/g, '')));
  }
  return map;
}

/** `dumpsys gfxinfo <pkg>`: the frame summary. Null when the app has no graphics stats (not running). */
export function parseGfxinfo(out: string): GfxSummary | null {
  const total = /Total frames rendered:\s*(\d+)/.exec(out);
  if (!total) return null;
  const janky = /Janky frames:\s*(\d+)\s*\(([\d.]+)%\)/.exec(out);
  const pct = (n: number) => num(new RegExp(`${n}th percentile:\\s*(\\d+)ms`).exec(out)?.[1]);
  return {
    totalFrames: Number(total[1]),
    jankyFrames: janky ? Number(janky[1]) : 0,
    jankyPercent: janky ? Number(janky[2]) : 0,
    p50: pct(50), p90: pct(90), p95: pct(95), p99: pct(99),
  };
}

/** `dumpsys battery`. Battery numbers only mean something while unplugged. */
export function parseBatteryState(out: string): BatteryState {
  const flag = (name: string) => new RegExp(`^\\s*${name} powered:\\s*true`, 'm').test(out);
  return { level: num(/^\s*level:\s*(\d+)/m.exec(out)?.[1]), acPowered: flag('AC'), usbPowered: flag('USB'), wirelessPowered: flag('Wireless') };
}

export const isCharging = (s: BatteryState): boolean => s.acPowered || s.usbPowered || s.wirelessPowered;

export interface Row { pkg: string; coldStartMs: number | null; coldRuns: number[]; mAh: number | null; gfx: GfxSummary | null }

/** A plain text table, one line per app. Missing numbers show as a dash. */
export function formatTable(rows: Row[]): string {
  const head = ['Package', 'Cold start ms', 'Battery mAh', 'Frames', 'Janky %', 'p90 ms', 'p99 ms'];
  const cell = (n: number | null | undefined, digits = 0) => (n === null || n === undefined ? '-' : n.toFixed(digits));
  const body = rows.map((r) => [r.pkg, cell(r.coldStartMs), cell(r.mAh, 2), cell(r.gfx?.totalFrames), cell(r.gfx?.jankyPercent, 2), cell(r.gfx?.p90), cell(r.gfx?.p99)]);
  const widths = head.map((h, i) => Math.max(h.length, ...body.map((b) => b[i]!.length)));
  const line = (cols: string[]) => cols.map((c, i) => (i === 0 ? c.padEnd(widths[i]!) : c.padStart(widths[i]!))).join('  ');
  return [line(head), line(widths.map((w) => '-'.repeat(w))), ...body.map(line)].join('\n');
}
