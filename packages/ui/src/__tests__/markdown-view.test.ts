// What markdown.tsx does with a link, read from its source: there is no renderer in these tests.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const view = fs.readFileSync(path.join(import.meta.dirname, '../markdown.tsx'), 'utf8');

test('the markdown part opens only an address its list allows, after asking, and nothing without a list', () => {
  assert.equal(view.match(/openURL\(/g)?.length, 1);
  assert.equal(view.match(/askToOpen\(/g)?.length, 2, 'one definition and one use');
  assert.match(view, /const link = addressToOpen\(s, openable\);/);
  assert.match(view, /onPress=\{link \? \(\) => askToOpen\(link\) : undefined\}/);
  assert.match(view, /Alert\.alert\('Open this link\?', url,/);
  assert.doesNotMatch(view, /openable = \[[^\]]|\.link\b(?!s)/, 'no default list, and the view never reads an address past the check');
});

test('the markdown part never loads a picture', () => {
  assert.doesNotMatch(view, /\bImage\b/);
});
