// Wave 26 (ux-audit 2.3, P1 to P5): what the owner reads about a run, and the few rules the screens follow.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { costLabel, costText, draftsWaiting, endingActions, newestDraft, pricesMode, pricesSummary, runSubtitle, stepDetails, stepLine } from '../runText.ts';

const src = (f: string) => fs.readFileSync(path.join(import.meta.dirname, '..', f), 'utf8');
const app = () => fs.readFileSync(path.join(import.meta.dirname, '../../App.tsx'), 'utf8');

test('P2: cost reads "under 1 cent" or dollars to two decimals, never four', () => {
  assert.equal(costText(0.0042), 'under 1 cent');
  assert.equal(costText(0.0099), 'under 1 cent');
  assert.equal(costText(0.01), '$0.01');
  assert.equal(costText(0.0412), '$0.04');
  assert.equal(costText(1.239), '$1.24');
  assert.equal(costText(0), 'nothing');
  assert.equal(costText(Number.NaN), 'nothing');
  assert.equal(costLabel(0.003), 'Under 1 cent');
  assert.equal(costLabel(0.25), '$0.25');
});

test('P2: a step shows its action and result; timings appear only as the Details line', () => {
  const step = { app: 'Clock', result: 'Opened the alarms', modelMs: 1234, actMs: 300 };
  assert.equal(stepLine(step), 'Clock: Opened the alarms');
  assert.doesNotMatch(stepLine(step), /\d\.\d s|model|action/);
  assert.equal(stepDetails(step), 'Thinking 1.2 s, doing 0.3 s');
  assert.equal(stepDetails({ modelMs: 0, actMs: 0 }), '', 'older runs kept no timings');
});

test('P2: History says when, how many steps and the cost in words', () => {
  assert.equal(runSubtitle({ startedAt: 0, steps: 1, costUsd: 0.002 }, '3 Dec, 10:42'), '3 Dec, 10:42, 1 step, under 1 cent');
  assert.equal(runSubtitle({ startedAt: 0, steps: 7, costUsd: 0.06 }, 'today'), 'today, 7 steps, $0.06');
});

test('P2: no screen formats a cost to four decimals or prints model and action timings inline', () => {
  for (const f of ['RunPanel.tsx', 'History.tsx']) {
    assert.doesNotMatch(src(f), /toFixed\(4\)/, f);
    assert.doesNotMatch(src(f), /\(model \$\{/, f);
  }
});

test('P1: what follows each ending', () => {
  assert.deepEqual(endingActions('done', true), []);
  assert.deepEqual(endingActions('failed', true), ['retry', 'edit']);
  assert.deepEqual(endingActions('interrupted', true), ['retry', 'edit']);
  assert.deepEqual(endingActions('capped', true), ['retry', 'edit', 'limits']);
  // A run from a draft, saved task or schedule may carry an app limit or shared text the field does not: no Try again.
  assert.deepEqual(endingActions('failed', false), ['edit']);
  assert.deepEqual(endingActions('capped', false), ['edit', 'limits']);
  // The owner chose to end these.
  assert.deepEqual(endingActions('stopped', true), ['edit']);
  assert.deepEqual(endingActions('declined', true), ['edit']);
});

test('P1: Try again starts the same text through the Run button\'s one startRun, so the gate is unchanged', () => {
  const panel = src('RunPanel.tsx');
  assert.equal(panel.match(/startRun\(/g)?.length, 1, 'one start path in the panel');
  assert.match(panel, /if \(a === 'retry'\) start\(own\.last\?\.task \?\? ''\);/);
  assert.match(panel, /if \(runId\) own\.last = \{ runId, task: text\.trim\(\) \};/);
  // Change the task only fills the field; Raise the limit only switches tabs.
  assert.match(panel, /else if \(a === 'edit'\) setTask\(lastText\(\)\);/);
  assert.doesNotMatch(panel, /resolveGate\([^)]*true/, 'no ending action answers a gate');
  assert.doesNotMatch(app(), /startRun\(|startDraft\(/);
});

test('P4: the drafts notice names the newest draft by its title only, from the native oldest-first list', () => {
  assert.equal(draftsWaiting([]), null);
  const one = draftsWaiting([{ title: 'Pay K-Electric', subtitle: 'Suggested by Inflow', createdAt: 5 }]);
  assert.deepEqual(one, { title: '1 draft waiting', body: 'Pay K-Electric. Suggested by Inflow. Open it to read it and tap Start.' });
  // OwnerStore.saveDraft appends, so listDrafts is oldest first: the newest is the last one here.
  const native = [
    { title: 'No task written yet', subtitle: 'Shared text: hello', createdAt: 100 },
    { title: 'Send the card', subtitle: 'Suggested by Design Editor', createdAt: 200 },
    { title: 'Reply to Sara', subtitle: 'Suggested by Inflow', createdAt: 300 },
  ];
  const three = draftsWaiting(native);
  assert.equal(three?.title, '3 drafts waiting');
  assert.equal(three?.body, 'The newest: Reply to Sara. Suggested by Inflow. Open it, or find the others under Drafts.');
  assert.equal(newestDraft(native)?.title, 'Reply to Sara');
  assert.equal(newestDraft([...native].reverse())?.title, 'Reply to Sara', 'order does not matter');
  assert.equal(newestDraft([]), null);
});

test('P4: Open on the notice opens the same newest draft the notice names; Start there is still the owner\'s tap', () => {
  const a = app();
  assert.match(a, /const newest = newestDraft\(drafts\);/);
  assert.match(a, /onPress=\{\(\) => newest && openDraft\(newest\)\}/);
  assert.doesNotMatch(a, /drafts\[0\]/);
  const notice = a.slice(a.indexOf('{waiting && ('), a.indexOf('<RunPanel'));
  assert.doesNotMatch(notice, /start|Run|settleProposal/);
});

test('P5: prices are read-only for a known model with its published prices, editable otherwise', () => {
  assert.equal(pricesMode(true, false), 'published');
  assert.equal(pricesMode(true, true), 'own');
  assert.equal(pricesMode(false, false), 'own', 'a custom address or model keeps the fields');
  assert.equal(pricesSummary('published', 'Gemini 2.5 Flash'), "Gemini 2.5 Flash's published prices");
  assert.equal(pricesSummary('own', 'Gemini 2.5 Flash'), 'Your own prices');
  const s = src('SettingsScreen.tsx');
  assert.match(s, /\{advanced && mode === 'own' && \(/);
  assert.match(s, /\{advanced && mode === 'published' && \(/);
  assert.doesNotMatch(s, /title="Prices in dollars per million tokens"/);
});

test('P3: the screen reader tool is folded under For troubleshooting, at the very bottom', () => {
  const s = src('SettingsScreen.tsx');
  assert.match(s, /\{troubleshoot && <DumpPanel enabled=\{state\.accessibilityEnabled\} \/>\}/);
  assert.equal(s.match(/<DumpPanel /g)?.length, 1);
  const screen = s.slice(s.indexOf('export function SettingsScreen'), s.indexOf('function ModelPanel'));
  assert.ok(screen.indexOf('For troubleshooting') > screen.indexOf('Turn off Deputy'), 'below Turn off Deputy');
  assert.doesNotMatch(s, /footer="Debug\./);
});

test('P1: Raise the limit opens Settings scrolled to Limits', () => {
  const a = app();
  assert.match(a, /setSettingsAt\('limits'\);\n\s+setTab\('settings'\);/);
  assert.match(a, /<SettingsScreen state=\{state\} refresh=\{refresh\} at=\{settingsAt\} onAt=\{settingsReached\} \/>/);
  assert.match(src('SettingsScreen.tsx'), /<View onLayout=\{\(e\) => onLimitsAt\(e\.nativeEvent\.layout\.y\)\}>\n\s+<Group title="Limits"/);
});
