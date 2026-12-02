import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Nexus on iOS: the Android-only native modules (no Swift, "platforms": ["android"]) are not linked there. An entry that
// calls requireNativeModule throws when it is imported, so a screen that imports it, or the root layout through
// places/sync, stops the app at start instead of failing closed. Any such module a shared (not .android) file imports
// must load with requireOptionalNativeModule and turn a missing module into a refusal or null.

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { dependencies: Record<string, string> };

function androidOnly(): Map<string, string> {
  const found = new Map<string, string>();
  for (const name of Object.keys(pkg.dependencies)) {
    const dir = join(root, 'node_modules', name);
    const config = join(dir, 'expo-module.config.json');
    if (!existsSync(config)) continue;
    const platforms = (JSON.parse(readFileSync(config, 'utf8')) as { platforms?: string[] }).platforms ?? [];
    if (platforms.includes('ios') || platforms.includes('apple')) continue;
    const main = (JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as { main?: string }).main ?? 'src/index.ts';
    found.set(name, realpathSync(join(dir, main)));
  }
  return found;
}

function sources(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      if (name !== '__tests__' && name !== 'node_modules') sources(path, out);
    } else if (/\.tsx?$/.test(name) && !/\.android\.tsx?$/.test(name)) {
      out.push(path);
    }
  }
  return out;
}

/** True when the file imports a value (not only types) from exactly `module`. */
function importsValue(src: string, module: string): boolean {
  const escaped = module.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&');
  for (const m of src.matchAll(new RegExp(`\\bimport\\s+(type\\s+)?([^;'"]*?)\\s+from\\s+'${escaped}'`, 'g'))) {
    if (m[1]) continue;
    const clause = m[2];
    const named = /\{([\s\S]*)\}/.exec(clause);
    const defaultPart = clause.replace(/\{[\s\S]*\}/, '').replace(/,/g, '').trim();
    if (defaultPart) return true;
    if (named && named[1].split(',').some((s) => s.trim() && !s.trim().startsWith('type '))) return true;
  }
  return false;
}

test('the Android-only modules list covers the scan, OCR and place reminder modules', () => {
  const names = [...androidOnly().keys()].sort();
  for (const name of ['pdf-scan', 'place-reminders', 'text-ocr', 'audio-chunks', 'nexus-links']) assert.ok(names.includes(name), name);
});

test('an Android-only module a shared file imports never throws on import (iOS starts and fails closed)', () => {
  const files = [...sources(join(root, 'app')), ...sources(join(root, 'src'))];
  const checked: string[] = [];
  for (const [name, entry] of androidOnly()) {
    const users = files.filter((f) => importsValue(readFileSync(f, 'utf8'), name));
    if (users.length === 0) continue;
    checked.push(name);
    const src = readFileSync(entry, 'utf8');
    assert.doesNotMatch(src, /\brequireNativeModule\s*[<(]/, `${name} throws on iOS when imported by ${users.map((u) => u.slice(root.length + 1)).join(', ')}`);
    assert.match(src, /\brequireOptionalNativeModule\s*[<(]/, `${name} loads optionally`);
  }
  assert.ok(checked.includes('place-reminders') && checked.includes('pdf-scan') && checked.includes('text-ocr'));
});

test('the root layout reaches place reminders only behind the Android check', () => {
  const sync = readFileSync(join(root, 'src/places/sync.ts'), 'utf8');
  assert.match(sync, /if \(Platform\.OS !== 'android'\) return;[\s\S]*PlaceReminders\.setReminders/);
});
