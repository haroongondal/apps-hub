// Wave 26 (ux-audit AI1 to AI3): key pages, apps asking to use AI, and the one-line summary of who does each job.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { AppInfo, CallInfo, JobKey, ModelChoice } from 'ai-hub-core';
import { GEMINI_FREE_WARNING, KEY_PAGES, PENDING_SHOWN, failureNotice, keySubtitle, modelsSummary, newestFailure, morePendingText, pendingApps, pendingText } from '../guide.ts';

const src = (name: string) => fs.readFileSync(path.join(import.meta.dirname, '..', name), 'utf8');
const period = { calls: 0, inputTokens: 0, outputTokens: 0, images: 0, texts: 0, audioSeconds: 0, byJob: {} };
const app = (packageName: string, label: string, over: Partial<AppInfo> = {}): AppInfo => ({
  packageName, label, installed: true, enabled: false, pending: true, pendingAt: 0, calls: 0, inputTokens: 0, outputTokens: 0, lastUsed: 0, today: period, last30: period, ...over,
});

test('AI1: two rows open each provider\'s own key page over https, and the free Gemini warning stays', () => {
  assert.deepEqual(KEY_PAGES.map((p) => p.label), ['Get a free Gemini key', 'Get a free Groq key']);
  assert.deepEqual(KEY_PAGES.map((p) => new URL(p.url).host), ['aistudio.google.com', 'console.groq.com']);
  assert.ok(KEY_PAGES.every((p) => p.url.startsWith('https://')));
  assert.match(GEMINI_FREE_WARNING, /Google may use what your apps send to improve its products/);
  const keys = src('KeysGroup.tsx');
  assert.equal(keys.match(/Linking\.openURL\(/g)?.length, 1, 'only the key page link opens anything');
  assert.match(keys, /Linking\.openURL\(page\.url\)/);
  assert.match(keys, /GEMINI_FREE_WARNING/);
});

test('AI1: the key stays sealed: no call returns a key, and the hub\'s API is unchanged', () => {
  const api = fs.readFileSync(path.join(import.meta.dirname, '../../modules/ai-hub-core/src/index.ts'), 'utf8');
  const calls = [...(api.match(/interface AiHubCoreApi \{([\s\S]*?)\n\}/)?.[1] ?? '').matchAll(/^\s+(\w+)\(/gm)].map((m) => m[1]);
  assert.deepEqual(calls, ['apiVersion', 'keys', 'addKey', 'removeKey', 'clearKeys', 'testKey', 'models', 'setModel', 'apps', 'setAppEnabled', 'removeApp', 'calls', 'clearCalls']);
  const keyInfo = api.match(/interface KeyInfo \{([\s\S]*?)\}/)?.[1] ?? '';
  assert.deepEqual([...keyInfo.matchAll(/^\s+(\w+):/gm)].map((m) => m[1]), ['index', 'service', 'label', 'health']);
  assert.doesNotMatch(src('guide.ts'), /from 'ai-hub-core';[\s\S]*\b(keys|addKey|testKey)\(/);
});

test('AI2: apps asking show at the top, newest first; Strongroom and decided apps never do', () => {
  const list = [
    // A never-allowed app has made no call through the hub, so lastUsed is 0; only pendingAt orders them (review nit).
    app('com.haroon.inflow', 'Inflow', { pendingAt: 10 }),
    app('com.haroon.pdfeditor', 'Nexus', { pendingAt: 30 }),
    app('com.haroon.strongroom', 'Strongroom', { pendingAt: 50 }),
    app('com.haroon.strongroom.debug', 'Strongroom test', { pendingAt: 60 }),
    app('com.haroon.designeditor', 'Design Editor', { pending: false }),
    app('com.haroon.deputy', 'Deputy', { enabled: true }),
    app('com.haroon.testapp', 'com.haroon.testapp', { pendingAt: 70, installed: false }),
  ];
  assert.deepEqual(pendingApps(list).map((a) => a.label), ['Nexus', 'Inflow']);
  assert.equal(pendingText({ label: 'Nexus' }), 'Nexus wants to use AI. Allow it to send its AI requests through your keys.');
  assert.equal(PENDING_SHOWN, 3);
  assert.equal(morePendingText(1), '1 more app is asking. See Apps below.');
  assert.equal(morePendingText(4), '4 more apps are asking. See Apps below.');
});

test('AI2: Allow at the top turns the app on through the same call as the Apps group, and the notices come first', () => {
  const g = src('AppsGroup.tsx');
  assert.match(g, /onPress=\{\(\) => state\.toggle\(app, true\)\}/);
  assert.equal(g.match(/setAppEnabled\(/g)?.length, 1, 'one write path for both');
  const appSrc = fs.readFileSync(path.join(import.meta.dirname, '../../App.tsx'), 'utf8');
  assert.match(appSrc, /<Header title="AI hub" \/>\s+<PendingNotices apps=\{apps\} \/>\s+<NewestFailure calls=\{calls\} \/>\s+<KeysGroup \/>/);
});

test('AI3: the summary says which service does each job, and the fallback for chat follows the owner\'s choice', () => {
  const choices = (chat: 'groq' | 'gemini'): Record<JobKey, ModelChoice> => ({
    chat: { service: chat, model: 'm' },
    vision: { service: 'gemini', model: 'v' },
    embed: { service: 'gemini', model: 'e' },
    transcribe: { service: 'groq', model: 't' },
  });
  assert.equal(modelsSummary(choices('groq')), 'Chat: Groq (Gemini when Groq is busy or has no key). Images: Gemini. Search: Gemini. Transcription: Groq.');
  assert.equal(modelsSummary(choices('gemini')), 'Chat: Gemini (Groq when Gemini is busy or has no key). Images: Gemini. Search: Gemini. Transcription: Groq.');
  assert.match(src('ModelsGroup.tsx'), /\{choices && <Text tone="muted">\{modelsSummary\(choices\)\}<\/Text>\}/);
});

const now = 10 * 86_400_000;
const call = (over: Partial<CallInfo> = {}): CallInfo => ({ packageName: 'com.haroon.pdfeditor', label: 'Nexus', job: 'chat', service: 'groq', time: now - 5 * 60_000, ...over });

test('A1: the newest failure of the last day goes to the top; an older one stays in the list only', () => {
  const failed = call({ error: 'dropped' });
  assert.equal(newestFailure([], now), null);
  assert.equal(newestFailure([call(), call({ job: 'embed' })], now), null);
  assert.equal(newestFailure([call({ job: 'embed' }), failed, call({ error: 'auth', time: now - 60 * 60_000 })], now), failed);
  assert.equal(newestFailure([call({ error: 'auth', time: now - 86_400_000 })], now), null);
});

test('A1: every failure says what happened and what to do, with no codes or field names', () => {
  assert.deepEqual(failureNotice(call({ error: 'dropped' }), now), {
    title: 'Nexus: chat failed 5 min ago',
    body: "The connection to Groq was lost before the answer came. Check the phone's connection and try again.",
  });
  assert.equal(failureNotice(call({ error: 'bad_request', code: 413 }), now).body, 'The request was too long for Groq. Send less at a time.');
  assert.equal(failureNotice(call({ error: 'too_large', code: 400 }), now).body, 'The request was too long for Groq. Send less at a time.');
  assert.equal(failureNotice(call({ error: 'timeout' }), now).body, "No answer came from Groq in time. Check the phone's connection, then try again.");
  const seen = new Set<string>();
  for (const error of ['auth', 'rate', 'bad_request', 'too_large', 'server', 'offline', 'dropped', 'timeout', 'internal']) {
    const { title, body } = failureNotice(call({ error, code: 503, detail: 'fields data, data 1 of 8 texts', time: now - 10_000 }), now);
    assert.equal(title, 'Nexus: chat failed just now');
    assert.doesNotMatch(body, /HTTP|\d|fields|error|undefined/i, error);
    assert.match(body, /\. [A-Z].+\.$/, `${error} says what to do`);
    seen.add(body);
  }
  assert.equal(seen.size, 9, 'each kind has its own words');
  assert.equal(failureNotice(call({ error: 'something_new' }), now).body, failureNotice(call({ error: 'internal' }), now).body);
});

test('A2: model ids and token counts are only under Advanced, which starts closed', () => {
  const appSrc = fs.readFileSync(path.join(import.meta.dirname, '../../App.tsx'), 'utf8');
  assert.doesNotMatch(appSrc, /ModelsGroup/);
  assert.match(appSrc, /<RecentGroup calls=\{calls\} \/>\s+<AdvancedGroup apps=\{apps\} \/>/);
  const advanced = src('AdvancedGroup.tsx');
  assert.match(advanced, /useState\(false\)/);
  assert.match(advanced, /\{open && <ModelsGroup \/>\}/);
  assert.match(advanced, /tokensText\(/);
  assert.doesNotMatch(src('AppsGroup.tsx'), /tokensText|usageText|periodText/);
});

test('A2: an app that is gone from the phone gets Remove instead of the switch, after a question', () => {
  const g = src('AppsGroup.tsx');
  assert.match(g, /app\.installed \? \(\s*<Segmented/);
  assert.match(g, /confirmAction\(\{\s+title: `Remove \$\{app\.label\}\?`/);
  assert.equal(g.match(/removeApp\(/g)?.length, 1);
  // Its failure may be the one at the top, so the request log is read again too.
  assert.match(g, /removeApp\(app\.packageName\)\.then\(onRemoved\)/);
  assert.match(fs.readFileSync(path.join(import.meta.dirname, '../../App.tsx'), 'utf8'), /useApps\(calls\.refresh\)/);
  // Android hides an app the hub has not heard from since a restart; without this it would read as gone from the phone.
  const manifest = fs.readFileSync(path.join(import.meta.dirname, '../../modules/ai-hub-core/android/src/main/AndroidManifest.xml'), 'utf8');
  assert.match(manifest, /<queries>\s*<intent>\s*<action android:name="android\.intent\.action\.MAIN" \/>\s*<category android:name="android\.intent\.category\.LAUNCHER" \/>/);
});

test('A3: the free Gemini key warning sits with every Gemini key in use, and with no Groq key', () => {
  const health = { state: 'ok', at: now - 5 * 60_000 } as const;
  assert.equal(keySubtitle({ service: 'gemini', health }, now), `Working. Checked 5 min ago\n${GEMINI_FREE_WARNING}`);
  assert.equal(keySubtitle({ service: 'groq', health }, now), 'Working. Checked 5 min ago');
  assert.match(src('KeysGroup.tsx'), /subtitle=\{keySubtitle\(key, Date\.now\(\)\)\}/);
});

test('A1: a later success of the same app and job takes the notice down; another app or job does not', () => {
  const ok = (over: Partial<CallInfo> = {}) => call({ job: 'transcribe', time: now - 60_000, ...over });
  const failed = call({ job: 'transcribe', error: 'offline' });
  assert.equal(newestFailure([ok(), failed], now), null);
  assert.equal(newestFailure([ok({ service: 'gemini' }), failed], now), null);
  assert.equal(newestFailure([ok({ packageName: 'com.haroon.inflow' }), failed], now), failed);
  assert.equal(newestFailure([ok({ job: 'chat' }), failed], now), failed);
  // A success from before the failure says nothing about it.
  assert.equal(newestFailure([failed, ok({ time: now - 600_000 })], now), failed);
  // The newest failure still standing wins.
  const other = call({ packageName: 'com.haroon.inflow', error: 'server', time: now - 3_600_000 });
  assert.equal(newestFailure([ok(), failed, other], now), other);
  assert.equal(newestFailure([failed, other], now), failed);
});

test('A1: a key failure stays until that service works again, for whichever app', () => {
  const refused = call({ job: 'transcribe', error: 'auth', code: 401 });
  assert.equal(newestFailure([call({ job: 'transcribe', service: 'gemini' }), refused], now), refused);
  assert.equal(newestFailure([call({ packageName: 'com.haroon.inflow', job: 'chat' }), refused], now), null);
});
