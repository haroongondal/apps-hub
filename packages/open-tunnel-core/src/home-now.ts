// HomeNet's home_now share as TunnelWall reads it. HomeNet declares the share (HOME_NOW_SHARE in
// packages/core/src/home-shares.ts); home-now.test.ts binds these names and the age bound to HomeNet's own fixtures.
// Hermes-safe: plain values only.

export const HOME_NOW_READ = {
  authority: 'com.haroon.netlens.applink',
  path: 'home_now',
  columns: ['on_home', 'since', 'checked_at'],
  maxRows: 1,
} as const;

/** HomeNet answers 0 for a check older than this; TunnelWall refuses one older than this too. */
export const HOME_NOW_MAX_AGE_MS = 30 * 60_000;

/**
 * After the phone joins a Wi-Fi, HomeNet needs a few seconds to ask the router who it is. TunnelWall reads at these
 * times (ms after the network change) and decides auto-connect at the first yes or after the last read.
 */
export const HOME_NOW_READ_AT_MS: readonly number[] = [0, 3_000, 6_000, 10_000];

/** While TunnelWall watches the network, it reads again this often so Shields follows HomeNet's later checks. */
export const HOME_NOW_REFRESH_MS = 60_000;

export interface HomeNowReading {
  onHome: boolean;
  since: number;
  checkedAt: number;
}

const whole = (v: unknown): number | null => (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : null);

/** One row from the native read, or null. Anything but exactly 0 or 1 in on_home, or a bad time, is no answer. */
export function parseHomeNowRow(raw: unknown): HomeNowReading | null {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const on = r.on_home;
  const since = whole(r.since);
  const checkedAt = whole(r.checked_at);
  if ((on !== 0 && on !== 1) || since === null || checkedAt === null) return null;
  return { onHome: on === 1, since, checkedAt };
}

export interface HomeTrustInput {
  /** "Trust my home Wi-Fi as HomeNet sees it". */
  enabled: boolean;
  /** TunnelWall's own view of the phone's network (never the tunnel): connected, and Wi-Fi rather than mobile data. */
  connected: boolean;
  wifi: boolean;
  /** The last read, or null when HomeNet is missing, not trusted, refused, timed out or answered nothing. */
  reading: HomeNowReading | null;
  nowMs: number;
  /**
   * When TunnelWall saw this network appear (0 for the first network after its watch started). Two Wi-Fi connections can
   * overlap for a moment, so a check HomeNet started before the change may still describe the old one.
   */
  networkSinceMs: number;
}

/**
 * True only when the switch is on, the phone is on Wi-Fi, and HomeNet says on_home=1 from a check at most
 * HOME_NOW_MAX_AGE_MS old, not in the future, and started no earlier than this network appeared. Everything else, including any failure, is "not home" (fail closed).
 */
export function homeTrusted({ enabled, connected, wifi, reading, nowMs, networkSinceMs }: HomeTrustInput): boolean {
  if (!enabled || !connected || !wifi || reading === null || !reading.onHome) return false;
  if (reading.checkedAt <= 0 || reading.checkedAt > nowMs || nowMs - reading.checkedAt > HOME_NOW_MAX_AGE_MS) return false;
  if (reading.checkedAt < networkSinceMs) return false;
  return reading.since <= reading.checkedAt;
}
