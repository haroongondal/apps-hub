import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { JARVIS_LINK, LAUNCHER_SHORTCUTS, shortcutCapture, WIDGET_LINKS } from '../nexus/shortcuts.ts';

const read = (path: string) => readFileSync(join(import.meta.dirname, path), 'utf8');
const MAIN = '../../android/app/src/main/';
const xml = read(`${MAIN}res/xml/shortcuts.xml`);
const shortcuts = [...xml.matchAll(/<shortcut\b([\s\S]*?)<\/shortcut>/g)].map((m) => m[1]);
const attr = (block: string, name: string) => block.match(new RegExp(`android:${name}="([^"]*)"`))?.[1];

test('only the four exact capture values act; anything else is ignored', () => {
  assert.equal(shortcutCapture('note'), 'note');
  assert.equal(shortcutCapture('voice'), 'voice');
  assert.equal(shortcutCapture('ask'), 'ask');
  assert.equal(shortcutCapture('jarvis'), 'jarvis');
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

test("each shortcut is an explicit view intent to Nexus's own trampoline, carrying only its link", () => {
  for (const [i, s] of LAUNCHER_SHORTCUTS.entries()) {
    const intents = shortcuts[i].match(/<intent\b[^>]*\/>/g) ?? [];
    assert.equal(intents.length, 1, s.id);
    assert.equal(attr(intents[0], 'action'), 'android.intent.action.VIEW');
    assert.equal(attr(intents[0], 'targetPackage'), 'com.haroon.pdfeditor');
    assert.equal(attr(intents[0], 'targetClass'), 'expo.modules.audiochunks.android.ShortcutActivity');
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

test('Stop stays on screen while a voice note records, whatever the mode', () => {
  assert.match(read('../../app/(tabs)/index.tsx'), /\{mode === 'capture' \|\| recording\.isRecording \? \(\s+<>\s+<IconButton icon=\{recording\.isRecording \? 'stop-circle'/);
});

const MODULE = '../../modules/audio-chunks/android/src/main/';

test('the trampoline forwards only the fixed links, the same ones the shortcuts and the widget carry', () => {
  const links = read(`${MODULE}java/expo/modules/audiochunks/core/ShortcutLinks.kt`);
  const allowed = links.match(/val ALLOWED: List<String> = listOf\(([^)]*)\)/)?.[1] ?? '';
  assert.deepEqual(
    [...allowed.matchAll(/"([^"]*)"/g)].map((m) => m[1]),
    [...LAUNCHER_SHORTCUTS.map((s) => s.url), ...WIDGET_LINKS],
  );
  const activity = read(`${MODULE}java/expo/modules/audiochunks/android/ShortcutActivity.kt`).replace(/\/\/.*$/gm, ''); // code only
  assert.match(activity, /ShortcutLinks\.forward\(intent\?\.dataString\)/);
  assert.match(activity, /setClassName\(this, "\$packageName\.MainActivity"\)/);
  assert.match(activity, /FLAG_ACTIVITY_NEW_TASK or Intent\.FLAG_ACTIVITY_SINGLE_TOP/);
  assert.doesNotMatch(activity, /CLEAR_TASK|CLEAR_TOP|putExtra|getExtra|MeetingRecorder|MeetingService/);
  assert.match(activity, /finally \{\s+finish\(\)/);
});

test('the trampoline is not exported, has no task of Nexus, no history and no UI', () => {
  const manifest = read(`${MODULE}AndroidManifest.xml`);
  const tag = manifest.match(/<activity\s+android:name="expo\.modules\.audiochunks\.android\.ShortcutActivity"[^>]*\/>/)?.[0] ?? '';
  assert.ok(tag, 'ShortcutActivity is declared with no intent filter');
  for (const want of ['android:exported="false"', 'android:taskAffinity=""', 'android:noHistory="true"', 'android:excludeFromRecents="true"', 'android:theme="@android:style/Theme.Translucent.NoTitleBar"']) {
    assert.ok(tag.includes(want), want);
  }
});

test('every widget button carries a link the trampoline forwards, and Scan and Ask lead to screens that exist', () => {
  const widget = read('../../modules/nexus-links/android/src/main/java/expo/modules/nexuslinks/core/NexusWidgetContent.kt');
  const targets = [...widget.matchAll(/WidgetButton\([^,]+, "[^"]+", "([^"]+)"\)/g)].map((m) => m[1]);
  assert.deepEqual([...targets].sort(), [...LAUNCHER_SHORTCUTS.map((s) => s.url), ...WIDGET_LINKS].sort());
  assert.ok(existsSync(join(import.meta.dirname, '../../app/scan/capture.tsx')));
  const provider = read('../../modules/nexus-links/android/src/main/java/expo/modules/nexuslinks/android/NexusWidget.kt');
  assert.match(provider, /setClassName\(context, SHORTCUT_ACTIVITY\)/);
  assert.match(provider, /SHORTCUT_ACTIVITY = "expo\.modules\.audiochunks\.android\.ShortcutActivity"/);
});

// ASK_NEXUS (packages/app-link-contract): Jarvis in AI hub hands over a question.
const LINKS = '../../modules/nexus-links/android/src/main/';

test("Jarvis's way in: AI hub alone, checked twice, its one extra checked, and the question waits in memory, never in the link", () => {
  const manifest = read(`${LINKS}AndroidManifest.xml`);
  const tag = manifest.match(/<activity\s+android:name="expo\.modules\.nexuslinks\.android\.AskNexusActivity"[\s\S]*?<\/activity>/)?.[0] ?? '';
  assert.match(tag, /android:exported="true"/);
  assert.match(tag, /android:permission="com\.haroon\.permission\.AUTOPILOT"/);
  assert.doesNotMatch(tag, /launchMode|<data\b|BROWSABLE/);
  const code = (f: string) => read(`${LINKS}java/expo/modules/nexuslinks/${f}`).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const activity = code('android/AskNexusActivity.kt');
  const at = (s: string) => {
    assert.ok(activity.includes(s), s);
    return activity.indexOf(s);
  };
  assert.ok(at('if (!AppLinkActivityCaller.allowed(this)) return') < at('if (callingPackage != SiblingPackages.AI_HUB) return'));
  assert.ok(at('if (callingPackage != SiblingPackages.AI_HUB) return') < at('AskNexus.question('));
  assert.ok(at('AskNexus.question(') < at('QuestionInbox.put(question)'));
  assert.ok(at('QuestionInbox.put(question)') < at('startActivity('));
  assert.match(activity, /Intent\(Intent\.ACTION_VIEW, Uri\.parse\(AskNexus\.OPENS\)\)\s*\.setClassName\(this, "\$packageName\.MainActivity"\)/);
  assert.doesNotMatch(activity, /putExtra\("question"|CLEAR_TASK/);
  assert.equal(code('core/AskNexus.kt').match(/const val OPENS = "([^"]*)"/)?.[1], JARVIS_LINK);
  assert.equal(shortcutCapture(new URLSearchParams(JARVIS_LINK.split('?')[1]).get('capture') ?? undefined), 'jarvis');
  assert.match(code('NexusLinksModule.kt'), /Function\("takeQuestion"\) \{ QuestionInbox\.take\(\) \}/);
});
