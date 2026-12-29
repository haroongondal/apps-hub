// The Jarvis button in Inflow: on Home alone, so never on the lock screen, and it gives Inflow no extra unlocked time.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { appStateDecision, endPermissionPrompt } from '../lockGrace.ts';

const APP = join(import.meta.dirname, '../..');
const read = (f: string) => readFileSync(join(APP, f), 'utf8');

test('the button is in the header of Home, and in no other screen, the lock screen and setup included', () => {
  assert.match(read('src/HomeScreen.tsx'), /<Header title="Inflow" trailing=\{<JarvisButton jarvis=\{jarvisLink\} \/>\} \/>/);
  const screens = ['App.tsx', ...readdirSync(join(APP, 'src')).filter((f) => /\.tsx?$/.test(f)).map((f) => `src/${f}`)];
  assert.ok(screens.length > 40);
  assert.deepEqual(screens.filter((f) => /jarvisLink|JarvisButton/.test(read(f))), ['src/HomeScreen.tsx']);
  // Home is drawn only after the lock screen has gone.
  const app = read('App.tsx');
  assert.ok(app.indexOf('if (locked) {') > 0 && app.indexOf('if (locked) {') < app.indexOf('<HomeScreen'));
});

test('opening Jarvis locks Inflow at once, as leaving it does: it never runs inside the grace of a permission prompt', () => {
  endPermissionPrompt();
  assert.equal(appStateDecision('background', 1_000), 'lock');
  assert.doesNotMatch(read('src/HomeScreen.tsx'), /duringPermissionPrompt|beginPermissionPrompt/);
});
