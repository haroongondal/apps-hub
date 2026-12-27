// Wave 26 review 4: the "no call returns a key" rule, pinned on the native side too. The TS interface alone would miss a
// Kotlin AsyncFunction("exportKey") or a new AIDL method, so this reads the Kotlin module and both AIDL files and fails
// on any name outside the allowlist.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const ANDROID = path.join(import.meta.dirname, '../../modules/ai-hub-core/android/src/main');

function files(dir: string, ext: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? files(p, ext) : p.endsWith(ext) ? [p] : [];
  });
}

const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');

/** Every Expo Function/AsyncFunction name declared in any Kotlin file of the module (comments removed). */
export function nativeCalls(sources: readonly string[]): string[] {
  return sources.flatMap((src) => [...strip(src).matchAll(/\b(?:Async)?Function\s*\(\s*"([^"]+)"/g)].map((m) => m[1]));
}

/** Method names of an AIDL interface body. */
export function aidlMethods(src: string): string[] {
  const body = strip(src).match(/interface\s+\w+\s*\{([\s\S]*)\}/)?.[1] ?? '';
  return [...body.matchAll(/^\s*(?:oneway\s+)?[\w.<>[\]]+\s+(\w+)\s*\(/gm)].map((m) => m[1]);
}

const JS_CALLS = ['apiVersion', 'keys', 'addKey', 'removeKey', 'clearKeys', 'testKey', 'models', 'setModel', 'apps', 'setAppEnabled', 'removeApp', 'calls', 'clearCalls'];
// A name that could hand a key out is refused even if someone adds it to the list above by mistake.
const KEY_OUT = /export|reveal|show|copy|get(Key|Secret)|raw|plain|secret|decrypt|unseal/i;

test('the Kotlin module declares exactly the thirteen calls the app uses, none of which hands out a key', () => {
  const calls = nativeCalls(files(ANDROID, '.kt').map((f) => fs.readFileSync(f, 'utf8')));
  assert.deepEqual([...calls].sort(), [...JS_CALLS].sort());
  for (const c of calls) assert.doesNotMatch(c, KEY_OUT, c);
});

test('the bound service and its callback have exactly their four and two methods', () => {
  const aidl = files(ANDROID, '.aidl');
  const byName = Object.fromEntries(aidl.map((f) => [path.basename(f, '.aidl'), aidlMethods(fs.readFileSync(f, 'utf8'))]));
  assert.deepEqual(byName, { IAiHub: ['apiVersion', 'submit', 'cancel', 'status'], IAiHubCallback: ['onResult', 'onError'] });
});

test('keys() sends only index, service, label and health', () => {
  const module = strip(fs.readFileSync(path.join(ANDROID, 'java/expo/modules/aihubcore/AiHubCoreModule.kt'), 'utf8'));
  const body = module.slice(module.indexOf('private fun keys()'), module.indexOf('private fun healthMap'));
  assert.deepEqual([...body.matchAll(/"(\w+)" to /g)].map((m) => m[1]), ['index', 'service', 'label', 'health']);
});

test('removeApp refuses an app that is still on the phone before it changes anything, and forgets the switch first', () => {
  const module = strip(fs.readFileSync(path.join(ANDROID, 'java/expo/modules/aihubcore/AiHubCoreModule.kt'), 'utf8'));
  const body = module.slice(module.indexOf('private fun removeApp('), module.indexOf('private fun calls()'));
  const at = (s: string) => {
    assert.ok(body.includes(s), s);
    return body.indexOf(s);
  };
  assert.ok(at('if (installed(packageName)) throw') < at('app_switches'));
  assert.ok(at('app_switches') < at('"usage"'), 'an app installed later under this name has to ask again, whatever fails after');
  for (const name of ['"pending"', '"call_log"']) at(name);
});

test('the scanners catch a planted key-returning call', () => {
  assert.deepEqual(nativeCalls(['AsyncFunction("exportKey") { vault.list() }', '// Function("commented")', 'Function ( "x" )']), ['exportKey', 'x']);
  assert.match('exportKey', KEY_OUT);
  assert.deepEqual(aidlMethods('interface IAiHub {\n  int apiVersion();\n  String rawKey(int i);\n}'), ['apiVersion', 'rawKey']);
});
