import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ARABIC_LINE_HEIGHT_RATIO, hasArabicScript, lineHeightFor, textOfChildren } from '../script.ts';

test('detects Urdu, Arabic and mixed text, not Latin or empty', () => {
  assert.equal(hasArabicScript('بیک اپ مکمل ہو گیا'), true);
  assert.equal(hasArabicScript('اكتمل النسخ'), true);
  assert.equal(hasArabicScript('Open فائل report.pdf'), true);
  assert.equal(hasArabicScript('Backup mukammal hua'), false);
  assert.equal(hasArabicScript('12:30 PM'), false);
  assert.equal(hasArabicScript(''), false);
  assert.equal(hasArabicScript(null), false);
  assert.equal(hasArabicScript(undefined), false);
});

test('Latin keeps the token line height; Arabic script gets at least 1.7 times the size', () => {
  assert.equal(lineHeightFor('Hello', 16, 23), 23);
  assert.equal(lineHeightFor('سلام', 16, 23), Math.round(16 * ARABIC_LINE_HEIGHT_RATIO));
  assert.equal(lineHeightFor('سلام', 16, 23), 27);
  // never shrinks a token that is already taller
  assert.equal(lineHeightFor('سلام', 12, 40), 40);
});

test('textOfChildren joins strings and numbers and skips elements', () => {
  assert.equal(textOfChildren('a'), 'a');
  assert.equal(textOfChildren(['x', 3, { type: 'span' }, ['y']]), 'x3y');
  assert.equal(textOfChildren(undefined), '');
});

test('Urdu-only letters, Arabic-Indic digits, presentation forms and text mixed with emoji all count; marks alone do not', () => {
  for (const s of ['ے', 'ں', 'ۓ', 'ڑ', 'ٹ', '۱۲۳', '١٢٣', 'ﷺ', 'ﻻ', '👍 ٹھیک ہے', 'Rs. ۵۰۰']) assert.equal(hasArabicScript(s), true, s);
  // Direction marks and isolates are not letters: a Latin line wrapped in them keeps its own line height.
  for (const s of ['‏', '⁧Hello⁩', '؜', '👍', 'Ünïcödé', 'שלום']) assert.equal(hasArabicScript(s), s === '؜', s);
});

test('every type variant gives Urdu a taller line than the font size and never shrinks a token', async () => {
  const { type } = await import('../tokens.ts');
  for (const [name, t] of Object.entries(type)) {
    const h = lineHeightFor('اردو', t.size, t.lineHeight);
    assert.ok(h >= Math.round(t.size * ARABIC_LINE_HEIGHT_RATIO), name);
    assert.ok(h >= t.lineHeight, name);
    assert.equal(lineHeightFor('Urdu', t.size, t.lineHeight), t.lineHeight, name);
  }
});

test('textOfChildren reads nested fragments and skips booleans and null, as React does', () => {
  assert.equal(textOfChildren(['کل ', 3, ' ', null, false, true, ['دن']]), 'کل 3 دن');
  assert.equal(hasArabicScript(textOfChildren([{ props: { children: 'اردو' } }, 'Latin'])), false);
});
