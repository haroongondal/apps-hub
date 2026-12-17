import test from 'node:test';
import assert from 'node:assert/strict';

import { normalizeForSearch } from '../normalize.ts';

// Invisible and look-alike characters are written as code points so an editor can't change them unseen.

test('harakat (U+064B–U+065F, U+0670) are stripped', () => {
  assert.equal(normalizeForSearch('\u{0643}\u{064E}\u{062A}\u{064E}\u{0628}\u{064E}'), '\u{06A9}\u{062A}\u{0628}');
  assert.equal(normalizeForSearch('\u{0627}\u{0644}\u{0644}\u{0670}\u{0647}'), '\u{0627}\u{0644}\u{0644}\u{06C1}');
  assert.equal(normalizeForSearch('\u{064B}'), '');
  assert.equal(normalizeForSearch('\u{065F}'), '');
});

test('tatweel is stripped', () => {
  assert.equal(normalizeForSearch('\u{0643}\u{0640}\u{062A}\u{0640}\u{0627}\u{0628}'), '\u{06A9}\u{062A}\u{0627}\u{0628}');
});

test('ZWNJ and ZWJ are stripped so the word joins up', () => {
  assert.equal(
    normalizeForSearch('\u{0645}\u{06CC}\u{200C}\u{062E}\u{0648}\u{0627}\u{0647}\u{0645}'),
    '\u{0645}\u{06CC}\u{062E}\u{0648}\u{0627}\u{06C1}\u{0645}',
  );
  assert.equal(normalizeForSearch('a\u{200D}b'), 'ab');
});

test('Arabic yeh and kaf map to the Persian and Urdu forms', () => {
  assert.equal(normalizeForSearch('\u{064A}'), '\u{06CC}');
  assert.equal(normalizeForSearch('\u{0643}'), '\u{06A9}');
  assert.equal(normalizeForSearch('\u{0643}\u{062A}\u{0627}\u{0628}'), normalizeForSearch('\u{06A9}\u{062A}\u{0627}\u{0628}'));
});

test('the Persian and Urdu letters themselves are left alone', () => {
  assert.equal(normalizeForSearch('\u{06CC}\u{06A9}'), '\u{06CC}\u{06A9}');
});

test('NFKC folds presentation forms before the maps run', () => {
  assert.equal(normalizeForSearch('\u{FEFC}'), '\u{0644}\u{0627}'); // lam-alef final form: the Hermes check
  assert.equal(normalizeForSearch('\u{FEF1}'), '\u{06CC}'); // isolated Arabic yeh, then the yeh map
});

test('Latin passes through apart from NFKC folding', () => {
  assert.equal(normalizeForSearch('Invoice caf\u{00E9} 42'), 'Invoice caf\u{00E9} 42');
  assert.equal(normalizeForSearch('cafe\u{0301}'), 'caf\u{00E9}');
  assert.equal(normalizeForSearch('\u{FB01}ne'), 'fine');
  assert.equal(normalizeForSearch('\u{FF21}\u{FF22}\u{FF23}'), 'ABC');
});

// Owner, 2026-12-02: Urdu keyboards type ہ and ی, Arabic text has ه, ة and ى, and either may write its own digits.
test('the heh forms and teh marbuta fold to heh goal (U+06C1)', () => {
  for (const heh of ['\u{0647}', '\u{06BE}', '\u{0629}', '\u{06C3}', '\u{06C1}', '\u{06C2}', '\u{06C0}', '\u{06C1}\u{0654}', '\u{0647}\u{0654}', '\u{FEE9}']) {
    assert.equal(normalizeForSearch(heh), '\u{06C1}', heh.codePointAt(0)!.toString(16));
  }
  // مدرسة (Arabic) and مدرسہ (Urdu) are one word
  assert.equal(normalizeForSearch('\u{0645}\u{062F}\u{0631}\u{0633}\u{0629}'), normalizeForSearch('\u{0645}\u{062F}\u{0631}\u{0633}\u{06C1}'));
});

test('alef maksura and Arabic yeh fold to Urdu yeh (U+06CC); barree yeh stays apart', () => {
  for (const yeh of ['\u{0649}', '\u{064A}', '\u{06CC}', '\u{FEEF}']) assert.equal(normalizeForSearch(yeh), '\u{06CC}');
  assert.equal(normalizeForSearch('\u{06D2}'), '\u{06D2}');
});

test('Arabic-Indic and Extended Arabic-Indic digits fold to ASCII', () => {
  assert.equal(normalizeForSearch('\u{0660}\u{0661}\u{0662}\u{0663}\u{0664}\u{0665}\u{0666}\u{0667}\u{0668}\u{0669}'), '0123456789');
  assert.equal(normalizeForSearch('\u{06F0}\u{06F1}\u{06F2}\u{06F3}\u{06F4}\u{06F5}\u{06F6}\u{06F7}\u{06F8}\u{06F9}'), '0123456789');
  assert.equal(normalizeForSearch('INV-\u{06F2}\u{06F2}\u{06F3}\u{06F1}'), 'INV-2231');
});

test('the soft hyphen is dropped so a hyphenated word joins up', () => {
  assert.equal(normalizeForSearch('park\u{00AD}ing'), 'parking');
});

// The rules before 2026-12-02, which rows indexed earlier were folded with.
const oldFold = (t: string) => t.normalize('NFKC').replace(/[\u{064B}-\u{065F}\u{0670}\u{0640}\u{200C}\u{200D}]/gu, '').replace(/\u{064A}/gu, '\u{06CC}').replace(/\u{0643}/gu, '\u{06A9}');

test('folding folded text changes nothing (library step 8 folds old rows again)', () => {
  const pool = [...'\u{0627}\u{0628}\u{0647}\u{06BE}\u{0629}\u{06C1}\u{06C2}\u{06C3}\u{0649}\u{064A}\u{06CC}\u{0626}\u{0643}\u{06A9}\u{0654}\u{064E}\u{0640}\u{00AD}\u{200C}\u{0661}\u{06F5}\u{FEE9}\u{FEF1}\u{FB01}\u{0301}e a'];
  let seed = 7;
  const next = () => (seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31);
  for (let i = 0; i < 2_000; i++) {
    const s = Array.from({ length: 1 + (next() % 12) }, () => pool[next() % pool.length]).join('');
    const once = normalizeForSearch(s);
    assert.equal(normalizeForSearch(once), once, JSON.stringify(s));
    assert.equal(normalizeForSearch(oldFold(s)), once, JSON.stringify(s)); // a row folded by the old rules folds to the same text
  }
});

test('a joiner or tatweel between a letter and its mark no longer keeps them apart', () => {
  assert.equal(normalizeForSearch('e\u{200C}\u{0301}'), '\u{00E9}');
});

test('the empty string stays empty', () => {
  assert.equal(normalizeForSearch(''), '');
});
