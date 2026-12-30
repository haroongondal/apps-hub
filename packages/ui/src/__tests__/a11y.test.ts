import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

import { countControls, fieldAccessibilityHint, hasControl, LARGE_FONT_SCALE, maxFontScaleFor, mirrorsInRtl, rtlIconTransform, slopFor, stacksTrailing } from '../a11y.ts';
import { touch, type, type TypeVariant } from '../tokens.ts';

const src = fs.readFileSync(new URL('../components.tsx', import.meta.url), 'utf8');
const body = (name: string) => new RegExp(`export function ${name}\\b[\\s\\S]*?\\n}\\n`).exec(src)?.[0] ?? '';

// React elements as JSX builds them: plain objects with a type and props.
const el = (t: unknown, props: Record<string, unknown> = {}) => ({ $$typeof: Symbol.for('react.transitional.element'), type: t, props });
const noop = () => {};

test('a trailing switch, button, segmented control or record menu counts as a control; a pill or text does not', () => {
  const RecordMenu = () => null;
  assert.equal(hasControl(el('RCTSwitch', { value: true, onValueChange: noop })), true);
  assert.equal(hasControl(el('Button', { label: 'Done', onPress: noop })), true);
  assert.equal(hasControl(el('Segmented', { onChange: noop, options: [] })), true);
  assert.equal(hasControl(el(RecordMenu, { title: 'x', actions: [] }), [RecordMenu]), true);
  // Inside a wrapping View, among other things, and in arrays.
  assert.equal(hasControl(el('View', { children: [el('Pill', { label: 'In use' }), el(RecordMenu, { title: 'x', actions: [] })] }), [RecordMenu]), true);
  assert.equal(hasControl(el('View', { children: [[false, el('Text', { children: 'a' })], el('Button', { onPress: noop })] })), true);
  // Not controls.
  for (const n of [undefined, null, false, 0, '›', 'Connected', el('Pill', { label: 'In use', tone: 'accent' }), el('Text', { children: '3 apps' }), el('View', { children: [el('Dot', {}), 'x'] })]) {
    assert.equal(hasControl(n, [RecordMenu]), false, String(n));
  }
  // A RecordMenu is not a control unless the caller names it (its handlers live inside).
  assert.equal(hasControl(el(RecordMenu, { title: 'x', actions: [] })), false);
});

test('hasControl stops on a deep or cyclic tree instead of overflowing the stack', () => {
  let deep: unknown = el('Button', { onPress: noop });
  for (let i = 0; i < 50; i++) deep = el('View', { children: deep });
  assert.equal(hasControl(deep), false);
  const loop: { type: string; props: { children?: unknown } } = { type: 'View', props: {} };
  loop.props.children = loop;
  assert.equal(hasControl(loop), false);
});

test('a pressable Row puts a trailing control beside its button, so VoiceOver can reach it', () => {
  const row = body('Row');
  assert.match(row, /const apart = !!onPress && hasControl\(trailing, \[RecordMenu\]\);/);
  assert.match(row, /\{apart \|\| stack \? null : trailing\}/);
  assert.match(row, /if \(!apart\) return button;[\s\S]*\{button\}\s*<View style=\{\{ paddingEnd: space\.lg \}\}>\{trailing\}<\/View>/);
});

test('only the big type variants stop growing at 1.5 times; body, meta and caption follow the system size', () => {
  for (const v of Object.keys(type) as TypeVariant[]) {
    const cap = maxFontScaleFor(v);
    if (v === 'display' || v === 'title' || v === 'readout') {
      assert.equal(cap, 1.5, v);
      // Still at least twice body text at the cap.
      assert.ok(type[v].size * (cap ?? 1) >= type.body.size * 2, v);
    } else assert.equal(cap, undefined, v);
  }
  assert.match(body('Text'), /<RNText\s+maxFontSizeMultiplier=\{maxFontScaleFor\(variant\)\}\s+\{\.\.\.rest\}/);
});

test('a field reads its error, else its hint, when focused; a screen can still give its own hint', () => {
  assert.equal(fieldAccessibilityHint({ error: 'Type a number.', hint: 'In minutes' }), 'Type a number.');
  assert.equal(fieldAccessibilityHint({ error: null, hint: 'In minutes' }), 'In minutes');
  assert.equal(fieldAccessibilityHint({ error: '', hint: '' }), undefined);
  assert.equal(fieldAccessibilityHint({ error: 'Bad', hint: 'x', own: 'Mine' }), 'Mine');
  const field = body('Field');
  assert.match(field, /accessibilityHint=\{fieldAccessibilityHint\(\{ error, hint, own: input\.accessibilityHint \}\)\}/);
  // After the spread, so the computed hint is not lost to `{...input}` (own is passed in).
  assert.ok(field.indexOf('{...input}') < field.indexOf('accessibilityHint={fieldAccessibilityHint'));
  assert.match(field, /<Text variant="caption" tone="muted" importantForAccessibility="no" accessibilityElementsHidden>/);
  assert.match(field, /useAnnounce\(error\);/);
});

test('errors and the undo bar are read out on iOS too, which has no live regions', () => {
  assert.match(src, /if \(Platform\.OS === 'ios' && message\) AccessibilityInfo\.announceForAccessibility\(message\);/);
  assert.match(body('Notice'), /useAnnounce\(tone === 'danger'/);
  const bar = fs.readFileSync(new URL('../undo-bar.tsx', import.meta.url), 'utf8');
  assert.match(bar, /useAnnounce\(message\);/);
});

test('segments reach the 48 dp touch target; the sheet backdrop is a button', () => {
  assert.equal(slopFor(40), 4);
  assert.equal(slopFor(36), 6);
  assert.equal(slopFor(touch), 0);
  assert.equal(slopFor(60), 0);
  assert.equal(40 + 2 * slopFor(40), touch);
  assert.match(body('Segmented'), /hitSlop=\{\{ top: slopFor\(40\), bottom: slopFor\(40\) \}\}/);
  assert.match(body('Sheet'), /<Pressable onPress=\{\(\) => onClose\(\)\} accessibilityRole="button" accessibilityLabel="Close"/);
});

test('back and forward icons flip in a right-to-left layout; others do not', () => {
  for (const i of ['arrow-back', 'arrow-forward', 'chevron-back', 'chevron-forward-outline', 'caret-back-sharp', 'arrow-back-circle-outline']) assert.equal(mirrorsInRtl(i), true, i);
  for (const i of ['close', 'add', 'arrow-up-circle', 'share-outline', 'play', 'play-back', 'chevron-down', 'arrow-backward-x']) assert.equal(mirrorsInRtl(i), false, i);
  assert.deepEqual(rtlIconTransform('arrow-back', true), { transform: [{ scaleX: -1 }] });
  assert.equal(rtlIconTransform('arrow-back', false), null);
  assert.equal(rtlIconTransform('close', true), null);
});

test('the busy bar sweeps from the leading edge in both directions', () => {
  assert.match(body('Progress'), /I18nManager\.isRTL \? \[0\.35 \* width, -width\] : \[-0\.35 \* width, width\]/);
});

test('a pressable Row passes its selected or checked state to the screen reader', () => {
  const row = body('Row');
  assert.match(src, /accessibilityState\?: AccessibilityState;/);
  assert.match(row, /accessibilityHint=\{accessibilityHint\}\s+accessibilityState=\{accessibilityState\}/);
});

test('at large text a segmented control or a group of controls moves below the title; otherwise the row is unchanged', () => {
  const Segmented = () => null;
  const RecordMenu = () => null;
  const seg = el(Segmented, { options: [], value: 'a', onChange: noop, accessibilityLabel: 'Size' });
  const stepper = el('View', { children: [el('Button', { label: '−', onPress: noop }), el('Text', { children: '3' }), el('Button', { label: '+', onPress: noop })] });
  const runAndMenu = el('View', { children: [el('Button', { label: 'Run', onPress: noop }), el(RecordMenu, { title: 't', actions: [] })] });
  const sw = el('RCTSwitch', { value: true, onValueChange: noop });
  const menu = el(RecordMenu, { title: 't', actions: [] });
  const pill = el('Pill', { label: 'In use' });
  const wide = [Segmented];
  const ctl = [RecordMenu];
  assert.equal(LARGE_FONT_SCALE, 1.3);
  for (const scale of [1.3, 1.5, 2, 3.1]) {
    assert.equal(stacksTrailing(seg, scale, wide, ctl), true, `segmented ${scale}`);
    assert.equal(stacksTrailing(el('View', { children: seg }), scale, wide, ctl), true, `wrapped segmented ${scale}`);
    assert.equal(stacksTrailing(stepper, scale, wide, ctl), true, `stepper ${scale}`);
    assert.equal(stacksTrailing(runAndMenu, scale, wide, ctl), true, `button and menu ${scale}`);
    // One narrow control or no control stays beside the title.
    for (const n of [sw, menu, pill, undefined, null, 'x']) assert.equal(stacksTrailing(n, scale, wide, ctl), false, `${String(n)} ${scale}`);
  }
  // Normal and slightly larger text, and a bad scale, keep the normal layout.
  for (const scale of [0.85, 1, 1.15, 1.29, Number.NaN]) {
    for (const n of [seg, stepper, runAndMenu, sw]) assert.equal(stacksTrailing(n, scale, wide, ctl), false, `${scale}`);
  }
  assert.equal(countControls(stepper), 2);
  assert.equal(countControls(runAndMenu, ctl), 2);
  // A control's insides are not counted twice.
  assert.equal(countControls(el('Button', { onPress: noop, children: el('Text', { onPress: noop }) })), 1);
});

test('Row stacks a wide trailing control below the title at large text, for a plain and a pressable row', () => {
  const row = body('Row');
  assert.match(row, /const \{ fontScale \} = useWindowDimensions\(\);\s+const stack = stacksTrailing\(trailing, fontScale, \[Segmented\], \[RecordMenu\]\);/);
  assert.match(row, /\{apart \|\| stack \? null : trailing\}\s+<\/View>\s+\{stack && !apart \? trailing : null\}\s+\{children\}/);
  assert.match(row, /apart && !stack && \{ flex: 1, paddingEnd: space\.md \}/);
  assert.match(row, /if \(stack\) \{\s+return \(\s+<View>\s+\{button\}\s+<View style=\{\{ paddingHorizontal: space\.lg, paddingBottom: space\.md \+ 2 \}\}>\{trailing\}<\/View>/);
});

test('no shared part hands the tap event on: a native function passed as the handler throws on an argument it does not take', () => {
  const bar = fs.readFileSync(new URL('../undo-bar.tsx', import.meta.url), 'utf8');
  for (const [name, code] of [['components.tsx', src], ['undo-bar.tsx', bar]] as const) {
    assert.deepEqual(code.match(/on(?:Press|LongPress|RequestClose)=\{on[A-Z]\w*\}/g) ?? [], [], name);
  }
});

test('a scrolling Screen passes its scroll place and height on to the page, so the page can come back to where it was', () => {
  assert.match(body('Screen'), /<ScrollView\s+ref=\{scrollRef\}\s+onScroll=\{onScroll\}\s+onContentSizeChange=\{onContentSizeChange\}/);
});
