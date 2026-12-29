// The Jarvis button's way to AI hub: when it may show, and that nothing of the open app goes along.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import path from 'node:path';
import { test } from 'node:test';

const calls: unknown[][] = [];
let answer: () => Promise<unknown> = async () => true;
(globalThis as { jarvisFake?: unknown }).jarvisFake = {
  jarvisReady: (...a: unknown[]) => (calls.push(['jarvisReady', ...a]), answer()),
  openJarvis: (...a: unknown[]) => (calls.push(['openJarvis', ...a]), answer()),
};
const stand = 'data:text/javascript,export const requireNativeModule = () => globalThis.jarvisFake;';
register(
  `data:text/javascript,${encodeURIComponent(
    `export async function resolve(s, c, next) { return s === 'expo-modules-core' ? { url: ${JSON.stringify(stand)}, shortCircuit: true } : next(s, c); }`,
  )}`,
);
const { jarvisLink } = await import('../index.ts');

const ANDROID = path.join(import.meta.dirname, '../../android/src/main/java/expo/modules/aihubclient');
const code = (f: string) => fs.readFileSync(path.join(ANDROID, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

test('the button shows on a clear yes alone: a no, an error or an odd answer hides it, and neither call ever fails', async () => {
  for (const [give, want] of [[async () => true, true], [async () => false, false], [async () => { throw new Error('gone'); }, false], [async () => 'true', false], [async () => undefined, false]] as const) {
    answer = give;
    assert.equal(await jarvisLink.ready(), want);
    assert.equal(await jarvisLink.open(), want);
  }
});

test('nothing of the open app goes along: no call takes an argument, and the start carries an action and a name only', async () => {
  answer = async () => true;
  calls.length = 0;
  await (jarvisLink.ready as (...a: unknown[]) => Promise<boolean>)('what is on screen');
  await (jarvisLink.open as (...a: unknown[]) => Promise<boolean>)('what is on screen', { item: 7 });
  assert.deepEqual(calls, [['jarvisReady'], ['openJarvis']]);
  const link = code('JarvisLink.kt');
  assert.match(link, /fun intent\(context: Context\): Intent\?/);
  assert.equal(link.match(/\bIntent\(/g)?.length, 2, 'the question to Android and the start');
  assert.match(link, /return Intent\(ACTION\)\.setClassName\(screen\.pkg, screen\.name\)\n/);
  const module = code('AiHubClientModule.kt');
  const open = module.slice(module.indexOf('AsyncFunction("openJarvis")'), module.indexOf('OnDestroy'));
  assert.match(open, /^AsyncFunction\("openJarvis"\) \{\n/, 'no parameter');
  assert.match(open, /activity\.startActivityForResult\(intent, JarvisLink\.REQUEST_CODE\)/, 'AI hub can only see who asks when it is started for a result');
  for (const src of [link, open]) assert.doesNotMatch(src, /xtra|clipData|ClipData|setData|setType|\.data\b|Bundle|addFlags|setFlags/);
});

test('the look is one question to Android: nothing is bound or started for it, and it stays off the main thread', () => {
  const link = code('JarvisLink.kt');
  assert.doesNotMatch(link, /bindService|startActivity|AiHubClient\(|contentResolver/);
  assert.match(link, /const val ACTION = "com\.haroon\.aihub\.action\.OPEN_JARVIS"/);
  assert.match(code('AiHubClientModule.kt'), /AsyncFunction\("jarvisReady"\) \{ JarvisLink\.intent\([^\n]*\) != null \}\n/);
});
