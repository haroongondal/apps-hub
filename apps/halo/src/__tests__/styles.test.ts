import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import type { PatternInfo } from '../../modules/halo-engine/src/index.ts';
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
