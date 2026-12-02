import type { HomeWatchSettings } from './home-watch.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** How often "who is home" runs (WorkManager's periodic minimum). */
export const WHO_IS_HOME_MINUTES = 15;
/** A check counts as late only after this many missed intervals. */
export const STALE_AFTER_INTERVALS = 3;

/** The shortest interval among the checks that are on, in ms; null when none is on. The home Wi-Fi check runs only while sharing is on. */
export function checkIntervalMs(
  s: Pick<HomeWatchSettings, 'whoIsHome' | 'newDevices' | 'newDeviceHours'> & Partial<Pick<HomeWatchSettings, 'homeNow' | 'share'>>,
): number | null {
  const intervals: number[] = [];
  if (s.whoIsHome || (s.homeNow === true && s.share === true)) intervals.push(WHO_IS_HOME_MINUTES * MINUTE);
  if (s.newDevices) intervals.push(s.newDeviceHours * HOUR);
  return intervals.length === 0 ? null : Math.min(...intervals);
}

/**
 * True when a check is on and the last worker run is older than three times the shortest chosen interval.
 * No run yet (null) is not late: the owner may have just turned it on. A time in the future is not late either.
 */
export function isCheckStale(
  s: Pick<HomeWatchSettings, 'whoIsHome' | 'newDevices' | 'newDeviceHours' | 'home'> & Partial<Pick<HomeWatchSettings, 'homeNow' | 'share'>>,
  lastCheckAt: number | null,
  now: number,
): boolean {
  if (s.home === null || lastCheckAt === null) return false;
  const interval = checkIntervalMs(s);
  if (interval === null) return false;
  return now - lastCheckAt > STALE_AFTER_INTERVALS * interval;
}

/** "Last check ran 40 minutes ago", or "No check has run yet" before the first. */
export function lastCheckText(lastCheckAt: number | null, now: number): string {
  if (lastCheckAt === null) return 'No background check has run yet.';
  const age = Math.max(0, now - lastCheckAt);
  if (age < MINUTE) return 'Last check ran just now.';
  const plural = (n: number, unit: string): string => `${n} ${unit}${n === 1 ? '' : 's'}`;
  if (age < HOUR) return `Last check ran ${plural(Math.floor(age / MINUTE), 'minute')} ago.`;
  if (age < 48 * HOUR) return `Last check ran ${plural(Math.floor(age / HOUR), 'hour')} ago.`;
  return `Last check ran ${plural(Math.floor(age / (24 * HOUR)), 'day')} ago.`;
}

/** Same steps as the Store's Setup and health card. */
export const CHECKS_AUTOSTART_STEPS = 'Open app settings, turn on Autostart, then open Battery saver and choose No restrictions.';
