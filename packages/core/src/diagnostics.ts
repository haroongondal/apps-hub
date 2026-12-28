/**
 * DiagnosticAnalyzer — SPEC §5 "Why is my Wi-Fi slow?" decision table
 * (FR-3 / AC-4, Phase 2). Pure TypeScript and free of the ping runtime:
 * it consumes HopMetrics snapshots so unit tests can script exact boundary
 * values without touching the native binder.
 *
 * Decision order (first match wins):
 *   1. gateway avgRttMs > 30  OR gateway jitterMs > 15  OR gateway loss
 *      ("loss" is > 2% AND at least 3 lost probes on that hop)
 *      → LOCAL_WIFI_CONGESTION (the device↔router hop is the bottleneck)
 *   2. WAN avgRttMs > 120 OR WAN loss
 *      → ISP_WAN_DEGRADATION (router is fine, the wider path is not)
 *   3. dnsResolveMs > 150 → SLOW_DNS_SERVER (browsing hangs on name lookups)
 *   4. otherwise → HEALTHY
 *
 * WAN aggregation semantics: with two cloud targets probing independently,
 * RTT capability is judged on the BEST proven path (min avgRttMs) while
 * reliability is judged on the WORST path (max packetLossPct). A single
 * provider-specific slowdown therefore cannot fake an ISP verdict, but loss
 * observed on any WAN target still counts.
 */
import type { HopMetrics } from './model.ts';

export type DiagnosticVerdict =
  | 'HEALTHY'
  | 'LOCAL_WIFI_CONGESTION'
  | 'ISP_WAN_DEGRADATION'
  | 'SLOW_DNS_SERVER';

export interface DiagnosticThresholds {
  /** Gateway hop average RTT ceiling (ms). */
  gatewayAvgRttMs: number;
  /** Gateway hop jitter ceiling (ms). */
  gatewayJitterMs: number;
  /** Hop packet-loss ceiling (%), applied to gateway and WAN alike. */
  packetLossPct: number;
  /** Fewest unanswered probes on one hop before its loss counts, so one stray probe never decides. */
  minLostProbes: number;
  /** WAN path average RTT ceiling (ms). */
  wanAvgRttMs: number;
  /** DNS resolver wall-time ceiling (ms). */
  dnsResolveMs: number;
}

/** SPEC §5 diagnosis heuristic thresholds. Comparisons are strict (`>`). */
export const DEFAULT_DIAGNOSTIC_THRESHOLDS: Readonly<DiagnosticThresholds> =
  Object.freeze({
    gatewayAvgRttMs: 30,
    gatewayJitterMs: 15,
    packetLossPct: 2,
    minLostProbes: 3,
    wanAvgRttMs: 120,
    dnsResolveMs: 150,
  });

export interface DiagnosticInput {
  /** Gateway hop metrics; null when no gateway could be detected (NFR-3). */
  gateway: HopMetrics | null;
  /** WAN hop snapshots (1.1.1.1 / 8.8.8.8 bursts), typically two entries. */
  wan: readonly HopMetrics[];
  /** DnsBenchmark average resolve time; null when DNS was not measurable. */
  dnsResolveMs: number | null;
}

export interface WanSummary {
  /** Best proven WAN path average RTT (min across hops carrying data). */
  avgRttMs: number | null;
  /** Worst WAN path packet loss (max); 0 when no hop data exists at all. */
  packetLossPct: number;
  /** Most unanswered probes on one WAN path. */
  lostProbes: number;
}

export function summarizeWan(hops: readonly HopMetrics[]): WanSummary {
  if (hops.length === 0) {
    return { avgRttMs: null, packetLossPct: 0, lostProbes: 0 };
  }
  let bestRtt: number | null = null;
  let worstLoss = 0;
  let mostLost = 0;
  for (const hop of hops) {
    const loss = hop.packetLossPct;
    if (loss > worstLoss) worstLoss = loss;
    if (hop.lostProbes > mostLost) mostLost = hop.lostProbes;
    if (hop.avgRttMs !== null && (bestRtt === null || hop.avgRttMs < bestRtt)) {
      bestRtt = hop.avgRttMs;
    }
  }
  return { avgRttMs: bestRtt, packetLossPct: worstLoss, lostProbes: mostLost };
}

function isLossy(hop: Pick<HopMetrics, 'packetLossPct' | 'lostProbes'>, thresholds: DiagnosticThresholds): boolean {
  return hop.packetLossPct > thresholds.packetLossPct && hop.lostProbes >= thresholds.minLostProbes;
}

/** True when any gateway metric crosses its SPEC §5 ceiling. */
export function isGatewayDegraded(
  gateway: HopMetrics | null,
  thresholds: DiagnosticThresholds,
): boolean {
  if (!gateway) return false;
  return (
    (gateway.avgRttMs !== null && gateway.avgRttMs > thresholds.gatewayAvgRttMs) ||
    (gateway.jitterMs !== null && gateway.jitterMs > thresholds.gatewayJitterMs) ||
    isLossy(gateway, thresholds)
  );
}

/** True when the aggregated WAN view crosses its SPEC §5 ceilings. */
export function isWanDegraded(
  wan: readonly HopMetrics[],
  thresholds: DiagnosticThresholds,
): boolean {
  const summary = summarizeWan(wan);
  return (
    (summary.avgRttMs !== null && summary.avgRttMs > thresholds.wanAvgRttMs) ||
    isLossy(summary, thresholds)
  );
}

/** True when the measured DNS resolve time crosses the SPEC §5 ceiling. */
export function isDnsSlow(
  dnsResolveMs: number | null,
  thresholds: DiagnosticThresholds,
): boolean {
  return dnsResolveMs !== null && dnsResolveMs > thresholds.dnsResolveMs;
}

// Whole numbers, except when rounding would hide that the limit was passed.
function short(value: number, limit: number): string {
  return Math.round(value) > limit ? String(Math.round(value)) : (Math.ceil(value * 10) / 10).toFixed(1);
}

/** Which SPEC §5 conditions fire for the given input, in words for the person. */
export function triggeredChecks(
  input: DiagnosticInput,
  thresholds: DiagnosticThresholds,
): string[] {
  const reasons: string[] = [];
  const { gatewayAvgRttMs, gatewayJitterMs, packetLossPct, wanAvgRttMs, dnsResolveMs } = thresholds;
  if (input.gateway && isGatewayDegraded(input.gateway, thresholds)) {
    const g = input.gateway;
    if (g.avgRttMs !== null && g.avgRttMs > gatewayAvgRttMs) {
      reasons.push(
        `Your router takes ${short(g.avgRttMs, gatewayAvgRttMs)} ms to reply on average; ${gatewayAvgRttMs} is the limit`,
      );
    }
    if (g.jitterMs !== null && g.jitterMs > gatewayJitterMs) {
      reasons.push(
        `Replies from your router arrive unevenly (${short(g.jitterMs, gatewayJitterMs)} ms apart; ${gatewayJitterMs} is the limit)`,
      );
    }
    if (isLossy(g, thresholds)) {
      reasons.push(
        `${short(g.packetLossPct, packetLossPct)}% of messages to your router got no reply; ${packetLossPct}% is the limit`,
      );
    }
  }
  if (isWanDegraded(input.wan, thresholds)) {
    const summary = summarizeWan(input.wan);
    if (summary.avgRttMs !== null && summary.avgRttMs > wanAvgRttMs) {
      reasons.push(
        `Even the faster internet server takes ${short(summary.avgRttMs, wanAvgRttMs)} ms to reply; ${wanAvgRttMs} is the limit`,
      );
    }
    if (isLossy(summary, thresholds)) {
      reasons.push(
        `${short(summary.packetLossPct, packetLossPct)}% of messages to one internet server got no reply; ${packetLossPct}% is the limit`,
      );
    }
  }
  if (isDnsSlow(input.dnsResolveMs, thresholds)) {
    reasons.push(
      `Looking up a website address takes ${short(input.dnsResolveMs as number, dnsResolveMs)} ms; ${dnsResolveMs} is the limit`,
    );
  }
  return reasons;
}

/**
 * Pure verdict computation. A hop whose metrics are null (no data) is treated
 * as "cannot judge" rather than degraded; total burst failures surface
 * through packetLossPct = 100 and DO trigger their stage.
 */
export function analyze(
  input: DiagnosticInput,
  thresholds: DiagnosticThresholds = DEFAULT_DIAGNOSTIC_THRESHOLDS,
): DiagnosticVerdict {
  if (isGatewayDegraded(input.gateway, thresholds)) {
    return 'LOCAL_WIFI_CONGESTION';
  }
  if (isWanDegraded(input.wan, thresholds)) {
    return 'ISP_WAN_DEGRADATION';
  }
  if (isDnsSlow(input.dnsResolveMs, thresholds)) {
    return 'SLOW_DNS_SERVER';
  }
  return 'HEALTHY';
}

export interface VerdictAdvice {
  /** Plain-English overview of the verdict (AC-4 bottleneck summary). */
  title: string;
  /** What the user can do about it, phrased for non-engineers. */
  advice: string;
}

export const DIAGNOSTIC_ADVICE: Readonly<
  Record<DiagnosticVerdict, VerdictAdvice>
> = Object.freeze({
  HEALTHY: {
    title: 'Your connection looks healthy',
    advice:
      'Your Wi-Fi, your internet and website address lookups are all fast and steady. If one app or website still feels slow, the problem is with that service, not your network.',
  },
  LOCAL_WIFI_CONGESTION: {
    title: 'The Wi-Fi to your router is slowing you down',
    advice:
      'Replies between this device and your router are slow, uneven or missing. Move closer to the router, try the 5 GHz band, restart the router, or pause other devices that are streaming or downloading.',
  },
  ISP_WAN_DEGRADATION: {
    title: 'Your router is fine, but the internet beyond it is slow',
    advice:
      'Your router replies quickly, but internet servers are slow or miss some messages. Restart your modem and router first; if these numbers stay bad, report a slow line to your internet provider and share this measurement.',
  },
  SLOW_DNS_SERVER: {
    title: 'Looking up website addresses is slow (DNS)',
    advice:
      'Your internet is fine, but finding a website’s address takes too long, so pages and apps pause before they load. Switching your DNS server to 1.1.1.1 or 8.8.8.8 in the router or device settings usually fixes this.',
  },
});

export interface DiagnosticConclusion {
  verdict: DiagnosticVerdict;
  title: string;
  advice: string;
  /** Human-readable trigger lines; empty for HEALTHY. */
  reasons: string[];
}

/** analyze() plus the human-readable advice bundle for UI rendering. */
export function diagnose(
  input: DiagnosticInput,
  thresholds: DiagnosticThresholds = DEFAULT_DIAGNOSTIC_THRESHOLDS,
): DiagnosticConclusion {
  const verdict = analyze(input, thresholds);
  const { title, advice } = DIAGNOSTIC_ADVICE[verdict];
  return {
    verdict,
    title,
    advice,
    reasons: triggeredChecks(input, thresholds),
  };
}
