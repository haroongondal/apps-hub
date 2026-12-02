import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const main = join(import.meta.dirname, '..', '..', 'modules', 'clipboard-core', 'android', 'src', 'main');
const manifest = readFileSync(join(main, 'AndroidManifest.xml'), 'utf8');
const activity = readFileSync(join(main, 'java', 'expo', 'modules', 'clipboardcore', 'android', 'SaveTextActivity.kt'), 'utf8');

test('the selection menu entries are exported for PROCESS_TEXT only, as text/plain', () => {
  const filters = [...manifest.matchAll(/<intent-filter>[\s\S]*?<\/intent-filter>/g)].map((m) => m[0]).filter((f) => f.includes('PROCESS_TEXT'));
  assert.equal(filters.length, 2, 'Save and Pin');
  for (const f of filters) {
    assert.match(f, /<data android:mimeType="text\/plain"/);
    assert.doesNotMatch(f, /SEND|VIEW/);
  }
  assert.match(manifest, /<activity[^>]*SaveTextActivity[^>]*android:exported="true"/);
  assert.match(manifest, /<activity-alias[^>]*PinTextActivity[^>]*android:exported="true"/);
});

test('opening the sheet never saves: saveShared is called only from a button tap', () => {
  const uses = [...activity.matchAll(/saveShared\(/g)];
  assert.equal(uses.length, 1);
  const before = activity.slice(0, activity.indexOf('fun save('));
  assert.doesNotMatch(before, /saveShared\(/);
  // The one call sits inside save(pin), which only the three buttons' handlers reach.
  const reachers = [...activity.matchAll(/save\((true|false)\)/g)];
  assert.equal(reachers.length, 4);
  for (const m of reachers) {
    const line = activity.slice(activity.lastIndexOf('\n', m.index), activity.indexOf('\n', m.index));
    assert.match(line, /setPositiveButton|setNeutralButton/, line);
  }
});

test('the sheet reads the text only for ACTION_PROCESS_TEXT and caps it through SharedText', () => {
  assert.match(activity, /Intent\.ACTION_PROCESS_TEXT/);
  assert.match(activity, /SharedText\.prepare\(/);
});
