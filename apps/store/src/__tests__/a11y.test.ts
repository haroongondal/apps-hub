import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

test('the app monogram letter fits its 44 dp box at large text', () => {
  const src = readFileSync(join(import.meta.dirname, '../../App.tsx'), 'utf8');
  const mono = /function Monogram[\s\S]*?\n}\n/.exec(src)?.[0] ?? '';
  assert.match(mono, /width: 44, height: 44/);
  // heading is 25 dp tall; at 1.5 times it is 37.5 dp, inside 44.
  assert.match(mono, /<Text variant="heading" style=\{\{ fontFamily: fonts\.heavy \}\} maxFontSizeMultiplier=\{1\.5\}>/);
});
