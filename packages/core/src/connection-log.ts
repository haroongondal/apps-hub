/**
 * Connection log (F24): every manual Checks run is kept on the phone (last 100), the last 20 are
 * shown with "usual vs now", and a plain-text summary can be copied for the internet provider.
 * Pure TypeScript. The log never holds a device name, MAC address, Wi-Fi name or guest network,
 * and the summary only ever holds times, numbers and the verdict.
 */
import type { DiagnosticVerdict } from './diagnostics.ts';

export const CONNECTION_LOG_KEEP = 100;
export const CONNECTION_LOG_SHOW = 20;
/** "Usual" is the median of at most this many earlier runs on the same network. */
export const USUAL_WINDOW = 10;
/** Fewer earlier runs than this and there is no "usual" yet. */
export const USUAL_MIN_RUNS = 3;

export interface ConnectionRun {
  /** Row id; null before the first save. */
  id: number | null;
  /** Epoch milliseconds when the run finished. */
  at: number;
  /** hashNetworkId(...) of the Wi-Fi the run was made on; never shown or copied. */
  networkId: string;
  gatewayMs: number | null;
  gatewayJitterMs: number | null;
  gatewayLossPct: number | null;
  wanMs: number | null;
  wanLossPct: number | null;
  dnsMs: number | null;
  verdict: DiagnosticVerdict;
}

/** Port implemented over netlens.db. Lists are newest first. */
export interface ConnectionLogStore {
  /** Saves a run, then drops everything but the newest `keep` rows. */
  appendConnectionRun(run: ConnectionRun, keep: number): Promise<void>;
  listConnectionRuns(limit: number): Promise<ConnectionRun[]>;
}

export interface UsualNumbers {
  /** Earlier runs the medians come from. */
  count: number;
  gatewayMs: number | null;
  wanMs: number | null;
  dnsMs: number | null;
  gatewayLossPct: number | null;
  wanLossPct: number | null;
}

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function medianOfField(runs: readonly ConnectionRun[], pick: (run: ConnectionRun) => number | null): number | null {
  const values: number[] = [];
  for (const run of runs) {
    const value = pick(run);
    if (value !== null && Number.isFinite(value)) values.push(value);
  }
  return median(values);
}

/**
 * The median of the (up to 10) runs before `run` on the same network. `runs` is newest first and
 * may include `run` itself; a run is "before" when it is older (or has a lower id at the same time).
 * Null until there are USUAL_MIN_RUNS earlier runs.
 */
export function usualBefore(runs: readonly ConnectionRun[], run: ConnectionRun): UsualNumbers | null {
  const earlier = runs
    .filter((other) => other.networkId === run.networkId && (other.at < run.at || (other.at === run.at && (other.id ?? 0) < (run.id ?? 0))))
    .slice(0, USUAL_WINDOW);
  if (earlier.length < USUAL_MIN_RUNS) return null;
  return {
    count: earlier.length,
    gatewayMs: medianOfField(earlier, (r) => r.gatewayMs),
    wanMs: medianOfField(earlier, (r) => r.wanMs),
    dnsMs: medianOfField(earlier, (r) => r.dnsMs),
    gatewayLossPct: medianOfField(earlier, (r) => r.gatewayLossPct),
    wanLossPct: medianOfField(earlier, (r) => r.wanLossPct),
  };
}

export const VERDICT_LABEL: Readonly<Record<DiagnosticVerdict, string>> = {
  HEALTHY: 'Everything looks healthy',
  LOCAL_WIFI_CONGESTION: 'Slow between the phone and the router (Wi-Fi or router)',
  ISP_WAN_DEGRADATION: 'Slow or dropping between the router and the internet (provider)',
  SLOW_DNS_SERVER: 'Slow website address lookups (DNS)',
};

function ms(value: number | null): string {
  return value === null ? 'no answer' : `${value < 10 ? value.toFixed(1) : Math.round(value)} ms`;
}

function pct(value: number | null): string {
  return value === null ? 'n/a' : `${Number.isInteger(value) ? value : value.toFixed(1)}% lost`;
}

/** UTC, minute precision, the same on every phone: "2026-12-02 14:05 UTC". */
export function formatRunTime(at: number): string {
  return `${new Date(at).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

function runLine(run: ConnectionRun): string {
  const gateway = run.gatewayMs === null && run.gatewayLossPct === null ? 'router not measured' : `router ${ms(run.gatewayMs)}, ${pct(run.gatewayLossPct)}`;
  return `${formatRunTime(run.at)}: ${gateway}; internet ${ms(run.wanMs)}, ${pct(run.wanLossPct)}; DNS ${ms(run.dnsMs)}. ${VERDICT_LABEL[run.verdict]}.`;
}

/**
 * Plain text for the internet provider: runs grouped by router address (the network id is a hash
 * of the gateway address, so another Wi-Fi with the same router address can be in the group),
 * newest first, at most CONNECTION_LOG_SHOW runs, then the usual numbers
 * for that network. No device names, MAC addresses, addresses or Wi-Fi names.
 */
export function buildProviderSummary(runs: readonly ConnectionRun[]): string | null {
  if (runs.length === 0) return null;
  const latest = runs[0];
  const sameNetwork = runs.filter((run) => run.networkId === latest.networkId).slice(0, CONNECTION_LOG_SHOW);
  const lines = [
    `Connection checks from my phone (HomeNet), ${sameNetwork.length} most recent, newest first.`,
    'Router means the Wi-Fi link to my router. Internet means the path to two public servers. Times are UTC. Checks are grouped by router address, so they may include another Wi-Fi with the same router address.',
    '',
    ...sameNetwork.map(runLine),
  ];
  const usual = usualBefore(runs, latest);
  if (usual !== null) {
    lines.push(
      '',
      `Usual on this connection (middle value of ${usual.count} earlier checks): router ${ms(usual.gatewayMs)}, internet ${ms(usual.wanMs)} (${pct(usual.wanLossPct)}), DNS ${ms(usual.dnsMs)}.`,
    );
  }
  return lines.join('\n');
}

/** "Usual 40 ms" style text for one number against its usual, or null when there is no usual. */
export function usualText(usual: number | null, unit: 'ms' | '%'): string | null {
  if (usual === null) return null;
  return unit === 'ms' ? `usual ${ms(usual)}` : `usual ${Number.isInteger(usual) ? usual : usual.toFixed(1)}%`;
}
