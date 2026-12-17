/**
 * Fitness scoring formula — shared by the prober and model tests.
 * Own module so neither the prober nor the CSV parser need to import it
 * transitively; imported directly by both.
 */
import { speedMbps, uptimeSec, type VpnNode } from './vpn-node.ts';

export function computeFitnessScore(node: VpnNode): number {
  const rttMs = node.measuredRttMs ?? node.pingMs;
  return (
    40 * (speedMbps(node) / 100) -
    0.35 * rttMs +
    // A negative uptime (a malformed row) counts as 0: log10 of 0 or less would make the score -Infinity or NaN and break sorting.
    10 * Math.log10(Math.max(0, uptimeSec(node)) + 1) -
    0.15 * node.numSessions
  );
}
