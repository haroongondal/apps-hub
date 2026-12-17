/**
 * Data-use helpers. Pure TypeScript, Hermes-safe.
 */
import { cycleStart } from './data-cycle.ts';
import { OWN_PACKAGE } from '../tunnel/own-package.ts';
import type { AppRule, DataUseRow, FirewallRuleKind } from '../../modules/open-tunnel-native/src/OpenTunnelNativeModule.ts';

/** Largest mobile use first; equal rows keep their order. Does not mutate. */
export function sortByMobile<T extends DataUseRow>(rows: T[]): T[] {
  return [...rows].sort((a, b) => b.cellBytes - a.cellBytes);
}

export function totalBytes(row: DataUseRow): number {
  return row.wifiBytes + row.cellBytes;
}

export type DataPeriod = 'today' | 'month' | 'cycle';

// Local time, so "today" starts at the owner's midnight rather than UTC's. 'cycle' starts on the owner's billing day.
export function dataUseSince(period: DataPeriod, now: Date, cycleDay = 1): number {
  if (period === 'cycle') return cycleStart(now, cycleDay).getTime();
  const day = period === 'today' ? now.getDate() : 1;
  return new Date(now.getFullYear(), now.getMonth(), day).getTime();
}

export interface AppUseRow extends DataUseRow {
  pkg: string;
  label: string;
  rule: FirewallRuleKind;
}

/** TunnelWall's own row: it always has internet (it fetches the VPN Gate list), so its rule cannot be changed. */
export function ruleLocked(app: { pkg: string }): boolean {
  return app.pkg === OWN_PACKAGE;
}

/** Every installed app with its use (zero when none) and rule: most mobile data first, then by name. TunnelWall's own row is always allow. */
export function joinAppUse(apps: AppRule[], use: DataUseRow[]): AppUseRow[] {
  const byUid = new Map(use.map((row) => [row.uid, row]));
  const rows = apps.map((app) => ({
    uid: app.uid,
    pkg: app.pkg,
    label: app.label,
    rule: ruleLocked(app) ? ('allow' as const) : app.rule,
    wifiBytes: byUid.get(app.uid)?.wifiBytes ?? 0,
    cellBytes: byUid.get(app.uid)?.cellBytes ?? 0,
  }));
  return sortByMobile(rows.sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' })));
}
