import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { PAGE_SIZES, blankDesign, blankFace, screenPage } from '../editor/pageSizes.ts';

test('the New design sizes are the editor page\'s Resize presets', () => {
  const app = readFileSync(new URL('../../../../packages/design-editor-engine/app.js', import.meta.url), 'utf8');
  const body = /const PRESETS = \[([\s\S]*?)\n\];/.exec(app)?.[1] ?? '';
  const presets = [...body.matchAll(/\['([^']+)', (\d+), (\d+)\]/g)].map(m => [m[1], Number(m[2]), Number(m[3])]);
  assert.deepEqual(PAGE_SIZES.map(s => [...s]), presets);
});

test('a blank design is what the page restores: a size and one empty white page', () => {
  const d = JSON.parse(blankDesign(1080, 1920));
  assert.deepEqual([d.W, d.H, d.pages.length, d.pages[0].objects.length], [1080, 1920, 1, 0]);
});

test('an always-on face starts black, upright and at the phone\'s own size', () => {
  assert.deepEqual(screenPage(392.727, 872.727, 2.75), [1080, 2400]);
  assert.deepEqual(screenPage(872.727, 392.727, 2.75), [1080, 2400], 'the phone may lie on its side');
  assert.deepEqual(JSON.parse(blankFace(1080, 2400)), { W: 1080, H: 2400, pages: [{ objects: [], background: '#000000' }] });
  assert.equal(JSON.parse(blankDesign(1080, 2400)).pages[0].background, '#ffffff');
});

test('the face button opens the editor with the starter, and the editor answers Send to Halo', () => {
  const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');
  assert.match(read('../../app/(tabs)/index.tsx'), /label="Make an always-on face"[\s\S]*?onPress=\{newFace\}/);
  assert.match(read('../../app/(tabs)/index.tsx'), /params: \{ name: 'Untitled', face: '1' \}/);
  const editor = read('../../app/editor.tsx');
  assert.match(editor, /cmd: 'startFace'/);
  assert.match(editor, /case 'sendFace': \{\s*injectCommand\(webRef, replyOk\(msg\.reqId, await DesignMedia\.sendFaceToHalo\(msg\.text\)\)\);/);
  assert.match(read('../../../../packages/design-editor-engine/live-parts.js'), /MENU\.startFace = /);
});
