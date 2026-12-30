import { randomBytes } from './crypto.ts';

// The phone's PasswordGenerator, rule for rule: no look-alikes (l, I, O, 0, 1) and only symbols most sites accept. password-generator.test.ts reads the phone's sets.
const SETS = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnopqrstuvwxyz', '23456789', '!@#%-_'];
const ALL = SETS.join('');
const MIN_LENGTH = 8;
const MAX_LENGTH = 64;
const PREFERRED = 20;

/** 0 up to n (at most 256), each equally likely: a byte past the last whole multiple of n is drawn again, because its remainder would favour the low numbers. */
export function pickBelow(n: number, byte: () => number = () => randomBytes(1)[0]!): number {
  const limit = 256 - (256 % n);
  for (;;) {
    const b = byte();
    if (b < limit) return b % n;
  }
}

/** The length of a suggestion for boxes with these maxLength values (-1: no limit), so no box cuts it; null when one holds fewer than 8. */
export function suggestionLength(maxLengths: readonly number[]): number | null {
  const cap = Math.min(PREFERRED, ...maxLengths.filter((n) => n >= 0));
  return cap < MIN_LENGTH ? null : cap;
}

/** A password of this length (kept between 8 and 64) with every set at least once. */
export function generatePassword(length = PREFERRED): string {
  const n = Math.min(MAX_LENGTH, Math.max(MIN_LENGTH, length));
  const from = (set: string) => set[pickBelow(set.length)]!;
  const chars = [...SETS.map(from), ...Array.from({ length: n - SETS.length }, () => from(ALL))];
  // Fisher-Yates, so the four fixed picks can land anywhere.
  for (let i = chars.length - 1; i > 0; i--) {
    const j = pickBelow(i + 1);
    [chars[i], chars[j]] = [chars[j]!, chars[i]!];
  }
  return chars.join('');
}
