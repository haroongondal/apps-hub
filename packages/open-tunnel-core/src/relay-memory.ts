/**
 * Relay memory: which relays worked before and which keep failing. Pure TypeScript, Hermes-safe.
 *
 * VPN Gate relays come and go within hours, so the fresh list is the main signal. History only nudges
 * the order: a relay that connected recently gets a bonus that fades over two weeks, and a relay that
 * failed (with no success since) gets a penalty that grows with each failure and fades over three days. A relay
 * that keeps failing goes behind every other relay that answered, and a relay in a country far from the phone's time zone is marked down.
 */
import type { VpnNode } from './vpn-node.ts';

/** What the app keeps per relay id. `fails` counts failures since the last success. */
export interface RelayHistoryEntry {
  readonly id: string;
  readonly lastOkMs: number | null;
  readonly fails: number;
  readonly lastFailMs: number | null;
  readonly lastRttMs: number | null;
}

/** How many relays that connected are kept, with their config, for a fetch that fails or comes back empty. */
export const REMEMBERED_RELAYS = 10;
export const OK_BONUS = 15;
export const OK_FADE_MS = 14 * 24 * 60 * 60 * 1000;
export const FAIL_PENALTY = 10;
export const FAIL_PENALTY_MAX_FAILS = 5;
export const FAIL_FADE_MS = 3 * 24 * 60 * 60 * 1000;
/** This many failures in a row put a relay behind every other one that answered, until the penalty has faded. */
export const KEEPS_FAILING_FAILS = 2;
export const HOUR_APART_PENALTY = 8;
const UNKNOWN_HOURS_APART = 6;
// shortcut: one UTC offset per country (no daylight saving, the middle of wide ones); the measured reply time does the fine ranking.
const COUNTRY_UTC_OFFSET: Readonly<Record<string, number>> = {
  US: -6, CA: -5, MX: -6, CO: -5, PE: -5, VE: -4, CL: -4, AR: -3, BR: -3,
  GB: 0, IE: 0, PT: 0, IS: 0, MA: 1,
  FR: 1, DE: 1, NL: 1, BE: 1, ES: 1, IT: 1, CH: 1, AT: 1, SE: 1, NO: 1, DK: 1, PL: 1, CZ: 1, HU: 1, RS: 1, DZ: 1, NG: 1,
  FI: 2, EE: 2, LV: 2, LT: 2, RO: 2, BG: 2, GR: 2, UA: 2, IL: 2, EG: 2, ZA: 2,
  RU: 3, BY: 3, TR: 3, SA: 3, QA: 3, IQ: 3, KE: 3, IR: 3.5, AE: 4, GE: 4, AM: 4, AZ: 4,
  PK: 5, UZ: 5, KZ: 5, IN: 5.5, LK: 5.5, NP: 5.75, BD: 6, MM: 6.5,
  TH: 7, VN: 7, KH: 7, LA: 7, ID: 7,
  CN: 8, HK: 8, MO: 8, TW: 8, SG: 8, MY: 8, PH: 8, MN: 8, JP: 9, KR: 9, AU: 10, NZ: 12,
};

const distancePenalty = (countryShort: string, utcOffsetHours: number | null): number => {
  if (utcOffsetHours === null) return 0;
  const offset = COUNTRY_UTC_OFFSET[countryShort];
  const apart = offset === undefined ? UNKNOWN_HOURS_APART : Math.abs(offset - utcOffsetHours);
  return HOUR_APART_PENALTY * Math.min(apart, 24 - apart);
};

/** A stamp this far ahead of the clock is a small clock correction, not a clock that was set back. */
export const FUTURE_STAMP_SLACK_MS = 60_000;

// A stamp up to a minute ahead is a small clock correction and counts in full. One further ahead was written before the clock
// was set back, so how long ago it happened is unknown: it counts for nothing (as listIsStale treats a list stamped in the
// future), or it would keep its whole weight until the clock caught up, which can be months.
const fade = (sinceMs: number, nowMs: number, spanMs: number): number => {
  const age = nowMs - sinceMs;
  if (!Number.isFinite(age)) return 1;
  if (age < -FUTURE_STAMP_SLACK_MS) return 0;
  if (age < 0) return 1;
  return age >= spanMs ? 0 : 1 - age / spanMs;
};

/** The relay's fitness score moved by what history says about it (unchanged with no history). */
export function adjustedScore(node: VpnNode, entry: RelayHistoryEntry | undefined, nowMs: number): number {
  if (entry === undefined) return node.fitnessScore;
  let score = node.fitnessScore;
  if (entry.lastOkMs !== null) score += OK_BONUS * fade(entry.lastOkMs, nowMs, OK_FADE_MS);
  if (entry.fails > 0 && entry.lastFailMs !== null) {
    score -= FAIL_PENALTY * Math.min(entry.fails, FAIL_PENALTY_MAX_FAILS) * fade(entry.lastFailMs, nowMs, FAIL_FADE_MS);
  }
  return score;
}

/**
 * Best first by adjusted score; equal scores keep their order. Does not mutate. Relays that answered the probe stay ahead of
 * ones that did not, as LatencyProber ranks them: a silent relay's listed ping must not lift it over one that answered.
 * A relay that connected within OK_FADE_MS counts as answered too: the TCP probe misses UDP-only relays and ones that
 * dropped a single probe, and those must not sink below every relay that answered, failing ones included.
 * `utcOffsetHours` is the phone's own time zone, the only hint of distance used; null leaves distance out.
 */
export function rankWithHistory(
  nodes: readonly VpnNode[],
  history: readonly RelayHistoryEntry[],
  nowMs: number,
  utcOffsetHours: number | null = null,
): VpnNode[] {
  const byId = new Map(history.map((entry) => [entry.id, entry]));
  const answered = (node: VpnNode, entry: RelayHistoryEntry | undefined): number =>
    node.measuredRttMs !== null || (entry?.lastOkMs != null && fade(entry.lastOkMs, nowMs, OK_FADE_MS) > 0) ? 1 : 0;
  const keepsFailing = (entry: RelayHistoryEntry | undefined): number =>
    Number(entry !== undefined && entry.fails >= KEEPS_FAILING_FAILS && entry.lastFailMs !== null && fade(entry.lastFailMs, nowMs, FAIL_FADE_MS) > 0);
  return nodes
    .map((node, index) => {
      const entry = byId.get(node.id);
      const score = adjustedScore(node, entry, nowMs) - distancePenalty(node.countryShort, utcOffsetHours);
      return { node, index, answered: answered(node, entry), failing: keepsFailing(entry), score };
    })
    .sort((a, b) => b.answered - a.answered || a.failing - b.failing || b.score - a.score || a.index - b.index)
    .map((row) => row.node);
}

export function recordRelayOk(
  previous: RelayHistoryEntry | undefined,
  id: string,
  rttMs: number | null,
  nowMs: number,
): RelayHistoryEntry {
  return { id, lastOkMs: nowMs, fails: 0, lastFailMs: null, lastRttMs: rttMs ?? previous?.lastRttMs ?? null };
}

export function recordRelayFailure(previous: RelayHistoryEntry | undefined, id: string, nowMs: number): RelayHistoryEntry {
  return {
    id,
    lastOkMs: previous?.lastOkMs ?? null,
    fails: (previous?.fails ?? 0) + 1,
    lastFailMs: nowMs,
    lastRttMs: previous?.lastRttMs ?? null,
  };
}

/** Ids of the relays that connected most recently, newest first, at most `limit`. */
export function rememberedIds(history: readonly RelayHistoryEntry[], limit: number = REMEMBERED_RELAYS): string[] {
  return history
    .filter((entry) => entry.lastOkMs !== null)
    .sort((a, b) => (b.lastOkMs as number) - (a.lastOkMs as number))
    .slice(0, Math.max(0, limit))
    .map((entry) => entry.id);
}

export interface RefreshInput {
  /** Epoch ms of the newest cached fetch, or null when nothing was ever fetched. */
  lastFetchedAtMs: number | null;
  nowMs: number;
  staleAfterMs: number;
  /** True for a flag Android reports as metered (mobile data, or a Wi-Fi marked metered); null when unknown. */
  metered: boolean | null;
  /** The owner pulled to refresh or tapped Refresh. */
  manual: boolean;
}

/**
 * Whether the cached list is old enough to fetch again. Never fetched is stale, and so is a stamp more than a
 * minute in the future: it was written while the clock ran ahead, and would otherwise look fresh until the
 * clock caught up.
 */
export function listIsStale(lastFetchedAtMs: number | null, nowMs: number, staleAfterMs: number): boolean {
  if (lastFetchedAtMs === null) return true;
  const age = nowMs - lastFetchedAtMs;
  return age >= staleAfterMs || age < -FUTURE_STAMP_SLACK_MS;
}

/** Whether to fetch the VPN Gate list now. A manual refresh always goes; an automatic one never goes on a metered network. */
export function shouldRefreshList(input: RefreshInput): boolean {
  if (input.manual) return true;
  if (input.metered === true) return false;
  return listIsStale(input.lastFetchedAtMs, input.nowMs, input.staleAfterMs);
}
