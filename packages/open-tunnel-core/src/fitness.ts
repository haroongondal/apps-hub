/**
 * Fitness scoring formula — shared by the prober and model tests.
 * Own module so neither the prober nor the CSV parser need to import it
 * transitively; imported directly by both.
 */
import { speedMbps, uptimeSec, type VpnNode } from './vpn-node.ts';

// The listed speed is the volunteer's own line: past this it tells the phone nothing, and uncapped it outweighed any reply time.
export const SPEED_CAP_MBPS = 50;

export function computeFitnessScore(node: VpnNode): number {
  const rttMs = node.measuredRttMs ?? node.pingMs;
  return (
    40 * (Math.min(speedMbps(node), SPEED_CAP_MBPS) / 100) -
    0.5 * rttMs +
    // A negative uptime (a malformed row) counts as 0: log10 of 0 or less would make the score -Infinity or NaN and break sorting.
    10 * Math.log10(Math.max(0, uptimeSec(node)) + 1) -
    0.15 * node.numSessions
  );
}
