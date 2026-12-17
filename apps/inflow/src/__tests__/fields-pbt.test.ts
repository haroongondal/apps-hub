// Property test of the to-do date field and the AI limit field, as the edit sheets use them: what the sheet shows for a saved
// to-do (dueInput) reads back to the same minute (parseDue), every text either reads to a real local time or is refused (never
// silently moved to another day), and the limit field takes exactly the amounts from 0.01 to 100 dollars.
import assert from 'node:assert/strict';
import test from 'node:test';
import { parseCap } from '../ai.ts';
import { dueInput, parseDue } from '../todos.ts';

function rng(seed: number) {
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { int: (n: number) => Math.floor(next() * n), pick: <T>(xs: readonly T[]) => xs[Math.floor(next() * xs.length)] };
}

const MIN = 60_000;

test('a saved due time shown in the edit field reads back to the same minute', () => {
  const r = rng(22);
  for (let i = 0; i < 20_000; i++) {
    // Minutes from 1970 to 2100, as the store keeps them (whole minutes; a date alone is 23:59).
    const at = r.int(Math.floor(4_102_444_800_000 / MIN)) * MIN;
    const shown = dueInput(at);
    assert.equal(parseDue(shown), at, `${at} shown as ${shown}`);
    // A due time with seconds (another app's to-do) is shown and saved at its minute, never another one.
    const withSeconds = at + r.int(MIN);
    assert.equal(parseDue(dueInput(withSeconds)), at, `${withSeconds}`);
  }
  assert.equal(dueInput(null), '');
  assert.equal(parseDue(''), null);
});

test('typed due dates either read to exactly that local day and time or are refused', () => {
  const r = rng(23);
  const pad = (n: number, w: number) => String(n).padStart(w, '0');
  for (let i = 0; i < 20_000; i++) {
    const y = r.pick([1999, 2024, 2026, 2027, 2028, 2100, 2400, 1900, 999, 10000]);
    const mo = r.int(14);
    const d = r.int(33);
    const withTime = r.int(3) > 0;
    const h = r.int(26);
    const mi = r.int(62);
    const sep = r.pick([' ', 'T', '  ', '_']);
    const text = `${r.pick(['', ' '])}${y}-${r.int(2) ? pad(mo, 2) : mo}-${r.int(2) ? pad(d, 2) : d}${withTime ? `${sep}${pad(h, r.pick([1, 2]))}:${pad(mi, 2)}` : ''}${r.pick(['', ' '])}`;
    const got = parseDue(text);
    const real = new Date(y, mo - 1, d, withTime ? h : 23, withTime ? mi : 59);
    const exists = y >= 1000 && y <= 9999 && mo >= 1 && mo <= 12 && d >= 1 && real.getDate() === d && real.getMonth() === mo - 1
      && (!withTime || (h <= 23 && mi <= 59 && (sep === ' ' || sep === 'T'))) && String(mi).length <= 2;
    if (!exists) {
      assert.equal(got, 'invalid', text);
      continue;
    }
    assert.equal(got, real.getTime(), text);
    const back = new Date(got as number);
    assert.deepEqual([back.getFullYear(), back.getMonth() + 1, back.getDate()], [y, mo, d], `${text} moved to another day`);
  }
});

test('the AI limit takes exactly the amounts from 0.01 to 100 dollars', () => {
  const r = rng(24);
  for (let i = 0; i < 20_000; i++) {
    const whole = r.pick(['0', '1', '5', '99', '100', '101', '1000', '00', '007']);
    const frac = r.pick(['', '.', '.0', '.01', '.009', '.5', '.99', '.000001', '.1.2']);
    const text = `${r.pick(['', ' ', '$', ' $'])}${r.pick(['', '-', '+'])}${whole}${frac}${r.pick(['', ' ', ' dollars', 'e2'])}`;
    const got = parseCap(text);
    const body = text.trim().replace(/^\$/, '');
    const n = /^\d+(\.\d+)?$/.test(body) ? Number(body) : NaN;
    assert.equal(got, Number.isNaN(n) || n < 0.01 || n > 100 ? 'invalid' : n, JSON.stringify(text));
  }
  assert.equal(parseCap('  '), null);
});
