import type { HealthReport } from 'strongroom-vault';

// Wave 27 (S1, S2). Pure text for the vault and Settings screens. Only the counts of a Password check reach these
// functions: never a password, a hash, an entry name or an id.

export interface CheckCounts {
  checked: number;
  reused: number;
  weak: number;
  common: number;
}

export interface CheckNotice {
  title: string;
  body: string;
  /** The counts this notice was built from: Dismiss hides it until they change. */
  key: string;
}

// Takes counts only, so the vault screen never holds the report's ids or flags.
export const countsOf = (r: HealthReport): CheckCounts => ({ checked: r.checked, reused: r.reused, weak: r.weak, common: r.common });

export function checkNotice(c: CheckCounts): CheckNotice | null {
  if (c.checked <= 0) return null;
  const parts = [c.reused > 0 && `${c.reused} reused`, c.weak > 0 && `${c.weak} easy to guess`, c.common > 0 && `${c.common} well known`].filter(
    (p): p is string => typeof p === 'string',
  );
  if (parts.length === 0) return null;
  const line = parts.join(', ');
  return {
    title: `Passwords to change: ${line}`,
    body: 'Password check found these on this phone. Nothing was sent anywhere.',
    key: `${c.reused}/${c.weak}/${c.common}`,
  };
}

// The vault screen remembers a dismissed notice in memory only, until the counts change or Strongroom restarts.
let dismissed: string | null = null;
export const dismissCheckNotice = (key: string): void => {
  dismissed = key;
};
export const isCheckNoticeDismissed = (key: string): boolean => dismissed === key;

export const SLOW_UNLOCK_MS = 2000;

// S2: the master-password unlock time shows only when it was slow, as a judgement with what to do.
export function unlockHint(lastUnlockMs: number | null, biometricEnabled: boolean): string | null {
  if (lastUnlockMs === null || !Number.isFinite(lastUnlockMs) || lastUnlockMs <= SLOW_UNLOCK_MS) return null;
  return biometricEnabled
    ? 'Unlocking with your master password is slow on this phone. Use your fingerprint to unlock faster.'
    : 'Unlocking with your master password is slow on this phone. Turn on Unlock with fingerprint above to unlock faster.';
}
