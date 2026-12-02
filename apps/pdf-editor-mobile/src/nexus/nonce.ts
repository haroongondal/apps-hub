import { cryptoNonce, type NonceSource } from '@apps-hub/knowledge-core';

/** The native side's secure generator (SecureRandom in nexus-links), for a runtime without crypto.getRandomValues. */
export interface NativeRandom {
  randomHex?(bytes: number): string;
}

const HEX = /^[0-9a-f]{32}$/;

/**
 * The random code each prompt's fences carry: crypto.getRandomValues when the runtime has it, else the phone's
 * SecureRandom through nexus-links. With neither, it throws, so no prompt is sent with a code anyone could guess.
 */
export function platformNonce(native: NativeRandom | null): NonceSource {
  return () => {
    try {
      return cryptoNonce();
    } catch (err) {
      const hex = native?.randomHex?.(16);
      if (typeof hex === 'string' && HEX.test(hex)) return hex;
      throw err;
    }
  };
}
