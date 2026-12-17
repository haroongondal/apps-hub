// Wave 26 (ux-audit AI1 to AI3): key pages, apps asking to use AI, and the one-line summary of who does each job.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { AppInfo, JobKey, ModelChoice } from 'ai-hub-core';
import { GEMINI_FREE_WARNING, KEY_PAGES, PENDING_SHOWN, modelsSummary, morePendingText, pendingApps, pendingText } from '../guide.ts';

const src = (name: string) => fs.readFileSync(path.join(import.meta.dirname, '..', name), 'utf8');
const period = { calls: 0, inputTokens: 0, outputTokens: 0, images: 0, texts: 0, audioSeconds: 0, byJob: {} };
const app = (packageName: string, label: string, over: Partial<AppInfo> = {}): AppInfo => ({
  packageName, label, enabled: false, pending: true, pendingAt: 0, calls: 0, inputTokens: 0, outputTokens: 0, lastUsed: 0, today: period, last30: period, ...over,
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
  assert.deepEqual(calls, ['apiVersion', 'keys', 'addKey', 'removeKey', 'clearKeys', 'testKey', 'models', 'setModel', 'apps', 'setAppEnabled', 'calls', 'clearCalls']);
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
  assert.match(appSrc, /<Header title="AI hub" \/>\s+<PendingNotices apps=\{apps\} \/>\s+<KeysGroup \/>/);
});

test('AI3: the summary says which service does each job, and the fallback for chat follows the owner\'s choice', () => {
  const choices = (chat: 'groq' | 'gemini'): Record<JobKey, ModelChoice> => ({
    chat: { service: chat, model: 'm' },
    vision: { service: 'gemini', model: 'v' },
    embed: { service: 'gemini', model: 'e' },
    transcribe: { service: 'groq', model: 't' },
  });
  assert.equal(modelsSummary(choices('groq')), 'Chat: Groq (Gemini when Groq is busy or has no key). Images: Gemini. Embeddings: Gemini. Transcription: Groq.');
  assert.equal(modelsSummary(choices('gemini')), 'Chat: Gemini (Groq when Gemini is busy or has no key). Images: Gemini. Embeddings: Gemini. Transcription: Groq.');
  assert.match(src('ModelsGroup.tsx'), /\{choices && <Text tone="muted">\{modelsSummary\(choices\)\}<\/Text>\}/);
});
