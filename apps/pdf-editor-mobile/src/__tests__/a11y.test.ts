import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const read = (rel: string) => fs.readFileSync(path.join(import.meta.dirname, rel), 'utf8');

test('the crop handles stay on the page photo on a right-to-left phone', () => {
  const crop = read('../scan/crop-editor.tsx');
  // Handles are placed with `left` from the photo's x and dragged by physical x.
  assert.match(crop, /left: x \* size\.w - HANDLE \/ 2/);
  assert.match(crop, /style=\{\{ width: '100%', height: size\.h, direction: 'ltr' \}\}/);
});

test('back arrows point the reading direction in Urdu: the icon button and the editor mirror them', () => {
  assert.match(read('../library/icon-button.tsx'), /style=\{rtlIconTransform\(icon, I18nManager\.isRTL\)\}/);
  assert.match(read('../../app/editor.tsx'), /name="chevron-back" size=\{24\} color=\{c\.text\} style=\{rtlIconTransform\('chevron-back', I18nManager\.isRTL\)\}/);
});

test('the folder and tag pickers say which choice is current, not only with a drawn tick', () => {
  const sheets = read('../library/sheets.tsx');
  // Every row that shows a single-choice tick also reports it as selected.
  const ticks = [...sheets.matchAll(/trailing=\{<Check on=\{([^}]+)\} \/>\}/g)].map((m) => m[1]);
  assert.ok(ticks.length >= 5);
  for (const on of ticks) {
    if (on.startsWith('selected.includes')) continue; // TagsSheet names the state in its label
    assert.ok(sheets.includes(`accessibilityState={{ selected: ${on} }}`), on);
  }
  assert.match(sheets, /accessibilityLabel=\{selected\.includes\(name\) \? `\$\{name\}, selected` : name\}/);
});

test('a PDF that will not open says what happened and what to do, never "Unknown error" or a raw parser message', async () => {
  const { openFailedText } = await import('../editor/bridge.ts');
  for (const detail of [undefined, '', 'Invalid PDF structure.', 'No password given', 'bad XRef entry']) {
    const text = openFailedText(detail);
    assert.match(text, /couldn't be opened/);
    assert.match(text, /try again|another app/);
    assert.doesNotMatch(text, /Unknown error|XRef|Invalid PDF structure/);
  }
  assert.match(openFailedText('No password given'), /password/);
  const editor = read('../../app/editor.tsx');
  assert.match(editor, /Alert\.alert\('Could not open PDF', openFailedText\(msg\.error\)/);
  assert.doesNotMatch(editor, /Unknown error/);
});
