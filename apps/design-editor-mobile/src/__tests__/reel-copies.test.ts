// Copies of photos made for a reel live in the app's cache, which the phone may clear at any time (review of 2026-12-27).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { CopyAsk } from '@apps-hub/media-core';
import { freshCopies } from '../reel/copies.ts';

const ask = (key: string): CopyAsk => ({ key, uri: key, turn: 90, area: null, fit: null });

test('every copy the reel needs is there again before the reel is made, and one that cannot be made is left out', async () => {
  const files = new Set<string>();
  const phone = async (a: CopyAsk) => {
    if (a.uri === 'gone') throw new Error('no such photo');
    files.add(`file:///${a.key}.jpg`);
    return { uri: `file:///${a.key}.jpg`, width: 3, height: 4 };
  };
  const first = await freshCopies([ask('a'), ask('gone'), ask('b')], phone);
  assert.deepEqual([first.a?.uri, first.gone, first.b?.uri], ['file:///a.jpg', null, 'file:///b.jpg']);
  files.clear(); // the phone cleared its cache
  const again = await freshCopies([ask('a'), ask('b')], phone);
  assert.ok(files.has(again.a!.uri) && files.has(again.b!.uri));
});

test('the reel screen forgets copies with the shape and the search, and makes them again for Make and for a failed preview', () => {
  const src = readFileSync(new URL('../../app/reel.tsx', import.meta.url), 'utf8');
  assert.match(src, /onChange=\{s => \{ setSize\(s\); setCopies\(\{\}\); \}\} accessibilityLabel="Shape"/);
  assert.match(src, /function resetPicks\(\) \{[^\n]*setCopies\(\{\}\)/);
  const make = src.slice(src.indexOf('async function make()'), src.indexOf('async function stop()'));
  assert.match(make, /await freshCopies\(copiesNeeded\(/);
  assert.match(make, /plan: ready\.plan/);
  assert.match(src, /onError=\{previewFailed\}/);
});
