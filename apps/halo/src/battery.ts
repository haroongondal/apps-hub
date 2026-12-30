// The battery page's sums and words. Pure, so node --test can check them.
import type { BatteryAccess, BatteryCharge, BatteryHistory, BatteryNow, Settings } from '../modules/halo-engine/src/index.ts';

/** A level in whole percent can be a point off, so only a charge this long says anything about the size. */
export const LONG_POINTS = 40;
const NEEDED = 3;
const SURE = 10;
const SURE_DAYS = 14;
const DAY_MS = 86_400_000;

export type Estimate = { kind: 'learning'; have: number } | { kind: 'early'; low: number; high: number } | { kind: 'known'; mah: number; give: number } | { kind: 'cannot' };

const upTo = (n: number, step: number) => Math.ceil(n / step) * step;
const downTo = (n: number, step: number) => Math.floor(n / step) * step;

/** The size of the battery from the person's own charges: a range until ten long ones over two weeks agree, then their middle value. */
export function estimate(charges: readonly BatteryCharge[]): Estimate {
  const long = charges.filter((c) => c.points >= LONG_POINTS).sort((a, b) => a.start - b.start);
  const sizes = long.flatMap((c) => {
    const size = c.mah !== null && c.moved ? c.mah / (c.points / 100) : 0;
    return size >= 1000 && size <= 30_000 ? [{ start: c.start, size }] : [];
  });
  if (sizes.length === 0 && long.filter((c) => c.mah === null || !c.moved).length >= NEEDED) return { kind: 'cannot' };
  if (sizes.length < NEEDED) return { kind: 'learning', have: sizes.length };
  const last = sizes.slice(-SURE);
  const sorted = last.map((s) => s.size).sort((a, b) => a - b);
  const days = (sizes[sizes.length - 1].start - sizes[0].start) / DAY_MS;
  if (last.length === SURE && days >= SURE_DAYS) {
    // The highest and the lowest are left out: one odd charge must not hide that the other nine agree.
    const spread = sorted[SURE - 2] - sorted[1];
    const middle = (sorted[SURE / 2 - 1] + sorted[SURE / 2]) / 2;
    if (spread / middle <= 0.1) return { kind: 'known', mah: Math.round(middle / 50) * 50, give: Math.max(50, upTo(spread / 2, 50)) };
  }
  return { kind: 'early', low: downTo(sorted[0], 50), high: upTo(sorted[sorted.length - 1], 50) };
}

/** 4800 as "4,800". */
const thousands = (n: number) => String(n).replace(/\B(?=(\d{3})+$)/g, ',');

export function estimateLine(e: Estimate, newMah: number | null): string {
  switch (e.kind) {
    case 'learning':
      return `Learning. ${e.have} of ${NEEDED} long charges so far. A long charge adds ${LONG_POINTS} points or more.`;
    case 'early':
      return `Early estimate: ${thousands(e.low)} to ${thousands(e.high)} mAh.`;
    case 'known':
      return `About ${thousands(e.mah)} mAh, give or take ${thousands(e.give)}.${newMah ? ` That is about ${Math.round((e.mah / newMah) * 100)}% of its size when new.` : ''}`;
    case 'cannot':
      return 'This phone does not measure how much goes into the battery, so its size cannot be worked out.';
  }
}

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

export function howLong(ms: number): string {
  const min = Math.floor(ms / 60_000);
  if (min < 1) return 'under a minute';
  const h = Math.floor(min / 60);
  const parts = [h > 0 && count(h, 'hour'), min % 60 > 0 && count(min % 60, 'minute')].filter(Boolean);
  return parts.join(' ');
}

/** Hours only from two hours on: a forecast to the minute promises too much. */
const about = (minutes: number) => (minutes >= 120 ? count(Math.round(minutes / 60), 'hour') : howLong(minutes * 60_000));

export function nowLine(n: BatteryNow): string {
  const rest = n.minutesToFull !== null ? `, full in ${about(n.minutesToFull)}` : n.minutesLeft !== null ? `, about ${about(n.minutesLeft)} left` : '';
  return `${n.percent}%, ${Math.floor(n.celsius)} °C${rest}`;
}

export const ALL_WELL = 'Nothing needs your attention.';

export function advice(n: BatteryNow, s: Pick<Settings['battery'], 'unplugOn' | 'unplugAt' | 'heatOn' | 'heatAt'>): string {
  if (n.celsius >= (s.heatOn ? s.heatAt : 40)) return `The battery is hot. ${n.plugged ? 'Unplug the charger, take the case off and keep' : 'Keep'} the phone out of the sun.`;
  if (n.plugged && n.percent >= 100) return 'Fully charged. You can unplug it.';
  if (n.plugged && s.unplugOn && n.percent >= s.unplugAt) return `Charged to ${s.unplugAt}% or more. You can unplug it.`;
  if (!n.plugged && n.percent <= 20) return 'Charge it soon.';
  return ALL_WELL;
}

export const chargeTitle = (c: BatteryCharge) => `${c.from}% to ${c.to}%`;

export function chargeLine(c: BatteryCharge, now: number): string {
  const time = howLong((c.end ?? now) - c.start);
  const full = c.fullMs >= 60_000 ? `, full for ${howLong(c.fullMs)}` : '';
  return `${c.end === null ? `Charging for ${time}` : time}, up to ${Math.floor(c.celsius)} °C${full}`;
}

/** What wore the battery this month. */
export function wearLine({ month: t, charges }: BatteryHistory, now: number): string {
  const d = new Date(now);
  const first = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
  // The totals are saved a little after a charge's hottest moment, and the rows below already show that one.
  const wasHot = t.hotMs > 0 || charges.some((c) => c.start >= first && c.celsius >= 40);
  if (t.points <= 0 && t.fullMs < 60_000 && !wasHot) return 'No charges yet this month.';
  const full = t.fullMs >= 60_000 ? `Full on the charger for ${howLong(t.fullMs)}` : 'Never full on the charger';
  const hot = t.hotMs >= 60_000 ? `at 40 °C or more for ${howLong(t.hotMs)}` : wasHot ? 'under a minute at 40 °C or more' : 'never at 40 °C or more';
  const fulls = Math.round(t.points / 10) / 10;
  return `${full}, ${hot}. The charges add up to ${fulls} full ${fulls === 1 ? 'one' : 'ones'}.`;
}

/** mAh as typed: null for an empty field, undefined when it is no size a phone battery has. */
export function parseSize(text: string): number | null | undefined {
  const t = text.replace(/[\s,]/g, '');
  if (t === '') return null;
  const n = /^\d{1,6}$/.test(t) ? Number(t) : NaN;
  return n >= 1000 && n <= 30_000 ? n : undefined;
}

export const sizeError = (text: string): string | null => (parseSize(text) === undefined ? 'Give the size in mAh, from 1,000 to 30,000.' : null);

const ACCESS: Record<BatteryAccess['id'], string> = {
  report: 'Use per app',
  health: "The phone's own health figure",
  time: 'Time each app kept the phone awake',
};

export const accessLine = (a: BatteryAccess): { title: string; detail: string } => ({
  title: ACCESS[a.id],
  detail: a.ok ? `Works. It took ${(a.ms / 1000).toFixed(1)} seconds.` : 'Not available.',
});
