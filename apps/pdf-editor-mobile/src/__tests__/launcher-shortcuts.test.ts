import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { LAUNCHER_SHORTCUTS, shortcutCapture } from '../nexus/shortcuts.ts';

const read = (path: string) => readFileSync(join(import.meta.dirname, path), 'utf8');
const MAIN = '../../android/app/src/main/';
const xml = read(`${MAIN}res/xml/shortcuts.xml`);
const shortcuts = [...xml.matchAll(/<shortcut\b([\s\S]*?)<\/shortcut>/g)].map((m) => m[1]);
const attr = (block: string, name: string) => block.match(new RegExp(`android:${name}="([^"]*)"`))?.[1];

test('only the two exact capture values act; anything else is ignored', () => {
  assert.equal(shortcutCapture('note'), 'note');
  assert.equal(shortcutCapture('voice'), 'voice');
  assert.equal(shortcutCapture(['voice', 'note']), 'voice');
  for (const v of [undefined, '', 'Voice', 'record', 'voice ', 'meeting', []]) assert.equal(shortcutCapture(v), null, String(v));
});

test('the launcher shows exactly the three shortcuts, in sentence case', () => {
  assert.deepEqual(
    shortcuts.map((s) => attr(s, 'shortcutId')),
    LAUNCHER_SHORTCUTS.map((s) => s.id),
  );
  assert.deepEqual(
    LAUNCHER_SHORTCUTS.map((s) => s.label),
    ['Voice note', 'Meeting', 'New note'],
  );
  const strings = read(`${MAIN}res/values/strings.xml`);
  for (const [i, s] of LAUNCHER_SHORTCUTS.entries()) {
    const short = attr(shortcuts[i], 'shortcutShortLabel')?.replace('@string/', '');
    const long = attr(shortcuts[i], 'shortcutLongLabel')?.replace('@string/', '');
    assert.ok(strings.includes(`<string name="${short}">${s.label}</string>`), s.id);
    assert.ok(strings.includes(`<string name="${long}">${s.longLabel}</string>`), s.id);
    assert.match(s.longLabel, /^[A-Z][a-z ]+$/);
  }
});

test("each shortcut is an explicit view intent to Nexus's own activity, carrying only its link", () => {
  for (const [i, s] of LAUNCHER_SHORTCUTS.entries()) {
    const intents = shortcuts[i].match(/<intent\b[^>]*\/>/g) ?? [];
    assert.equal(intents.length, 1, s.id);
    assert.equal(attr(intents[0], 'action'), 'android.intent.action.VIEW');
    assert.equal(attr(intents[0], 'targetPackage'), 'com.haroon.pdfeditor');
    assert.equal(attr(intents[0], 'targetClass'), 'com.haroon.pdfeditor.MainActivity');
    assert.equal(attr(intents[0], 'data'), s.url);
    assert.ok(s.url.startsWith('pdfeditor://'), s.id);
    assert.doesNotMatch(shortcuts[i], /<extra\b|<categories\b/);
  }
});

test('the shortcuts lead to screens that exist, and the launcher activity declares them', () => {
  assert.ok(existsSync(join(import.meta.dirname, '../../app/meeting.tsx')));
  assert.equal(LAUNCHER_SHORTCUTS.find((s) => s.id === 'meeting')?.url, 'pdfeditor://meeting');
  for (const id of ['voice-note', 'new-note']) {
    const url = LAUNCHER_SHORTCUTS.find((s) => s.id === id)?.url ?? '';
    assert.equal(shortcutCapture(new URLSearchParams(url.split('?')[1]).get('capture') ?? undefined), id === 'voice-note' ? 'voice' : 'note');
  }
  const manifest = read(`${MAIN}AndroidManifest.xml`);
  const main = manifest.match(/<activity android:name="\.MainActivity"[\s\S]*?<\/activity>/)?.[0] ?? '';
  assert.match(main, /<meta-data android:name="android\.app\.shortcuts" android:resource="@xml\/shortcuts"\/>/);
});

test('a shortcut only opens the Stream screen: recording still needs the Start recording tap', () => {
  const stream = read('../../app/(tabs)/index.tsx');
  const effect = stream.match(/useEffect\(\(\) => \{\n\s+if \(!capture\) return;[\s\S]*?\}, \[capture\]\);/)?.[0];
  assert.ok(effect, 'the shortcut effect is where the test expects it');
  assert.doesNotMatch(effect, /record|toggleRecording|addNote|addRecording|send\(/);
  assert.match(stream, /label="Start recording"[\s\S]*?onPress=\{\(\) => \{\s+setOfferVoice\(false\);\s+void toggleRecording\(\)/);
});
