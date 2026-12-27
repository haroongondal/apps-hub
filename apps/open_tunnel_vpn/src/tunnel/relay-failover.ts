/**
 * Relay failover policy — pure helpers the app shell applies to ranked
 * relays and native failure codes. VPN Gate relays are flaky: a failed
 * start or a dropped tunnel moves on to the next ranked candidate, and an
 * auth rejection fails over immediately even on a first connect, because
 * retrying the same relay with the same credentials cannot succeed.
 * No I/O and no state here — the shell owns the failed-id set.
 */
import type { BestRelayResult, RelayAttempt } from 'open-tunnel-core';
import { OPEN_TUNNEL_ERROR_CODES, type OpenTunnelErrorCode, type VpnStatusState } from 'open-tunnel-native';
import type { TunnelClient, VpnTunnelConfig } from './tunnel-client.ts';

export { pickRelayCandidates } from 'open-tunnel-core';

/** How many ranked relays one auto-select pass may try before giving up.
 * Raised from 3: VPN Gate relays go down or refuse clients often enough
 * that three tries left users stuck on thin country lists. */
export const MAX_ATTEMPTS = 6;

/** Plain words for a pass that connected nothing; null when there is nothing to say. */
export function bestRelayFailure(result: BestRelayResult): string | null {
  if (result.outcome === 'none-left') {
    return 'Every relay here has already failed. Pull down to refresh the list, or choose another country.';
  }
  if (result.outcome === 'all-failed') {
    const tried = result.attempts === 1 ? "The best relay didn't connect" : `None of the ${result.attempts} best relays connected`;
    return `${tried}. Pull down to refresh the list, or choose another country.`;
  }
  return null;
}

/** True only for the engine-raised auth rejection: the relay answered but
 * refused this client, so the same relay must not be retried. */
export function isAuthError(code: OpenTunnelErrorCode | null): boolean {
  return code === OPEN_TUNNEL_ERROR_CODES.AUTH_FAILED;
}

/** What a settled tunnel says about one auto-select attempt: only a tunnel that ended up stopped is the owner's cancel. */
export function attemptOutcome(state: VpnStatusState): RelayAttempt {
  if (state === 'connected') return 'connected';
  if (state === 'disconnected' || state === 'disconnecting') return 'cancelled';
  return 'failed';
}

/**
 * One auto-select attempt. `start` throws when the relay cannot even be started (the database is still opening, the
 * relay is gone from the cache, the config is refused); the rejection reaches connectRankedRelay, which counts it as a
 * failed relay and moves on, so it never reads as a cancel that ends the pass.
 */
export async function attemptRelay(start: () => Promise<void>, settle: () => Promise<VpnStatusState>): Promise<RelayAttempt> {
  await start();
  return attemptOutcome(await settle());
}

/** Starts the tunnel unless the pass was stopped meanwhile; one stopped while the start was on its way is stopped again. */
export async function startUnlessCancelled(
  client: Pick<TunnelClient, 'startTunnel' | 'stopTunnel'>,
  config: VpnTunnelConfig,
  cancelled: () => boolean,
): Promise<void> {
  if (cancelled()) return;
  await client.startTunnel(config);
  if (cancelled()) await client.stopTunnel();
}
