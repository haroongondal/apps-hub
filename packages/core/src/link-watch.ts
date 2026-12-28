// Automatic connection checks. They run natively (LinkWatch.kt) without JS, so the app only switches them on or off and
// shows what they saved; iOS answers { supported: false }.

export type LinkProblem = 'NONE' | 'WIFI' | 'INTERNET' | 'DOWN';

export interface LinkSample {
  at: number;
  /** Null when the router answered nothing: it may only be ignoring the probes. */
  routerMs: number | null;
  routerLossPct: number | null;
  internetMs: number | null;
  internetLossPct: number;
  signalDbm: number | null;
  channel: number | null;
  problem: LinkProblem;
}

/** Samples are oldest first. */
export type LinkWatchStatus = { supported: false } | { supported: true; on: boolean; samples: LinkSample[] };

export interface LinkWatchBinding {
  getLinkWatch(): Promise<LinkWatchStatus>;
  /** Switching on pins the router the phone uses now; the answer still says off when there is none. Switching off deletes the history. */
  setLinkWatch(on: boolean): Promise<LinkWatchStatus>;
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const PROBLEMS: readonly LinkProblem[] = ['NONE', 'WIFI', 'INTERNET', 'DOWN'];

export function parseLinkWatchStatus(raw: unknown): LinkWatchStatus {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  if (r.supported !== true) return { supported: false };
  const samples = (Array.isArray(r.samples) ? r.samples : []).flatMap((v: unknown): LinkSample[] => {
    if (typeof v !== 'object' || v === null) return [];
    const s = v as Record<string, unknown>;
    const at = num(s.at);
    const internetLossPct = num(s.internetLossPct);
    if (at === null || internetLossPct === null) return [];
    return [{
      at,
      routerMs: num(s.routerMs),
      routerLossPct: num(s.routerLossPct),
      internetMs: num(s.internetMs),
      internetLossPct,
      signalDbm: num(s.signalDbm),
      channel: num(s.channel),
      problem: PROBLEMS.find((p) => p === s.problem) ?? 'NONE',
    }];
  });
  return { supported: true, on: r.on === true, samples };
}

export const LINK_DAY_MS = 24 * 60 * 60 * 1000;

export interface LinkDay {
  checks: number;
  problems: number;
  /** Mean share of probes lost to the internet, one decimal. */
  lossPct: number;
  /** Mean delay of the checks that got an answer. */
  internetMs: number | null;
}

/** The last 24 hours, or null with no check in them. */
export function linkDay(samples: readonly LinkSample[], now: number): LinkDay | null {
  const day = samples.filter((s) => s.at > now - LINK_DAY_MS && s.at <= now);
  if (day.length === 0) return null;
  const delays = day.flatMap((s) => (s.internetMs === null ? [] : [s.internetMs]));
  return {
    checks: day.length,
    problems: day.filter((s) => s.problem !== 'NONE').length,
    lossPct: Math.round((day.reduce((sum, s) => sum + s.internetLossPct, 0) / day.length) * 10) / 10,
    internetMs: delays.length === 0 ? null : Math.round(delays.reduce((a, b) => a + b, 0) / delays.length),
  };
}

export function linkSampleTitle(s: LinkSample): string {
  if (s.problem === 'WIFI') return 'Wi-Fi was dropping data';
  if (s.problem === 'INTERNET') return 'Internet was dropping data';
  if (s.problem === 'DOWN') return 'Internet was down';
  return s.internetMs === null ? 'No answer' : 'Good';
}

/** "Internet 43 ms, 5% lost. Router 5 ms, 0% lost. Signal -44 dBm, channel 6." */
export function linkSampleDetail(s: LinkSample): string {
  const hop = (name: string, ms: number | null, loss: number): string => (ms === null ? `${name}: no answer` : `${name} ${ms} ms, ${loss}% lost`);
  const wifi = [
    s.signalDbm === null ? null : `signal ${s.signalDbm} dBm`,
    s.channel === null ? null : `channel ${s.channel}`,
  ].filter((part) => part !== null).join(', ');
  const parts = [
    hop('Internet', s.internetMs, s.internetLossPct),
    s.routerLossPct === null ? 'Router: no answer' : hop('Router', s.routerMs, s.routerLossPct),
    wifi === '' ? null : wifi[0].toUpperCase() + wifi.slice(1),
  ].filter((part) => part !== null);
  return `${parts.join('. ')}.`;
}
