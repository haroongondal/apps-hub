// A tiny seeded generator and byte/string mutators for the fuzz tests: deterministic, no dependencies.

/** mulberry32: the same seed always gives the same sequence. */
export function rng(seed: number) {
  let a = seed >>> 0;
  const next = (): number => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (n: number): number => Math.floor(next() * n);
  const pick = <T>(xs: readonly T[]): T => xs[int(xs.length)]!;
  const chance = (p: number): boolean => next() < p;
  return { next, int, pick, chance };
}
export type Rng = ReturnType<typeof rng>;

/** Characters that break parsers: separators, quotes, controls, RTL, Urdu, Arabic, emoji, a lone surrogate, BOM. */
export const NASTY = [
  ',', '"', '\r', '\n', '\r\n', '%', '%2', '%zz', '%41', '%3A', '%+1', '%-1', '%٤١', '%ＡＢ', '=', '&', '?', ':', '/', '@',
  ' ', '\t', ' ', '‮', '‏', '\u0000', '\u0007', '﻿', '\uD800', '\uDC00', 'اردو', 'گوگل', 'مثال', '😀', '👨‍👩‍👧', 'é', 'é',
];

/** A string from a few nasty pieces and plain ASCII. */
export function junk(r: Rng, max = 12): string {
  let s = '';
  const n = r.int(max);
  for (let i = 0; i < n; i++) s += r.chance(0.5) ? r.pick(NASTY) : String.fromCharCode(32 + r.int(95));
  return s;
}

/** One mutation of a string: flip, cut, repeat, insert or splice with [other]. */
export function mutate(r: Rng, s: string, other = ''): string {
  const at = r.int(s.length + 1);
  switch (r.int(6)) {
    case 0: // replace one char
      return s.slice(0, at) + (r.chance(0.5) ? r.pick(NASTY) : String.fromCharCode(r.int(0x80))) + s.slice(at + 1);
    case 1: // cut
      return s.slice(0, at) + s.slice(at + r.int(8) + 1);
    case 2: // truncate
      return s.slice(0, at);
    case 3: // repeat a slice
      return s.slice(0, at) + s.slice(at, at + r.int(16)).repeat(2 + r.int(3)) + s.slice(at);
    case 4: // insert
      return s.slice(0, at) + junk(r, 4) + s.slice(at);
    default: // splice
      return s.slice(0, at) + other.slice(r.int(other.length + 1));
  }
}

/** One mutation of bytes: flip a bit, cut, truncate, extend or repeat. Always returns a new array. */
export function mutateBytes(r: Rng, b: Uint8Array): Uint8Array {
  const at = r.int(b.length + 1);
  switch (r.int(5)) {
    case 0: {
      const out = Uint8Array.from(b);
      if (out.length > 0) out[Math.min(at, out.length - 1)]! ^= 1 << r.int(8);
      return out;
    }
    case 1:
      return Uint8Array.from([...b.slice(0, at), ...b.slice(at + 1 + r.int(4))]);
    case 2:
      return b.slice(0, at);
    case 3:
      return Uint8Array.from([...b, ...Array.from({ length: 1 + r.int(8) }, () => r.int(256))]);
    default:
      return Uint8Array.from([...b.slice(0, at), ...b.slice(at, at + 1 + r.int(8)), ...b.slice(at)]);
  }
}

/** Fails when [f] takes longer than [ms] for one input, so a slow path shows up as a failure, not a hang. Keep [ms] generous (a second): a parallel test run or a GC pause can stall one fast call by tens of milliseconds. */
export function timed<T>(ms: number, what: () => string, f: () => T): T {
  const t0 = performance.now();
  const out = f();
  const took = performance.now() - t0;
  if (took > ms) throw new Error(`took ${took.toFixed(1)} ms (limit ${ms}) for ${what()}`);
  return out;
}
