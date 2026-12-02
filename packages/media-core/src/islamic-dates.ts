// Gregorian dates of 1 Ramadan, 1 Shawwal (Eid ul Fitr) and 10 Dhul Hijjah (Eid ul Adha), 2018 to 2032.
// Made once with Node's Intl "islamic-umalqura" calendar (the Saudi calendar), written down here so the app never
// depends on Intl at run time. Pakistan often sights the moon a day later, so every window below is widened by a day.
export const RAMADAN_START = [
  '2018-05-16', '2019-05-06', '2020-04-24', '2021-04-13', '2022-04-02', '2023-03-23', '2024-03-11', '2025-03-01',
  '2026-02-18', '2027-02-08', '2028-01-28', '2029-01-16', '2030-01-05', '2030-12-26', '2031-12-16', '2032-12-04',
] as const;
export const EID_UL_FITR = [
  '2018-06-15', '2019-06-04', '2020-05-24', '2021-05-13', '2022-05-02', '2023-04-21', '2024-04-10', '2025-03-30',
  '2026-03-20', '2027-03-09', '2028-02-26', '2029-02-14', '2030-02-04', '2031-01-24', '2032-01-14',
] as const;
export const EID_UL_ADHA = [
  '2018-08-21', '2019-08-11', '2020-07-31', '2021-07-20', '2022-07-09', '2023-06-28', '2024-06-16', '2025-06-06',
  '2026-05-27', '2027-05-16', '2028-05-05', '2029-04-24', '2030-04-13', '2031-04-02', '2032-03-22',
] as const;

export interface DayWindow { fromMs: number; toMs: number }

const local = (iso: string, plusDays = 0) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d + plusDays).getTime();
};

const dayStart = (now: Date) => new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();

// The day, a day either side: [day - 1, day + 1] whole days.
const around = (iso: string): DayWindow => ({ fromMs: local(iso, -1), toMs: local(iso, 2) });

function pick(list: readonly string[], now: Date, year: number | null): string | null {
  if (year !== null) return list.find(d => d.startsWith(`${year}-`)) ?? null;
  const today = dayStart(now);
  let found: string | null = null;
  for (const d of list) if (local(d, -1) <= today) found = d;
  return found;
}

/** Eid ul Fitr or Adha; with no year, the latest one that has begun. Null outside 2018 to 2032. */
export function eidWindow(which: 'fitr' | 'adha' | 'any', now: Date, year: number | null): DayWindow | null {
  const days = which === 'any'
    ? [pick(EID_UL_FITR, now, year), pick(EID_UL_ADHA, now, year)].filter((d): d is string => d !== null).sort()
    : [pick(which === 'fitr' ? EID_UL_FITR : EID_UL_ADHA, now, year)].filter((d): d is string => d !== null);
  if (!days.length) return null;
  return around(year === null ? days[days.length - 1] : days[0]);
}

/** From the day before 1 Ramadan to the day after 1 Shawwal; with no year, the latest one that has begun. */
export function ramadanWindow(now: Date, year: number | null): DayWindow | null {
  const start = pick(RAMADAN_START, now, year);
  if (!start) return null;
  const end = EID_UL_FITR.find(d => local(d) > local(start));
  return { fromMs: local(start, -1), toMs: end && local(end) - local(start) < 32 * 864e5 ? local(end, 2) : local(start, 31) };
}
