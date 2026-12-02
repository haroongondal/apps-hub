import { AiError, cryptoNonce, type NonceSource } from '@apps-hub/knowledge-core';

/** The native side's secure generator (SecureRandom in nexus-links). */
export interface NativeRandom {
  randomHex?(bytes: number): string;
}

const HEX = /^[0-9a-f]{32}$/;

/**
 * The random code each prompt's fences carry. Which source is used:
 * - Android (where AI hub, and so every AI call, lives): java.security.SecureRandom through nexus-links' randomHex. It is
 *   preferred because a global crypto.getRandomValues could be any polyfill, even one built on Math.random. As of
 *   2026-12-02 nothing in node_modules installs one for the app (no expo-crypto or react-native-get-random-values; the
 *   hits are web, debugger and dev-tool builds only).
 * - Only where that native module is missing (iOS, tests): the global crypto.getRandomValues, which throws when absent.
 * A native module that is there but fails or answers anything but 32 hex digits sends nothing: no fallback.
 */
export function platformNonce(native: NativeRandom | null): NonceSource {
  if (typeof native?.randomHex !== 'function') return cryptoNonce;
  const randomHex = native.randomHex.bind(native);
  return () => {
    let hex: unknown;
    try {
      hex = randomHex(16);
    } catch {
      hex = null;
    }
    if (typeof hex === 'string' && HEX.test(hex)) return hex;
    throw new AiError('bad_request', 'Nexus could not make a safe request on this phone.');
  };
}
