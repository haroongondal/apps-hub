import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const read = (rel: string) => readFileSync(join(import.meta.dirname, rel), 'utf8');

test('the vault row letter is not read before the name and fits its box at large text', () => {
  const src = read('../VaultScreen.tsx');
  assert.match(src, /<View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style=\{\{ width: 36, height: 36/);
  // bodyStrong is 23 dp tall; at 1.5 times it is 34.5 dp, inside 36.
  assert.match(src, /<Text variant="bodyStrong" tone="accent" maxFontSizeMultiplier=\{1\.5\}>\s*\{r\.name\.trim\(\)\.charAt\(0\)/);
});
