/**
 * Pure presentation state for the connection shield: the tone each tunnel
 * state renders with and the copy per state. Pure TypeScript (no React
 * imports), so both stay unit-testable on Node — the docked
 * `TunnelShield` component only reads them.
 */
import type { Tone } from '@apps-hub/ui';
import type { VpnNode } from 'open-tunnel-core';

import type { TunnelSnapshot } from '../tunnel/tunnel-client.ts';
import { countryCode, countryLabel } from './format.ts';

/** One tone per contract state; all six values render distinctly. The
 * three groups are deliberately separated so busy can never be mistaken
 * for a settled on or off state: off = neutral, on = ok, transient = warn,
 * failure = danger. */
const STATE_TONE: Record<TunnelSnapshot['state'], Tone> = {
  disconnected: 'neutral',
  connecting: 'warn',
  connected: 'ok',
  reasserting: 'warn',
  disconnecting: 'warn',
  error: 'danger',
};

export function shieldTone(state: TunnelSnapshot['state']): Tone {
  return STATE_TONE[state];
}

/** True while the native side is still moving between settled states
 * (starting, re-establishing, or shutting down) — the states the shield
 * renders with a spinner and a pulsing ring instead of a static dot. */
export function shieldBusy(state: TunnelSnapshot['state']): boolean {
  return state === 'connecting' || state === 'reasserting' || state === 'disconnecting';
}

export function shieldCopy(
  tunnel: TunnelSnapshot,
  activeNode: VpnNode | null,
  scanning: boolean,
  /** The try an auto-select pass is on, or null outside one. */
  attempt: { n: number; of: number } | null = null,
): { title: string; subtitle: string; action: string } {
  const where = activeNode ? ` to ${countryLabel(activeNode)}` : '';
  const trying =
    attempt === null
      ? null
      : `Trying server ${attempt.n} of ${attempt.of}. ${attempt.n < attempt.of ? 'If it fails, the next one is tried.' : 'This is the last one in this round.'}`;
  // Between two tries the state reads failed or off for a moment; the pass is still running.
  if (trying !== null && (tunnel.state === 'error' || tunnel.state === 'disconnected')) {
    return { title: 'Connecting', subtitle: trying, action: 'Tap to cancel' };
  }
  switch (tunnel.state) {
    case 'connected':
      return {
        title: 'Connected',
        subtitle: activeNode
          ? `${countryLabel(activeNode)} · ${activeNode.hostName}${
              activeNode.measuredRttMs === null ? '' : ` · replied in ${Math.round(activeNode.measuredRttMs)} ms`
            }`
          : 'The tunnel is up',
        action: 'Tap to disconnect',
      };
    case 'connecting':
      return {
        title: `Connecting${where}`,
        subtitle: trying ?? 'Opening the tunnel',
        action: 'Tap to cancel',
      };
    case 'reasserting':
      return {
        title: 'Reconnecting',
        subtitle: 'The tunnel is re-establishing',
        action: 'Tap to cancel',
      };
    case 'disconnecting':
      // The JS client commits `disconnecting` optimistically, so the copy
      // states the transition itself rather than deferring to the native
      // side for wording.
      return {
        title: 'Disconnecting',
        subtitle: 'Closing the tunnel',
        action: 'The tunnel is turning off',
      };
    case 'error':
      return {
        title: 'Connection failed',
        subtitle: scanning ? 'Measuring relays' : 'Tap to find another relay',
        action: scanning ? 'Tap to cancel' : 'Connects to the best relay that answers',
      };
    default:
      return {
        title: 'Not connected',
        subtitle: scanning
          ? 'Measuring relays'
          : activeNode
            ? `Tap to connect to ${countryLabel(activeNode)}`
            : 'Tap to connect to the best relay',
        action: scanning ? 'Tap to cancel' : 'Connects the selected relay, or the best one',
      };
  }
}

/**
 * The node the docked shield shows and connects to. While a tunnel is up or moving it is always the active node. While
 * settled, the last relay counts only if it is in the chosen country: after the owner picks another country, a tap
 * finds the best relay there (the job the home screen's "Connect to the best relay" row did before Wave 27).
 */
export function shieldTarget(activeNode: VpnNode | null, country: string | null, state: TunnelSnapshot['state']): VpnNode | null {
  if (activeNode === null) return null;
  if (state !== 'disconnected' && state !== 'error') return activeNode;
  return country === null || countryCode(activeNode) === country ? activeNode : null;
}
