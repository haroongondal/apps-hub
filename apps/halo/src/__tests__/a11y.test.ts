import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const read = (rel: string) => readFileSync(join(import.meta.dirname, rel), 'utf8');

test('the Notch accent swatches are named, report checked and are big enough to tap', () => {
  const src = read('../island/SettingsScreen.tsx');
  const swatch = /<Pressable\s+key=\{a\}[\s\S]*?\/>/.exec(src)?.[0] ?? '';
  // TalkBack and VoiceOver read a radio's state from `checked`, not `selected`.
  assert.match(swatch, /accessibilityRole="radio"\s+accessibilityState=\{\{ checked: selected \}\}/);
  // 32 dp plus 6 dp of slop on each side is 44 dp; the 12 dp gap keeps neighbours apart.
  assert.match(swatch, /width: 32,\s+height: 32,/);
  assert.match(swatch, /hitSlop=\{6\}/);
  assert.match(src, /gap: 12, paddingHorizontal: 16/);
  assert.match(src, /accessibilityRole="radiogroup" accessibilityLabel="Accent"/);
});

test('the stepper buttons say what they do, not "minus" and "plus", and the value is read when it changes', () => {
  const src = read('../Stepper.tsx');
  assert.match(src, /label="−"[^\n]*accessibilityLabel=\{`Lower \$\{name\}`\}/);
  assert.match(src, /label="\+"[^\n]*accessibilityLabel=\{`Raise \$\{name\}`\}/);
  assert.match(src, /accessibilityLabel=\{`\$\{label\} \$\{show\(value\)\}`\} accessibilityLiveRegion="polite"/);
});

test('the app picker letter stands in for an icon: hidden from screen readers and kept inside its circle', () => {
  const src = read('../AppPicker.tsx');
  assert.match(src, /<View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style=\{\{ width: 36, height: 36/);
  assert.match(src, /<Text variant="bodyStrong" tone="muted" maxFontSizeMultiplier=\{1\.5\}>\s*\{label\.charAt\(0\)/);
});
