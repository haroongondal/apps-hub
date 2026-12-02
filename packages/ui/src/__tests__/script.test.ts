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
