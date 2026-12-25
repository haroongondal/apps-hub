// The home-screen widget: what a tap opens, behind the fingerprint, and the switch that hides amounts and names.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

const app = join(import.meta.dirname, '../..');
const read = (rel: string) => readFileSync(join(app, rel), 'utf8');
const kotlin = (rel: string) => read(`modules/inflow-core/android/src/main/java/expo/modules/inflowcore/${rel}`);

test('the places the widget can ask for are the same in Kotlin and TypeScript, and App.tsx handles each', () => {
  const inKotlin = [...kotlin('core/InflowWidgetContent.kt').matchAll(/[A-Z_]+\("([a-z-]+)"\)[,;]/g)].map((m) => m[1]).sort();
  const type = read('modules/inflow-core/src/index.ts').match(/export type OpenPlace = ([^;]+);/)?.[1] ?? '';
  assert.deepEqual(type.split(' | ').map((s) => s.replaceAll("'", '')).sort(), inKotlin);
  assert.equal(inKotlin.length, 5);
  for (const place of inKotlin) assert.match(read('App.tsx'), new RegExp(`place === '${place}'`), place);
});

test('a widget tap is read only while Inflow is unlocked', () => {
  const src = read('App.tsx');
  assert.equal(src.match(/takeOpenPlace\(\)/g)?.length, 1);
  const calls = [...src.matchAll(/^.*openTapped\(\);.*$/gm)].map((m) => m[0].trim());
  assert.deepEqual(calls, ["if (decision !== 'lock' && !lockedRef.current) openTapped();", 'openTapped();']);
  const unlock = src.slice(src.indexOf('onUnlocked={() => {'), src.indexOf('}}', src.indexOf('onUnlocked={() => {')));
  assert.match(unlock, /setLocked\(false\);\s+openTapped\(\);/);
});

test('everything that saves goes through captured, so the widget is redrawn', () => {
  const holder = kotlin('android/StoreHolder.kt');
  assert.equal(holder.match(/onCaptured\?\.invoke/g)?.length, 1);
  for (const f of ['InflowCoreModule.kt', 'android/InflowListener.kt', 'android/SmsReceiver.kt', 'android/AiRunner.kt', 'android/GmailSync.kt', 'android/AddTodoActivity.kt']) {
    assert.doesNotMatch(kotlin(f), /onCaptured\?\.invoke/, f);
    assert.match(kotlin(f), /StoreHolder\.captured\(/, f);
  }
});

test('the switch says who can read the widget, and the widget only opens Inflow', () => {
  assert.match(read('src/SettingsScreen.tsx'), /title="Show amounts and names on the widget" subtitle="Anyone who sees your home screen can read/);
  const widget = kotlin('android/InflowWidget.kt');
  assert.doesNotMatch(widget, /getBroadcast|getService|setMeta|inTransaction/);
});

test('the place a tap asked for is kept in memory, never in an intent Android could replay, and no other app can send one', () => {
  const module = kotlin('InflowCoreModule.kt');
  assert.match(module, /Function\("takeOpenPlace"\) \{ -> OpenPlaceInbox\.take\(\)\?\.key \}/);
  assert.doesNotMatch(kotlin('android/InflowWidget.kt') + kotlin('android/WidgetOpenActivity.kt'), /putExtra|getStringExtra/);
  const manifest = read('modules/inflow-core/android/src/main/AndroidManifest.xml');
  const el = manifest.match(/<activity\s+android:name="\.android\.WidgetOpenActivity"[^>]*\/>/)?.[0] ?? '';
  assert.match(el, /android:exported="false"/);
});

test('going on from the to-dos ends the widget\'s Add to-do, so Back does not open the sheet again', () => {
  assert.match(read('App.tsx'), /<TodosScreen [^\n]*onOpen=\{\(f, t\) => \{ setAddingAt\(0\); open\(f, t\); \}\}/);
});

// Phone check 2026-12-25: with suggestions waiting, the keyboard covered the search box.
test('the widget\'s Search scrolls the box into view before it takes the cursor', () => {
  const home = read('src/HomeScreen.tsx');
  assert.match(home, /scroller\.current\?\.scrollTo\([\s\S]{0,120}searchBox\.current\?\.focus\(\)/);
  assert.match(home, /onLayout=\{\(e\) => \{ searchY\.current = e\.nativeEvent\.layout\.y; \}\}>\s+<Field ref=\{searchBox\}/);
});
