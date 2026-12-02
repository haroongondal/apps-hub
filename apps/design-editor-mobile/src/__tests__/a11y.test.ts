import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');

test('the timelines and the blur slider stay left to right on a right-to-left phone', () => {
  // Each places things with `left` at a physical x and reads physical touches, so a flipped layout would mirror them.
  for (const file of ['../timeline/ClipStrip.tsx', '../timeline/RangeStrip.tsx']) {
    const src = read(file);
    assert.match(src, /left: (leftPx|pad)/, file);
    assert.match(src, /onTouchCancel=\{endPinch\} style=\{\{ gap: space\.sm, direction: 'ltr' \}\}>/, file);
  }
  const slider = read('../photos/StrictnessSlider.tsx');
  assert.match(slider, /left: x - THUMB \/ 2/);
  assert.match(slider, /<View style=\{\{ gap: space\.xs, direction: 'ltr' \}\}>/);
});

test('the editor back chevron is mirrored in Urdu and the unsaved dot is read out', () => {
  const editor = read('../../app/editor.tsx');
  assert.match(editor, /name="chevron-back" size=\{24\} color=\{c\.text\} style=\{rtlIconTransform\('chevron-back', I18nManager\.isRTL\)\}/);
  // A plain View is not an accessibility element on iOS, so its label was never read.
  assert.match(editor, /host\.dot, \{ backgroundColor: c\.accent \}\]\} accessible accessibilityLabel="Not saved yet"/);
});
