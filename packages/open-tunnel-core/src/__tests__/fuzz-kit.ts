/**
 * A seeded, dependency-free generator for the fuzz tests. Registers no tests.
 * The same seed always gives the same inputs, so a failure always repeats.
 */

/** mulberry32: small, fast and good enough to spread mutations. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Gen {
  next: () => number;
  int: (max: number) => number;
  pick: <T>(items: readonly T[]) => T;
  chance: (p: number) => boolean;
}

export function gen(seed: number): Gen {
  const next = rng(seed);
  const int = (max: number): number => Math.floor(next() * max);
  return {
    next,
    int,
    pick: <T>(items: readonly T[]): T => items[int(items.length)]!,
    chance: (p: number) => next() < p,
  };
}

/** Flip, cut, repeat, insert or splice a run of bytes. */
export function mutateBytes(g: Gen, input: Uint8Array, donors: readonly Uint8Array[] = []): Uint8Array {
  const b = Array.from(input);
  const rounds = 1 + g.int(4);
  for (let r = 0; r < rounds; r++) {
    const at = b.length === 0 ? 0 : g.int(b.length);
    switch (g.int(6)) {
      case 0:
        if (b.length > 0) b[at] = b[at]! ^ (1 << g.int(8));
        break;
      case 1:
        b.splice(at, 1 + g.int(16));
        break;
      case 2: {
        const run = b.slice(at, at + 1 + g.int(16));
        const times = 1 + g.int(8);
        for (let k = 0; k < times; k++) b.splice(at, 0, ...run);
        break;
      }
      case 3:
        b.splice(at, 0, ...Array.from({ length: 1 + g.int(8) }, () => g.int(256)));
        break;
      case 4:
        if (b.length > 0) b[at] = g.pick([0x00, 0x0a, 0x0d, 0x2c, 0x3c, 0x3e, 0x20, 0xff, 0xc0, 0x80, 0x3d]);
        break;
      default:
        if (donors.length > 0) {
          const d = g.pick(donors);
          const from = g.int(d.length + 1);
          b.splice(at, g.int(8), ...d.slice(from, from + 1 + g.int(64)));
        }
    }
  }
  return Uint8Array.from(b);
}

/** Text twin of mutateBytes that works on UTF-16 units, plus unicode, RTL and emoji inserts. */
export function mutateText(g: Gen, input: string, donors: readonly string[] = []): string {
  let s = input;
  const rounds = 1 + g.int(4);
  for (let r = 0; r < rounds; r++) {
    const at = g.int(s.length + 1);
    switch (g.int(6)) {
      case 0:
        s = s.slice(0, at) + s.slice(at + 1 + g.int(16));
        break;
      case 1: {
        const run = s.slice(at, at + 1 + g.int(24));
        s = s.slice(0, at) + run.repeat(1 + g.int(6)) + s.slice(at);
        break;
      }
      case 2:
        s = s.slice(0, at) + g.pick(SPICE) + s.slice(at);
        break;
      case 3:
        if (s.length > 0) s = s.slice(0, at) + String.fromCharCode(s.charCodeAt(Math.min(at, s.length - 1)) ^ (1 << g.int(7))) + s.slice(at + 1);
        break;
      case 4:
        s = s.slice(0, at) + String.fromCharCode(g.int(0x80)) + s.slice(at);
        break;
      default:
        if (donors.length > 0) {
          const d = g.pick(donors);
          const from = g.int(d.length + 1);
          s = s.slice(0, at) + d.slice(from, from + 1 + g.int(80)) + s.slice(at + g.int(8));
        }
    }
  }
  return s;
}

export const SPICE: readonly string[] = [
  '\n', '\r', '\r\n', '\t', ' ', '\0', '\u000b', '\u00a0', '\u2028', '\u202e', '\u2066', '\ufeff', '\ud800', '\udc00',
  'ہوم وائی فائی', 'مرحبا', '😀', '👨\u200d👩\u200d👧', '<', '>', '</', '<ca>', '</ca>', '&amp;', '&#0;', '&#x110000;', ',', '=', '\\',
  'remote ', 'proto ', 'client', '%', '"', "'",
];

export function encodeUtf8(s: string): Uint8Array {
  return new TextEncoder().encode(s);
}

/** Standard base64 with padding, for building fixtures. */
export function encodeBase64(bytes: Uint8Array): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i]! << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    out += chars[(n >>> 18) & 63]! + chars[(n >>> 12) & 63]!;
    out += i + 1 < bytes.length ? chars[(n >>> 6) & 63]! : '=';
    out += i + 2 < bytes.length ? chars[n & 63]! : '=';
  }
  return out;
}
