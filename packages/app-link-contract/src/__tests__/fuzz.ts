// Test support for the fuzz suites (Wave 16): a seeded random source and mutators for share rows, JSON and text.
// Not a test file and not exported from index.ts; other packages import it by relative path. Deterministic: same seed, same inputs.

export interface Rng {
  /** A float in [0, 1). */
  next(): number;
  /** An integer in [0, n). */
  int(n: number): number;
  pick<T>(list: readonly T[]): T;
  chance(p: number): boolean;
}

/** mulberry32: small, fast and good enough to spread inputs. */
export function rng(seed: number): Rng {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (n: number) => Math.floor(next() * n);
  return { next, int, pick: (list) => list[int(list.length)], chance: (p) => next() < p };
}

/** Text that has broken readers before: controls, direction overrides, invisible tags, lone surrogates, Urdu, emoji, huge. */
export const NASTY_STRINGS: readonly string[] = [
  '',
  ' ',
  '\u0000',
  'a\u0000b',
  '\r\n\t',
  '\u001b[31mred',
  'Bill\u202Efdp.exe',
  '\u2066hidden\u2069',
  '\u200B\u200C\u200D\uFEFF',
  '\u2028\u2029',
  'tag\u{E0041}\u{E0042}\u{E007F}',
  '\u00AD\u061C\u180E',
  '\uD800',
  '\uDC00x',
  'x\uD83D',
  '😀👍🏽👨\u200D👩\u200D👧',
  'عید مبارک، آپ کو',
  'كود 482913',
  'a'.repeat(70_000),
  '😀'.repeat(5000),
  '\u0085next line',
  'null',
  '1',
  '{"a":1}',
];

export const NASTY_VALUES: readonly unknown[] = [
  null,
  undefined,
  true,
  false,
  0,
  -0,
  1,
  -1,
  2,
  1.5,
  0.1,
  NaN,
  Infinity,
  -Infinity,
  2 ** 31,
  -(2 ** 31) - 1,
  2 ** 53,
  -(2 ** 53),
  Number.MAX_SAFE_INTEGER,
  Number.MIN_SAFE_INTEGER,
  Number.MAX_VALUE,
  Number.MIN_VALUE,
  [],
  [1],
  {},
  { a: 1 },
  ...NASTY_STRINGS,
];

const EXTRA_KEYS = ['extra', '__proto__', 'constructor', 'toString', 'hasOwnProperty', '', ' ', 'ID', 'id ', '\u0000'];

/** A random nasty value: a fixed one, or a random string of controls and text. */
export function nastyValue(r: Rng): unknown {
  if (r.chance(0.15)) return randomText(r, r.int(80));
  return r.pick(NASTY_VALUES);
}

/** Random text of `n` code points mixing ASCII, controls, format characters, surrogates, Arabic and emoji. */
export function randomText(r: Rng, n: number): string {
  const pools = [
    () => String.fromCharCode(0x20 + r.int(95)),
    () => String.fromCharCode(r.int(0x20)),
    () => String.fromCharCode(0x7f + r.int(0x21)),
    () => r.pick(['\u200B', '\u200C', '\u200D', '\u200E', '\u200F', '\u202A', '\u202B', '\u202C', '\u202D', '\u202E', '\u2066', '\u2067', '\u2068', '\u2069', '\uFEFF', '\u061C', '\u2028', '\u2029', '\u00AD', '\u2060', '\u206A', '\uFFF9']),
    () => String.fromCharCode(0xd800 + r.int(0x800)),
    () => String.fromCodePoint(0xe0000 + r.int(0x80)),
    () => String.fromCharCode(0x0600 + r.int(0x100)),
    () => String.fromCodePoint(0x1f300 + r.int(0x300)),
    () => ' ',
  ];
  let s = '';
  for (let i = 0; i < n; i++) s += r.pick(pools)();
  return s;
}

export type Row = Record<string, unknown>;

/** One mutation of a row: a value of another type, a lost or extra column, a renamed one, nasty text, or no object at all. */
export function mutateRow(r: Rng, row: Row): unknown {
  if (typeof row !== 'object' || row === null) return row;
  const keys = Object.keys(row);
  const out: Row = { ...row };
  switch (r.int(9)) {
    case 0:
      if (keys.length) out[r.pick(keys)] = nastyValue(r);
      return out;
    case 1:
      if (keys.length) delete out[r.pick(keys)];
      return out;
    case 2:
      Object.defineProperty(out, r.pick(EXTRA_KEYS), { value: nastyValue(r), enumerable: true, configurable: true, writable: true });
      return out;
    case 3: {
      if (!keys.length) return out;
      const k = r.pick(keys);
      const v = out[k];
      delete out[k];
      out[k.toUpperCase() + (r.chance(0.5) ? '' : ' ')] = v;
      return out;
    }
    case 4: {
      const strings = keys.filter((k) => typeof out[k] === 'string');
      const k = strings.length ? r.pick(strings) : keys.length ? r.pick(keys) : 'x';
      out[k] = String(out[k] ?? '') + r.pick(NASTY_STRINGS) + randomText(r, r.int(10));
      return out;
    }
    case 5:
      return r.pick([null, undefined, 1, 'row', [], [row], NaN]);
    case 6:
      for (const k of keys) if (r.chance(0.5)) out[k] = nastyValue(r);
      return out;
    case 7: {
      const nums = keys.filter((k) => typeof out[k] === 'number');
      if (nums.length) out[r.pick(nums)] = r.pick([String(out[nums[0]]), -1, 2, 1.000001, 2 ** 53 + 2, -(2 ** 53) - 2, 1e300, -1e-300]);
      return out;
    }
    default:
      return out;
  }
}

/** A mutated list of rows: some rows changed, rows repeated, dropped or spliced in from `other`, sometimes far past any cap. */
export function mutateRows(r: Rng, rows: readonly Row[], other: readonly Row[] = []): unknown[] {
  let out: unknown[] = rows.map((row) => (r.chance(0.4) ? mutateRow(r, row) : { ...row }));
  switch (r.int(6)) {
    case 0:
      if (out.length) out = out.concat(Array.from({ length: 1 + r.int(800) }, () => ({ ...(r.pick(rows) as Row) })));
      break;
    case 1:
      out = out.slice(0, r.int(out.length + 1));
      break;
    case 2:
      out = out.concat(other.map((row) => ({ ...row })));
      break;
    case 3:
      out = r.chance(0.5) ? [] : out.reverse();
      break;
    default:
      break;
  }
  return out;
}

/** One random change to parsed JSON somewhere in the tree. */
export function mutateJson(r: Rng, value: unknown, depth = 0): unknown {
  if (depth > 0 && r.chance(0.2)) return nastyValue(r);
  if (Array.isArray(value)) {
    const out = value.slice();
    if (!out.length || r.chance(0.2)) return r.chance(0.5) ? [...out, nastyValue(r)] : out.slice(1);
    if (r.chance(0.1)) return out.concat(out, out);
    const i = r.int(out.length);
    out[i] = mutateJson(r, out[i], depth + 1);
    return out;
  }
  if (value !== null && typeof value === 'object') {
    const out: Row = { ...(value as Row) };
    const keys = Object.keys(out);
    if (!keys.length || r.chance(0.15)) {
      Object.defineProperty(out, r.pick(EXTRA_KEYS), { value: nastyValue(r), enumerable: true, configurable: true, writable: true });
      return out;
    }
    const k = r.pick(keys);
    if (r.chance(0.1)) delete out[k];
    else out[k] = mutateJson(r, out[k], depth + 1);
    return out;
  }
  if (typeof value === 'string') return r.chance(0.5) ? value + r.pick(NASTY_STRINGS) : r.pick(NASTY_STRINGS);
  return nastyValue(r);
}

/** Byte-level changes to a text: flip, cut, repeat or insert, or splice in part of `other`. */
export function mutateText(r: Rng, text: string, other = ''): string {
  let s = text;
  const rounds = 1 + r.int(3);
  for (let i = 0; i < rounds; i++) {
    const at = r.int(s.length + 1);
    switch (r.int(7)) {
      case 0:
        s = s.slice(0, at) + String.fromCharCode(r.int(0x80)) + s.slice(at + 1);
        break;
      case 1:
        s = s.slice(0, at);
        break;
      case 2:
        s = s.slice(at);
        break;
      case 3: {
        const end = Math.min(s.length, at + r.int(64));
        s = s.slice(0, end) + s.slice(at, end).repeat(1 + r.int(4)) + s.slice(end);
        break;
      }
      case 4:
        s = s.slice(0, at) + r.pick(['{', '}', '[', ']', '"', ',', ':', 'null', '1e999', '-0', '\\u0000', '\\ud800', '"\u202E"', '\uFEFF']) + s.slice(at);
        break;
      case 5:
        s = s.slice(0, at) + other.slice(r.int(other.length + 1));
        break;
      default:
        s = s.slice(0, at) + s.slice(at + 1 + r.int(8));
        break;
    }
  }
  return s;
}

/** True when a string shown on a screen holds a control or format character, a line or paragraph separator, or a lone surrogate. */
export function hasUnsafeText(s: string): boolean {
  return /[\p{Cc}\p{Cf}\p{Cs}\u2028\u2029]/u.test(s);
}

/** Runs `n` cases from `seed`, timing each; fails with the case number and seed when one throws or is slow (generous: a loaded machine runs every suite at once). */
export function cases(seed: number, n: number, each: (r: Rng, i: number) => void, maxMsPerCase = 2000): void {
  const r = rng(seed);
  for (let i = 0; i < n; i++) {
    const start = performance.now();
    try {
      each(r, i);
    } catch (e) {
      throw new Error(`fuzz case ${i} (seed ${seed}) failed: ${e instanceof Error ? e.message : String(e)}`, { cause: e });
    }
    const ms = performance.now() - start;
    if (ms > maxMsPerCase) throw new Error(`fuzz case ${i} (seed ${seed}) took ${Math.round(ms)} ms`);
  }
}
