import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { QuickDraft, ServiceState } from 'deputy-agent';
import { auditManifest } from '@apps-hub/app-link-contract';
import { TASK_DELETED, canStartQuick, initialText, quickDraftCopy } from '../quickDraft.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const src = (rel: string) => fs.readFileSync(path.join(here, '..', rel), 'utf8');
const MODULE = path.join(here, '../../modules/deputy-agent/android/src/main');
const kotlin = (rel: string) => fs.readFileSync(path.join(MODULE, 'java/expo/modules/deputyagent', rel), 'utf8');
const manifest = () => fs.readFileSync(path.join(MODULE, 'AndroidManifest.xml'), 'utf8');

const ready: ServiceState = {
  accessibilityEnabled: true,
  connected: true,
  notificationsAllowed: true,
  batteryUnrestricted: true,
  keySet: true,
  contactsAllowed: false,
  photosAllowed: false,
  runActive: false,
};
const fresh: QuickDraft = { kind: 'new' };
const saved: QuickDraft = { kind: 'task', id: 'a1b2c3d4', name: 'Next alarm', task: 'Tell me my next alarm', apps: [] };
const gone: QuickDraft = { kind: 'deleted' };

test('the tile opens an empty draft, a shortcut its saved text, and both say nothing starts before Start', () => {
  assert.equal(initialText(fresh), '');
  assert.equal(initialText(saved), 'Tell me my next alarm');
  assert.equal(quickDraftCopy(fresh).title, 'New task');
  assert.equal(quickDraftCopy(saved).title, 'Next alarm');
  for (const d of [fresh, saved]) assert.match(quickDraftCopy(d).hint, /Nothing starts until you tap Start\.$/);
});

test('a deleted task says so plainly and has nothing to start', () => {
  assert.equal(TASK_DELETED, 'This task was deleted');
  assert.equal(quickDraftCopy(gone).title, 'This task was deleted');
  assert.equal(canStartQuick(ready, gone, 'anything'), false);
});

test('Start needs text, a finished setup and no task running', () => {
  assert.equal(canStartQuick(ready, saved, 'Tell me my next alarm'), true);
  assert.equal(canStartQuick(ready, fresh, '  '), false);
  assert.equal(canStartQuick({ ...ready, runActive: true }, saved, 'x'), false);
  assert.equal(canStartQuick({ ...ready, keySet: false }, fresh, 'x'), false);
});

test('only the sheet’s Start button starts a quick draft, through the same startRun as the Run buttons', () => {
  const sheet = src('QuickDraftSheet.tsx');
  assert.equal(sheet.match(/startRun\(/g)?.length, 1);
  assert.match(sheet, /const start = \(\) => \{\n\s+const r = DeputyAgent\.startRun\(/);
  assert.equal(sheet.match(/\{start\}/g)?.length, 1);
  assert.match(sheet, /<Button label="Start" onPress=\{start\}/);
  assert.equal(sheet.match(/(?<![\w.])start\(/g), null, 'nothing calls start directly');
  assert.doesNotMatch(sheet, /startDraft\(|saveDraft\(/);
  const app = fs.readFileSync(path.join(here, '..', '..', 'App.tsx'), 'utf8');
  const take = app.slice(app.indexOf('const takeQuick'), app.indexOf('}, [close]);'));
  assert.doesNotMatch(take, /startRun|startDraft|pinTask/);
});

test('the tile is exported only to the system, the draft activity not at all, and nothing new is open to other apps', () => {
  const xml = manifest();
  assert.deepEqual(auditManifest(xml, { allowHeadless: ['expo.modules.deputyagent.android.RunSuggestionActivity'] }), []);
  const element = (name: string) => {
    const at = xml.indexOf(`android:name="expo.modules.deputyagent.android.${name}"`);
    assert.ok(at > 0, name);
    const open = xml.lastIndexOf('<', at);
    const tag = xml.slice(open + 1, xml.indexOf(' ', open)).trim();
    const head = xml.indexOf('>', at);
    return xml[head - 1] === '/' ? xml.slice(open, head + 1) : xml.slice(open, xml.indexOf(`</${tag}>`, at));
  };
  const tile = element('DraftTileService');
  assert.match(tile, /android:exported="true"/);
  assert.match(tile, /android:permission="android\.permission\.BIND_QUICK_SETTINGS_TILE"/);
  assert.match(tile, /<action android:name="android\.service\.quicksettings\.action\.QS_TILE" \/>/);
  assert.equal(tile.match(/<action /g)?.length, 1);
  const quick = element('QuickDraftActivity');
  assert.match(quick, /android:exported="false"/);
  assert.doesNotMatch(quick, /intent-filter/);
  const exported = [...xml.matchAll(/android:name="expo\.modules\.deputyagent\.android\.(\w+)"[^>]*?android:exported="true"/g)].map((m) => m[1]).sort();
  assert.deepEqual(exported, ['DeputyAccessibilityService', 'DeputyLinkProvider', 'DraftTileService', 'ProposeTaskActivity', 'RunSuggestionActivity', 'ShareActivity']);
});

test('native: the tile unlocks first and only opens a draft; the shortcut carries only the task id', () => {
  const tile = kotlin('android/DraftTileService.kt');
  const activity = kotlin('android/QuickDraftActivity.kt');
  const shortcuts = kotlin('android/TaskShortcuts.kt');
  for (const [name, code] of [['tile', tile], ['activity', activity], ['shortcuts', shortcuts]] as const) {
    for (const word of ['AgentRuntime', 'startRun', 'begin(', 'Schedules', 'RunService', 'resolveGate', 'GateReceiver']) {
      assert.equal(code.includes(word), false, `${name} must not use ${word}`);
    }
  }
  assert.match(tile, /unlockAndRun \{ open\(\) \}/);
  assert.match(tile, /Intent\(this, QuickDraftActivity::class\.java\)\.setAction\(QuickOpen\.ACTION_NEW_DRAFT\)/);
  assert.match(tile, /PendingIntent\.FLAG_IMMUTABLE/);
  assert.equal(shortcuts.match(/putExtra\(/g)?.length, 1);
  assert.match(shortcuts, /\.setClassName\(c\.packageName, QuickDraftActivity::class\.java\.name\)\n\s+\.putExtra\(QuickOpen\.EXTRA_TASK_ID, t\.id\)/);
  assert.match(activity, /intent\.getStringExtra\(QuickOpen\.EXTRA_TASK_ID\)/);
  assert.match(activity, /OwnerStore\.tasks\(this\)\.firstOrNull \{ it\.id == id \}/);

  const module = kotlin('DeputyAgentModule.kt');
  assert.deepEqual(
    module.split('\n').filter((l) => l.includes('QuickDraftInbox.listener =')).map((l) => l.trim()),
    ['QuickDraftInbox.listener = { sendEvent(QUICK_EVENT, emptyMap<String, Any>()) }', 'QuickDraftInbox.listener = null'],
  );
  const take = module.slice(module.indexOf('Function("takeQuickDraft")'), module.indexOf('Function("takeSharedText")'));
  assert.doesNotMatch(take, /AgentRuntime|startRun|begin\(/);
  const remove = module.slice(module.indexOf('Function("deleteTask")'), module.indexOf('Function("pinTask")'));
  assert.match(remove, /TaskShortcuts\.disable\(context, id\)/);
});

test('the widget opens drafts and screens only: Stop is its one direct action, and it never starts a run or answers a gate', () => {
  const widget = kotlin('android/DeputyWidget.kt') + kotlin('core/DeputyWidgetContent.kt');
  for (const word of ['AgentRuntime.start', 'startRun', 'begin(', 'Schedules.runNow', 'RunService', 'resolveGate', 'GateReceiver.ANSWER', 'GateReceiver.RUN_SCHEDULE']) {
    assert.equal(widget.includes(word), false, `the widget must not use ${word}`);
  }
  assert.equal(widget.match(/PendingIntent\.getBroadcast\(/g)?.length, 1);
  assert.match(widget, /setAction\(GateReceiver\.STOP\), flags\)/);
  assert.match(widget, /val flags = PendingIntent\.FLAG_IMMUTABLE or PendingIntent\.FLAG_UPDATE_CURRENT/);
});

test('the widget is told about every change it shows, and Stop redraws it even when no task runs any more', () => {
  const runtime = kotlin('android/AgentRuntime.kt');
  assert.equal(runtime.match(/DeputyWidget\.refresh\(app\)/g)?.length, 4, 'gate, app start, run start, run end');
  assert.match(kotlin('android/OwnerStore.kt'), /key == "tasks" \|\| key == "drafts" \|\| key == "schedules"/);
  assert.match(kotlin('android/Notifier.kt'), /STOP -> \{\s+AgentRuntime\.stop\(\)\s+DeputyWidget\.refresh\(context\)/);
});
