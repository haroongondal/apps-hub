// The Inflow findings of the UX audit (docs/handoffs/ux-audit.md I2, I3, I4, I6).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import type { DoseRow } from '../../modules/inflow-core/src/index.ts';
import { ACTION_ERRORS, dueDay, runWill, sourceOf, suggestionSubtitle, TRY_AGAIN } from '../autopilot.ts';
import { EMPTY } from '../empty.ts';
import { healthRowLine } from '../medicines.ts';

const src = (f: string) => readFileSync(join(import.meta.dirname, '..', f), 'utf8');
// Wednesday 2 December 2026, 10:00 local (the tests run with TZ=Asia/Karachi).
const NOW = new Date(2026, 11, 2, 10, 0).getTime();
const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).getTime();

test('I2: a suggestion says who and where it came from, and what Run will do', () => {
  const item = { appLabel: 'WhatsApp', displayName: 'Sara', sender: '+923001234567', conversation: null, postedAt: at(2, 9, 42), text: 'secret words' };
  const sara = sourceOf(item);
  assert.deepEqual(sara, { appLabel: 'WhatsApp', who: 'Sara', postedAt: at(2, 9, 42) });
  assert.ok(!JSON.stringify(sara).includes('secret'), 'the message text never reaches the row');
  assert.equal(suggestionSubtitle({ kind: 'reply', due_at: null }, sara, NOW), 'Reply to Sara, WhatsApp, 09:42');
  const ke = sourceOf({ appLabel: 'Messages', displayName: null, sender: 'K-Electric', conversation: null, postedAt: at(1, 8) });
  assert.equal(suggestionSubtitle({ kind: 'bill', due_at: at(4, 0) }, ke, NOW), 'Bill from K-Electric, due Fri');
  assert.equal(suggestionSubtitle({ kind: 'bill', due_at: at(3, 0) }, ke, NOW), 'Bill from K-Electric, due tomorrow');
  assert.equal(suggestionSubtitle({ kind: 'event', due_at: at(20, 18) }, sara, NOW), 'Event from Sara, 20 Dec');
  assert.equal(suggestionSubtitle({ kind: 'money', due_at: null }, ke, NOW), 'Check a payment from K-Electric, yesterday');
  assert.equal(suggestionSubtitle({ kind: 'reply', due_at: null }, { ...sara, postedAt: at(1, 20) }, NOW), 'Reply to Sara, WhatsApp, yesterday');
  // No source message (removed by keep-for), or no name: the kind and due date as before.
  assert.equal(suggestionSubtitle({ kind: 'bill', due_at: at(2, 0) }, null, NOW), 'Bill, due today');
  assert.equal(suggestionSubtitle({ kind: 'reply', due_at: null }, sourceOf({ ...item, displayName: ' ', sender: null }), NOW), 'Reply');
  assert.equal(dueDay(at(9, 0), NOW), '9 Dec');
  assert.equal(runWill('reply', false), 'Run will: draft a reply in Deputy. Deputy asks you before it sends anything.');
  assert.equal(runWill('bill', false), 'Run will: set a reminder for the morning it is due.');
  assert.equal(runWill('event', false), 'Run will: open a calendar entry for you to save.');
  assert.equal(runWill('money', true), 'Run will: open your bank app.');
  assert.equal(runWill('money', false), 'Run will: open Inflow.');
});

test('I3: a failed Run, Skip, Pay or Done offers Try again; closing the app is only the fallback', () => {
  assert.equal(TRY_AGAIN, 'Try again');
  for (const text of Object.values(ACTION_ERRORS)) {
    const [first, second] = text.split('. ');
    assert.match(first, /^Inflow couldn't /);
    assert.equal(second, "If Try again doesn't work, close and reopen the app.");
  }
  const screen = src('SuggestionsScreen.tsx');
  for (const k of ['run', 'skip', 'pay', 'done']) assert.match(screen, new RegExp(`ACTION_ERRORS\\.${k}, retry: \\(\\) => ${k}\\(`), `${k} repeats itself`);
  assert.ok(!/Close and reopen the app, then try again/.test(screen));
  assert.match(src('HomeScreen.tsx'), /<ActionNotice message=\{message\} \/>/);
});

test('I4: Home has a Health row with the next medicine or today\'s steps, and no groups of one row', () => {
  const dose = (h: number, status: DoseRow['status']): DoseRow => ({ medicineId: 1, dueAt: at(2, h), windowEnd: at(2, h + 2), status, markedAt: null });
  assert.equal(healthRowLine([dose(8, 'taken'), dose(21, 'upcoming'), dose(14, 'upcoming')], 4210, NOW), 'Next medicine 14:00');
  assert.equal(healthRowLine([dose(9, 'pending')], null, NOW), 'Medicine due now (09:00)');
  assert.equal(healthRowLine([dose(8, 'taken')], 4210, NOW), '4,210 steps today');
  assert.equal(healthRowLine([], null, NOW), 'Steps, sleep, medicines and journal');
  const home = src('HomeScreen.tsx');
  assert.ok(!home.includes('<Group title="Health">') && !home.includes('<Group title="All apps">'));
  assert.ok(!home.includes('See every app'));
});

// App review 2026-12-27 (docs/handoffs/app-review-2026-12-27.md, Inflow I3, I4 and I5).
test('Home shows Important and Coming up before Waiting, Money and the apps', () => {
  const home = src('HomeScreen.tsx');
  const at = ['label="Search"', '<Group title="Important">', '<Group title="Coming up">', '<Group title="Waiting"', '<Group title="Money">', '<Group title="Inbox">', '<Group title="Recent chats">'].map((s) => home.indexOf(s));
  assert.ok(at.every((i) => i > 0));
  assert.deepEqual([...at].sort((a, b) => a - b), at);
});

test('an Important item, such as a security alert, can be marked done on Home', () => {
  assert.match(src('HomeScreen.tsx'), /<Button label="Done"[^\n]*InflowCore\.markHandled\(i\.id\)/);
  // The ones that do not fit open in their own list, where each can be marked done too.
  assert.match(src('HomeScreen.tsx'), /summary\.olderAlerts > 0[\s\S]{0,220}onOpen\(\{ kind: 'alerts' \}, 'Security alerts'\)/);
  assert.match(src('ListScreen.tsx'), /canFinish=\{filter\.kind === 'alerts'\}/);
});

test('a to-do with no date can be given one from Home', () => {
  assert.match(src('HomeScreen.tsx'), /t\.dueAt === null && <Button label="Set date"[^>]*onPress=\{\(\) => setDating\(t\)\}/);
});

test('the search box finds while typing, a short wait after the last letter', () => {
  const home = src('HomeScreen.tsx');
  assert.match(home, /listItems\(\{ kind: 'search', query: q \}, null, FOUND_SHOWN, null\)/);
  assert.match(home, /setTimeout\(find, SEARCH_WAIT_MS\);\s*return \(\) => clearTimeout\(t\);\s*\}, \[find\]\)/);
});

test('I6: empty lists say what to do next and have a button for it', () => {
  for (const e of Object.values(EMPTY)) {
    assert.match(e.action, /^[A-Z][a-z]/);
    assert.ok(!/ with Add\b/.test(e.body));
  }
  assert.equal(EMPTY.todos.action, 'Add a to-do');
  assert.equal(EMPTY.suggestions.action, 'Choose what Inflow suggests');
  assert.match(src('TodosScreen.tsx'), /action=\{<Button label=\{EMPTY\.todos\.action\} onPress=\{\(\) => setEditing\('new'\)\}/);
  assert.match(src('SettingsScreen.tsx'), /onOpenAutopilot=\{\(\) => setSub\('autopilot'\)\}/);
  assert.match(src('PartyScreen.tsx'), /empty=\{EMPTY\.party\}/);
  assert.match(src('CategoryScreen.tsx'), /empty=\{EMPTY\.category\}/);
  assert.match(src('TxnsScreen.tsx'), /<Empty title=\{empty\.title\} body=\{empty\.body\} action=\{<Button label=\{empty\.action\}/);
});

// Wave 27 cross-app pass (ux-audit section 3): an error that can be repeated safely gets a Try again on its notice, and
// no message ends in "close and reopen" as the only way out.
test('load and Health Connect errors offer Try again, and every message tries again before close and reopen', () => {
  for (const f of ['messages.ts', 'vitals.ts', 'doctor.ts', 'medicines.ts', 'journal.ts', 'LockScreen.tsx']) {
    assert.doesNotMatch(src(f), /Close and reopen the app, then try again/, f);
  }
  assert.match(src('HomeScreen.tsx'), /action=\{error === LOAD_ERROR \? <Button label=\{TRY_AGAIN\} size="sm" onPress=\{retryLoad\} \/>/);
  const retry = src('HomeScreen.tsx').slice(src('HomeScreen.tsx').indexOf('const retryLoad'), src('HomeScreen.tsx').indexOf('const pull'));
  assert.match(retry, /load\(\);\s*loadWaiting\(\);/);
  assert.match(src('SuggestionsScreen.tsx'), /<Notice tone="danger" action=\{<Button label=\{TRY_AGAIN\} size="sm" onPress=\{load\} \/>\}>/);
  assert.match(src('VitalsScreen.tsx'), /v\.message === REFRESH_FAILED \? <Button label=\{TRY_AGAIN\} size="sm" busy=\{v\.busy\} onPress=\{v\.refresh\} \/>/);
  // The Doctor summary's Review again goes back to the preview; nothing is sent until the owner taps Send again.
  const doctor = src('DoctorScreen.tsx');
  assert.match(doctor, /message: PREVIEW_FAILED, again: true/);
  assert.match(doctor, /message: SEND_FAILED, again: true/);
  assert.match(doctor, /onPress=\{\(\) => void review\(again\)\}/);
});
