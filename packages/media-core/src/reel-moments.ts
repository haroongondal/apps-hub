// Moments, busy days and trips from photo times only, and the suggested reels built from them (reel-redesign.md, section 4.5).
// No location is used: a trip is two or more busy days in a row.
import { EID_UL_ADHA, EID_UL_FITR } from './islamic-dates.ts';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
export const MOMENT_MIN_GAP_MS = 3 * HOUR;
export const BUSY_FACTOR = 2;
export const BUSY_MIN_PHOTOS = 8;
export const CHIP_MIN_PHOTOS = 8;
export const SUGGEST_DAYS = 90;
export const MAX_CHIPS = 4;

function median(xs: number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

// Splits times (any order) into moments wherever the gap is more than max(3 h, 3 x the median gap). Returns index groups into
// the input, each in time order, the groups oldest first.
export function moments(times: number[]): number[][] {
  const order = times.map((t, i) => i).sort((a, b) => times[a] - times[b] || a - b);
  if (!order.length) return [];
  const gaps = order.slice(1).map((ix, k) => times[ix] - times[order[k]]);
  const cut = Math.max(MOMENT_MIN_GAP_MS, 3 * median(gaps));
  const out: number[][] = [[order[0]]];
  for (let k = 1; k < order.length; k++) {
    if (times[order[k]] - times[order[k - 1]] > cut) out.push([]);
    out[out.length - 1].push(order[k]);
  }
  return out;
}

// Local midnight of the day holding t.
export const dayStart = (t: number) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
const addDays = (t: number, n: number) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n).getTime(); };

export interface DayCount { day: number; count: number }

export function dayCounts(times: number[]): DayCount[] {
  const by = new Map<number, number>();
  for (const t of times) { const d = dayStart(t); by.set(d, (by.get(d) ?? 0) + 1); }
  return [...by].map(([day, count]) => ({ day, count })).sort((a, b) => a.day - b.day);
}

// Busy days: at least twice the median of the days that have photos, and at least BUSY_MIN_PHOTOS.
export function busyDays(times: number[]): DayCount[] {
  return busyDaysOf(dayCounts(times));
}

export function busyDaysOf(days: DayCount[]): DayCount[] {
  const m = median(days.map(d => d.count));
  return days.filter(d => d.count >= Math.max(BUSY_MIN_PHOTOS, BUSY_FACTOR * m));
}

export interface Trip { fromMs: number; toMs: number; count: number }

// Two or more busy days in a row.
export function trips(times: number[]): Trip[] {
  return tripsOf(dayCounts(times));
}

export function tripsOf(days: DayCount[]): Trip[] {
  const busy = busyDaysOf(days);
  const out: Trip[] = [];
  let run: DayCount[] = [];
  const flush = () => { if (run.length >= 2) out.push({ fromMs: run[0].day, toMs: addDays(run[run.length - 1].day, 1), count: run.reduce((s, d) => s + d.count, 0) }); run = []; };
  for (const d of busy) {
    if (run.length && addDays(run[run.length - 1].day, 1) !== d.day) flush();
    run.push(d);
  }
  flush();
  return out;
}

export interface ReelChip { label: string; query: string; count: number }

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const iso = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const dayMonth = (t: number) => { const d = new Date(t); return `${d.getDate()} ${MONTHS[d.getMonth()]}`; };
const countIn = (days: DayCount[], from: number, to: number) => days.reduce((n, d) => n + (d.day >= dayStart(from) && d.day < to ? d.count : 0), 0);
const photos = (n: number) => `${n} photo${n === 1 ? '' : 's'}`;

// The same weekend parseReelQuery calls "last weekend" (reel.ts): the one before the coming or current Saturday.
function lastWeekend(now: Date): [number, number] {
  const dow = now.getDay();
  const sinceSat = dow === 6 ? 0 : dow === 0 ? 1 : null;
  const sat = sinceSat !== null ? now.getDate() - sinceSat : now.getDate() + (6 - dow);
  const from = new Date(now.getFullYear(), now.getMonth(), sat - 7).getTime();
  return [from, addDays(from, 2)];
}

// Photos per day from the phone, checked: whole positive counts on finite days, one entry per day.
export function dayCountsFrom(raw: unknown): DayCount[] {
  if (!Array.isArray(raw)) return [];
  const by = new Map<number, number>();
  for (const r of raw) {
    const day = (r as DayCount)?.day, count = (r as DayCount)?.count;
    if (typeof day !== 'number' || !Number.isFinite(day) || typeof count !== 'number' || !Number.isInteger(count) || count <= 0) continue;
    const d = dayStart(day);
    by.set(d, (by.get(d) ?? 0) + count);
  }
  return [...by].map(([day, count]) => ({ day, count })).sort((a, b) => a.day - b.day);
}

/**
 * Up to four suggested reels from the photo times of the last 90 days (any order): the latest trip, the latest Eid with photos,
 * last weekend and this month's best. Each chip's query is text parseReelQuery understands. A chip needs CHIP_MIN_PHOTOS photos.
 */
export function suggestReels(times: number[], now: Date): ReelChip[] {
  return suggestReelsFromDays(dayCounts(times), now);
}

// The same chips from photos per day (design-media's photoDayCounts counts every photo, where photo times are a sample).
export function suggestReelsFromDays(allDays: DayCount[], now: Date): ReelChip[] {
  const end = addDays(now.getTime(), 1);
  const since = addDays(dayStart(now.getTime()), -SUGGEST_DAYS);
  const recent = allDays.filter(d => d.day >= since && d.day < end && d.count > 0);
  const chips: ReelChip[] = [];
  const trip = tripsOf(recent).pop();
  if (trip) {
    const last = addDays(trip.toMs, -1);
    chips.push({ label: `Trip, ${dayMonth(trip.fromMs)} to ${dayMonth(last)} · ${photos(trip.count)}`, query: `${iso(trip.fromMs)} to ${iso(last)}`, count: trip.count });
  }
  const eids = [...EID_UL_FITR.map(d => ['fitr', d] as const), ...EID_UL_ADHA.map(d => ['adha', d] as const)]
    .map(([kind, d]) => { const [y, m, dd] = d.split('-').map(Number); return { kind, year: y, from: new Date(y, m - 1, dd - 1).getTime(), to: new Date(y, m - 1, dd + 3).getTime() }; })
    .filter(e => e.from >= since && e.from < end)
    .map(e => ({ ...e, count: countIn(recent, e.from, e.to) }))
    .filter(e => e.count >= CHIP_MIN_PHOTOS)
    .sort((a, b) => b.from - a.from);
  if (eids[0]) {
    const e = eids[0];
    chips.push({ label: `Eid ul ${e.kind === 'fitr' ? 'Fitr' : 'Adha'} ${e.year} · ${photos(e.count)}`, query: `eid ul ${e.kind} ${e.year}`, count: e.count });
  }
  const [wf, wt] = lastWeekend(now);
  const weekend = countIn(recent, wf, wt);
  if (weekend >= CHIP_MIN_PHOTOS) chips.push({ label: `Last weekend · ${photos(weekend)}`, query: 'last weekend', count: weekend });
  const monthFrom = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const month = countIn(recent, monthFrom, end);
  if (month >= CHIP_MIN_PHOTOS) chips.push({ label: `This month's best · ${photos(month)}`, query: 'this month', count: month });
  return chips.slice(0, MAX_CHIPS);
}
