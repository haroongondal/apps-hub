import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { opensList, reminderFooter, reminderProblem } from '../fix-reminder.ts';

const read = (...path: string[]) => readFileSync(join(import.meta.dirname, '..', '..', ...path), 'utf8');

test('a refused permission says that the reminder stays off and what to do', () => {
  assert.equal(
    reminderProblem('off', true),
    "The reminder is still off, because Strongroom isn't allowed to show notifications. Allow them in App info, then turn it on again.",
  );
});

test('notifications switched off later say why nothing comes', () => {
  assert.equal(reminderProblem('blocked', false), "No reminder can come, because Strongroom isn't allowed to show notifications. Allow them in App info.");
  assert.equal(reminderProblem('blocked', true), reminderProblem('blocked', false));
});

test('no problem, no words', () => {
  assert.equal(reminderProblem('off', false), null);
  assert.equal(reminderProblem('on', false), null);
  assert.equal(reminderProblem('on', true), null, 'allowed in App info and switched on since');
});

test('only someone who has the reminder on is told what stops it and what to do', () => {
  for (const s of ['on', 'blocked'] as const) assert.match(reminderFooter(s), / If the phone restarts or Strongroom is force stopped, open it once to keep the reminder coming\.$/);
  assert.doesNotMatch(reminderFooter('off'), /restart|force stop/);
  for (const s of ['off', 'on', 'blocked'] as const) assert.match(reminderFooter(s), /never says which logins/);
});

// The switch asks at the moment it is turned on, never on opening the screen, and a refusal leaves it off.
test('the switch asks for the notification permission before it turns on', () => {
  const screen = read('src', 'PasswordCheckScreen.tsx');
  const toggle = screen.match(/const setReminder = async[\s\S]*?\n {2}\};/)?.[0] ?? '';
  assert.ok(toggle, 'setReminder exists');
  assert.match(toggle, /if \(on\) \{\s*const answer = await PermissionsAndroid\.request\(PermissionsAndroid\.PERMISSIONS\.POST_NOTIFICATIONS\);/);
  assert.ok(toggle.indexOf('return setRefused(true)') < toggle.indexOf('Vault.setFixReminder(on)'), 'a refusal comes back before the switch is saved');
  assert.equal(screen.match(/PermissionsAndroid\.request/g)?.length, 1);
  assert.match(screen, /onValueChange=\{setReminder\}/);
  assert.match(screen, /label="Open App info"[^\n]*Linking\.openSettings\(\)/);
});

// A tap waits in the native side until it is taken, once; asking for it too early would lose it.
const tap = () => {
  let waiting = true;
  const take = () => {
    const had = waiting;
    waiting = false;
    return had;
  };
  return { take, waits: () => waiting };
};

test('a tapped reminder opens its list once, after the unlock', () => {
  const { take, waits } = tap();
  assert.equal(opensList(false, false, { name: 'tabs' }, take), false, 'locked');
  assert.equal(opensList(true, true, { name: 'tabs' }, take), false, 'setting up');
  assert.equal(waits(), true);
  assert.equal(opensList(true, false, { name: 'tabs' }, take), true);
  assert.equal(opensList(true, false, { name: 'tabs' }, take), false, 'only once');
});

test('it waits while a screen has something half done on it', () => {
  for (const name of ['edit', 'newKey', 'sync', 'emailRecovery', 'password', 'fingerprint', 'import', 'authenticator', 'export', 'deleteAll', 'backup', 'backIn', 'imports']) {
    const { take, waits } = tap();
    assert.equal(opensList(true, false, { name }, take), false, name);
    assert.equal(waits(), true, name);
  }
  for (const name of ['tabs', 'entry', 'check', 'fix']) assert.equal(opensList(true, false, { name }, tap().take), true, name);
});

// Saving a code read from a picture shows, once, that the screenshot still holds the secret.
test('it waits while a saved login still shows its notice', () => {
  const { take, waits } = tap();
  assert.equal(opensList(true, false, { name: 'entry', notice: 'Delete the screenshot.' }, take), false);
  assert.equal(waits(), true);
  assert.equal(opensList(true, false, { name: 'entry', notice: null }, take), true);
});

// Only read here; the phone shows it. status in the list is what asks again when the app comes to the front with the vault still open.
test('App.tsx asks opensList before it takes the tap, and each time the app comes to the front', () => {
  const app = read('App.tsx');
  assert.match(app, /if \(opensList\(unlocked, settingUp, route, \(\) => Vault\.takeReminderTap\(\)\)\) setRoute\(FLOW_ROUTES\.check\);\n {2}\}, \[status, settingUp, route\]\);/);
  assert.match(app, /addEventListener\('change', \(s\) => s === 'active' && refresh\(\)\)/);
  assert.equal(app.match(/takeReminderTap/g)?.length, 1);
});
