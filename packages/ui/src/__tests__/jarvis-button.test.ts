// The Jarvis button is one part for every app, read from its source: there is no renderer in these tests.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const src = fs.readFileSync(path.join(import.meta.dirname, '../jarvis-button.tsx'), 'utf8');

test('the button is nothing until `ready` says yes, and it looks again each time the app comes back', () => {
  assert.match(src, /useState\(false\)/);
  assert.match(src, /if \(!shown\) return null;/);
  assert.match(src, /look\(\);\s*const sub = AppState\.addEventListener\('change', \(s\) => \{\s*if \(s === 'active'\) look\(\);/);
  assert.match(src, /return \(\) => sub\.remove\(\);/);
  // A start that failed means that AI hub is gone or lost its key: the button goes.
  assert.match(src, /onPress=\{\(\) => void jarvis\.open\(\)\.then\(setShown\)\}/);
});

test('every app shows and speaks the same: the words are here, and an app can only say how to open it', () => {
  assert.match(src, /export function JarvisButton\(\{ jarvis \}: \{ jarvis: JarvisOpener \}\)/);
  assert.match(src, /<Button label="Jarvis" variant="secondary" size="sm" accessibilityHint="[^"]+"/);
  assert.doesNotMatch(src, /ai-hub|aihub|com\.haroon|inflow|deputy|nexus/i, 'no app logic in the shared part');
});
