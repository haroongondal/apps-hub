import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { statusLine, switchOn } from '../homeStatus.ts';

const read = (rel: string) => readFileSync(join(import.meta.dirname, rel), 'utf8');

test('L1: a switch says on only while Halo runs, or in the moment it is starting', () => {
  assert.equal(switchOn(true, true, false), true);
  assert.equal(switchOn(true, false, false), false, 'on in the settings, but the phone closed Halo');
  assert.equal(switchOn(true, false, true), true, 'just tapped');
  assert.equal(switchOn(false, true, true), false);
});

test('L1: both main switches follow it, and turning on a stopped Halo starts it', () => {
  const home = read('../HomeScreen.tsx');
  const aod = read('../AodScreen.tsx');
  assert.match(home, /title="Edge lights"[^\n]*value=\{switchOn\(settings\.enabled, status\.running, starting\)\}/);
  assert.match(aod, /title="Always-on screen"[^\n]*value=\{switchOn\(a\.enabled, status\.running, starting\)\}/);
  for (const src of [home, aod]) assert.match(src, /onChange=\{\(enabled\) => turn\(enabled, /);
});

test('L1: the header says it is starting, not that music is awaited', () => {
  const st = { running: false, audio: 'idle' as const, playingApp: null };
  assert.deepEqual(statusLine(st, true, true, true), { text: 'Halo is starting.', restart: false });
  assert.deepEqual(statusLine({ ...st, running: true }, true, true, true), { text: 'Waiting for music.', restart: false });
});

test('L1: a settings change still waiting is written when Halo leaves the front, before its screen can be freed', () => {
  assert.match(read('../useSettings.ts'), /if \(state !== 'active'\) sync\.flush\(\);/);
});
