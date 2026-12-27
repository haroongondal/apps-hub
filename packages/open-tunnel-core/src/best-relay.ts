import type { VpnNode } from './vpn-node.ts';

export type RelayAttempt = 'connected' | 'failed' | 'cancelled';

export type BestRelayResult =
  | { outcome: 'connected'; node: VpnNode; attempts: number }
  | { outcome: 'cancelled'; attempts: number }
  | { outcome: 'none-left' }
  | { outcome: 'all-failed'; attempts: number };

export interface BestRelayOptions {
  failedIds: ReadonlySet<string>;
  maxAttempts: number;
  /** Called before each try, so the screen can say which one is running. */
  onAttempt?(attempt: number, total: number): void;
  /** True once the person has stopped the pass; no further try starts. */
  cancelled?(): boolean;
  tryConnect(node: VpnNode): Promise<RelayAttempt>;
}

export function pickRelayCandidates(
  ranked: readonly VpnNode[],
  failedIds: ReadonlySet<string>,
  maxAttempts: number,
): VpnNode[] {
  return ranked.filter((node) => !failedIds.has(node.id)).slice(0, maxAttempts);
}

// A thrown start counts as a failed relay: VPN Gate lists relays that are down or refuse this client.
export async function connectRankedRelay(ranked: readonly VpnNode[], options: BestRelayOptions): Promise<BestRelayResult> {
  const candidates = pickRelayCandidates(ranked, options.failedIds, options.maxAttempts);
  if (candidates.length === 0) return { outcome: 'none-left' };
  let attempts = 0;
  for (const node of candidates) {
    if (options.cancelled?.()) return { outcome: 'cancelled', attempts };
    attempts += 1;
    options.onAttempt?.(attempts, candidates.length);
    const result = await options.tryConnect(node).catch((): RelayAttempt => 'failed');
    if (result === 'cancelled' || options.cancelled?.()) return { outcome: 'cancelled', attempts };
    if (result === 'connected') return { outcome: 'connected', node, attempts };
  }
  return { outcome: 'all-failed', attempts };
}
