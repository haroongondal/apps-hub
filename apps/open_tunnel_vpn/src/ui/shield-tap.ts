/**
 * What a tap on the connection shield does in each tunnel state. Pure TypeScript, Hermes-safe.
 */
import type { VpnStatusState } from '../../modules/open-tunnel-native/src/OpenTunnelNativeModule.ts';

export type ShieldTap = 'connect' | 'retry' | 'stop' | 'none';

// Connecting and reconnecting can be cancelled: the native stop works while a start is still in progress.
// While a pass is running every tap stops it: between two tries the state reads off or failed, and must not start another.
export function shieldTap(state: VpnStatusState, passRunning = false): ShieldTap {
  if (passRunning) return 'stop';
  switch (state) {
    case 'disconnected':
      return 'connect';
    case 'error':
      return 'retry';
    case 'connecting':
    case 'reasserting':
    case 'connected':
      return 'stop';
    case 'disconnecting':
      return 'none';
  }
}
