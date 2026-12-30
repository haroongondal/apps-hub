import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import type { PatternInfo } from '../../modules/halo-engine/src/index.ts';
import { space } from '@apps-hub/ui/tokens';
import { drawOrder, styleGroups } from '../styles.ts';

const read = (rel: string) => readFileSync(join(import.meta.dirname, rel), 'utf8');
const list: PatternInfo[] = [
  { id: 'pulse-ring', family: 'lights', name: 'Pulse ring' },
  { id: 'breath', family: 'lights', name: 'Breath' },
  { id: 'comet', family: 'lines', name: 'Comet' },
];

test('L3: the style in use is first, and it stays in its own group too', () => {
  const { inUse, families } = styleGroups(list, 'comet');
  assert.deepEqual(inUse, list[2]);
  assert.deepEqual(families.map(([f, p]) => [f, p.map((x) => x.id)]), [['lights', ['pulse-ring', 'breath']], ['lines', ['comet']]]);
});

test('L3: a style this version does not know shows as the one the engine draws instead', () => {
  assert.equal(styleGroups(list, 'gone').inUse?.id, 'pulse-ring');
});

test('L3: the picture of the style in use is drawn first', () => {
  assert.deepEqual(drawOrder(list, 'comet'), ['comet', 'pulse-ring', 'breath']);
  assert.deepEqual(drawOrder(list, 'gone'), ['pulse-ring', 'breath', 'comet']);
});

test('L3: the Lights screen starts with the style in use and marks it in the grid for a screen reader', () => {
  const src = read('../LightsScreen.tsx');
  assert.ok(src.indexOf('title="In use"') > 0 && src.indexOf('title="In use"') < src.indexOf('families.map('));
  const cell = read('../StylePicker.tsx');
  assert.match(cell, /accessibilityRole="radio"\s+accessibilityState=\{\{ checked: selected \}\}/);
  assert.match(cell, /accessibilityRole="radiogroup"/);
});

test('L3: the pictures come from Halo\'s own drawing code through one native call, one at a time', () => {
  const engine = read('../../modules/halo-engine/src/index.ts');
  assert.match(engine, /renderStyle: async \(patternId, colours, width, height\) =>/);
  assert.match(read('../../modules/halo-engine/android/src/main/java/expo/modules/haloengine/HaloEngineModule.kt'), /AsyncFunction\("renderStyle"\)/);
  assert.match(read('../StylePicker.tsx'), /for \(const id of order\)/);
});

test('clock faces sit three to a row on a small phone, and a lone last one does not grow across the card', () => {
  const row = 360 - 2 * space.lg - 2 * space.md; // the card's inside on a 360 dp wide phone
  const cell = /width: '(\d+)%'(?:, flexGrow: 1, maxWidth: '(\d+)%')?, gap: space\.xs/.exec(read('../FacePicker.tsx'));
  assert.ok(cell);
  assert.ok((3 * Number(cell[1]) * row) / 100 + 2 * space.md <= row, 'three fit');
  assert.ok((4 * Number(cell[1]) * row) / 100 + 3 * space.md > row, 'a fourth does not');
  assert.ok(Number(cell[2]) <= 34, 'one alone keeps its size');
});

test('a last row of one or two is filled up with empty places, so its pictures are as wide as those above', () => {
  const picker = read('../FacePicker.tsx');
  assert.match(picker, /length: \(3 - \(Children\.count\(children\) % 3\)\) % 3 \}, \(_, i\) => <View key=\{i\} style=\{CELL\} \/>/);
  assert.match(picker, /<Pressable[\s\S]*?style=\{CELL\}/, 'the same width as a picture');
});

test('a preview shows today with the time it shows, as the always-on screen does', () => {
  const preview = read('../../modules/halo-engine/android/src/main/java/expo/modules/haloengine/android/FacePreview.kt');
  assert.doesNotMatch(preview, /18 Nov|2026|SAMPLE_DAY/);
  assert.match(preview, /LocalDate\.now\(\)\.toEpochDay\(\)/);
  const words = /DateFormat\.format\(DateFormat\.getBestDateTimePattern\(Locale\.getDefault\(\), "EEEdMMM"\), now\)\.toString\(\)/;
  assert.match(preview, words);
  assert.match(read('../../modules/halo-engine/android/src/main/java/expo/modules/haloengine/android/FaceView.kt'), words, 'the same words as the screen itself');
});
