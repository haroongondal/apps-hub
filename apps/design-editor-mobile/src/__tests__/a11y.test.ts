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

test('the playhead time stays inside its 60 by 20 chip at large text', () => {
  for (const file of ['../timeline/ClipStrip.tsx', '../timeline/RangeStrip.tsx']) {
    const src = read(file);
    assert.match(src, /left: pad - 30, width: 60, height: 20/, file);
    // caption is 16 dp tall; at 1.2 times it is 19.2 dp, inside 20.
    assert.match(src, /<Text variant="caption" style=\{\{ color: c\.bg \}\} maxFontSizeMultiplier=\{1\.2\}>\{timeText\(headS\)\}<\/Text>/, file);
  }
});
