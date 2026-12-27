import type { HealthReport } from 'strongroom-vault';

// Wave 27 (S1, S2). Pure text for the vault and Settings screens. Only the counts of a Password check reach these
// functions: never a password, a hash, an entry name or an id.

export interface CheckCounts {
  checked: number;
  reused: number;
  weak: number;
  common: number;
  /** Logins that no longer hold the new password made for them; absent when there are none. */
  overwritten?: number;
}

export interface CheckNotice {
  title: string;
  body: string;
  /** The counts this notice was built from: Dismiss hides it until they change. */
  key: string;
}

// Takes counts only, so the vault screen never holds the report's ids or flags.
export const countsOf = (r: HealthReport): CheckCounts => ({ checked: r.checked, reused: r.reused, weak: r.weak, common: r.common, ...(r.overwritten && { overwritten: r.overwritten }) });

export function checkNotice(c: CheckCounts): CheckNotice | null {
  if (c.overwritten) {
    return {
      title: 'A new password was replaced',
      body: 'A login no longer holds the new password you made for it. Review it to choose which one to keep.',
      key: `overwritten ${c.overwritten}`,
    };
  }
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

// Wave 28: Password check runs once per unlock, not on every return to the vault screen. The four counts are kept in
// memory for the unlocked session only (never ids, flags, names or passwords; nothing is stored). They are forgotten
// when the vault locks and after any change that can change a password (a saved login, a delete, an import, a
// restore, a sync), so the next vault screen runs the check again. A check that was already running when they were
// forgotten is not kept: its counts may describe the vault before the change, or a session that has ended.
let sessionCounts: CheckCounts | null = null;
let generation = 0;

/** The counts kept for this unlock, or null when the vault screen should run Password check. */
export const sessionCheckCounts = (): CheckCounts | null => sessionCounts;

/** Call before starting Password check; pass the result to keepSessionCheck. */
export const checkGeneration = (): number => generation;

/** Keeps the counts unless the vault locked or changed since `startedAt`. Returns whether they were kept. */
export function keepSessionCheck(counts: CheckCounts, startedAt: number): boolean {
  if (startedAt !== generation) return false;
  sessionCounts = { checked: counts.checked, reused: counts.reused, weak: counts.weak, common: counts.common, ...(counts.overwritten && { overwritten: counts.overwritten }) };
  return true;
}

/** On lock, and after a change that can change a password: the next vault screen runs the check again. */
export function forgetSessionCheck(): void {
  sessionCounts = null;
  generation += 1;
}

export const SLOW_UNLOCK_MS = 2000;

// S2: the master-password unlock time shows only when it was slow, as a judgement with what to do.
export function unlockHint(lastUnlockMs: number | null, biometricEnabled: boolean): string | null {
  if (lastUnlockMs === null || !Number.isFinite(lastUnlockMs) || lastUnlockMs <= SLOW_UNLOCK_MS) return null;
  return biometricEnabled
    ? 'Unlocking with your master password is slow on this phone. Use your fingerprint to unlock faster.'
    : 'Unlocking with your master password is slow on this phone. Turn on Unlock with fingerprint above to unlock faster.';
}
