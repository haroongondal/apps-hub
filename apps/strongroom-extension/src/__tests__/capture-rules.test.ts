import assert from 'node:assert/strict';
import { test } from 'node:test';
import { byPerson, carriedEmail, namesUser, passwordToSave, usernameBox } from '../capture-rules.ts';

const box = (value: string, autocomplete = '', typed = true) => ({ value, autocomplete, typed });

test('a plain sign-in saves its one password', () => {
  assert.deepEqual(passwordToSave([box('pw-1')]), { index: 0, change: false });
  assert.deepEqual(passwordToSave([box('pw-1', 'current-password')]), { index: 0, change: false });
  assert.deepEqual(passwordToSave([box(''), box('pw-1')]), { index: 1, change: false });
  assert.equal(passwordToSave([]), null);
  assert.equal(passwordToSave([box(''), box('')]), null);
});

test('a change form marked new-password saves the new password, never the current one', () => {
  assert.deepEqual(passwordToSave([box('old', 'current-password'), box('new', 'new-password'), box('new', 'new-password')]), { index: 1, change: true, current: 0 });
  assert.deepEqual(passwordToSave([box('old', 'current-password'), box('new', 'new-password')]), { index: 1, change: true, current: 0 });
  assert.deepEqual(passwordToSave([box('old'), box('new', 'section-x NEW-PASSWORD')]), { index: 1, change: true, current: 0 });
  assert.deepEqual(passwordToSave([box('new', 'new-password'), box('new', 'new-password')]), { index: 0, change: false });
});

test('a new password typed twice differently saves nothing', () => {
  assert.equal(passwordToSave([box('old', 'current-password'), box('new', 'new-password'), box('nwe', 'new-password')]), null);
  assert.equal(passwordToSave([box('old'), box('new'), box('nwe')]), null);
});

test('unmarked boxes: the last two matching are the new password and its repeat', () => {
  assert.deepEqual(passwordToSave([box('old'), box('new'), box('new')]), { index: 2, change: true, current: 0 });
  assert.deepEqual(passwordToSave([box('new'), box('new')]), { index: 1, change: false });
  assert.deepEqual(passwordToSave([box('old', 'current-password'), box('new'), box('new')]), { index: 2, change: true, current: 0 });
  assert.deepEqual(passwordToSave([box('old', 'current-password'), box('new')]), { index: 1, change: true, current: 0 });
});

test('when the new password cannot be told apart, nothing is saved rather than the current one', () => {
  assert.equal(passwordToSave([box('old'), box('new')]), null);
  assert.equal(passwordToSave([box('a'), box('b'), box('c'), box('c')]), null);
  assert.equal(passwordToSave([box('same', 'current-password'), box('same', 'current-password')]), null);
});

test('Urdu, Arabic and emoji passwords compare by their exact characters', () => {
  assert.deepEqual(passwordToSave([box('پرانا'), box('نیا۱۲۳'), box('نیا۱۲۳')]), { index: 2, change: true, current: 0 });
  assert.equal(passwordToSave([box('قديم'), box('نیا'), box('نيا')]), null);
  assert.deepEqual(passwordToSave([box('old', 'current-password'), box('🔑🔑', 'new-password'), box('🔑🔑', 'new-password')]), { index: 1, change: true, current: 0 });
});

// A page can add boxes and fill them from script; only what the person typed (or Strongroom filled) counts.
test('boxes the person never typed into are ignored, so a page cannot turn a sign-in into a change', () => {
  assert.deepEqual(passwordToSave([box('planted', 'current-password', false), box('typed', 'new-password'), box('typed', 'new-password')]), { index: 1, change: false });
  assert.deepEqual(passwordToSave([box('planted', '', false), box('typed')]), { index: 1, change: false });
  assert.equal(passwordToSave([box('planted', 'current-password', false), box('planted', 'new-password', false)]), null);
  assert.deepEqual(passwordToSave([box('old', 'current-password'), box('x', '', false), box('new', 'new-password')]), { index: 2, change: true, current: 0 });
});

// Many sign-up forms mark the new password and not its repeat; the repeat was read as the current password of a change form.
test('an unmarked repeat of a marked new password is not a current password', () => {
  assert.deepEqual(passwordToSave([box('new', 'new-password'), box('new')]), { index: 0, change: false });
  assert.deepEqual(passwordToSave([box('old'), box('new', 'new-password'), box('new')]), { index: 1, change: true, current: 0 });
});

const field = (type: string, text = '', autocomplete = '') => ({ type, text, autocomplete });

test('the username is the email or username box, not whatever stands right above the password', () => {
  assert.equal(usernameBox([field('text', 'name'), field('email', 'email'), field('tel', 'phone')]), 1);
  assert.equal(usernameBox([field('text', 'first name'), field('text', 'userName'), field('text', 'last name')]), 1);
  assert.equal(usernameBox([field('text', 'contact', 'section-a email'), field('text', 'city')]), 0);
  assert.equal(usernameBox([field('text', 'handle', 'username'), field('email', 'email')]), 0);
  // With both, the email is what people sign in with, unless the page marks the username.
  assert.equal(usernameBox([field('email', 'email'), field('text', 'username')]), 0);
});

test('of equal boxes, and when none says what it is, the username is the nearest one', () => {
  assert.equal(usernameBox([field('email', 'email'), field('email', 'confirm email')]), 1);
  assert.equal(usernameBox([field('text', ''), field('text', '')]), 1);
  assert.equal(usernameBox([field('text', 'login'), field('tel', 'mobile')]), 0);
  assert.equal(usernameBox([field('tel', 'mobile')]), 0);
  assert.equal(usernameBox([]), -1);
});

// Email first, the password on the next step: the email is remembered, or found in a hidden box the page carries it in.
test('only a box that says it takes an email or username is remembered for the password step', () => {
  for (const b of [field('email'), field('text', 'loginId'), field('tel', 'email or phone'), field('text', '', 'username webauthn')]) assert.ok(namesUser(b), b.text || b.autocomplete);
  for (const b of [field('text', 'first name'), field('text', 'search'), field('tel', 'phone'), field('text')]) assert.ok(!namesUser(b), b.text);
});

test('a hidden box counts only when it is named for the account and holds an email address', () => {
  assert.equal(carriedEmail([{ name: 'csrf', value: 'x@y.zz' }, { name: 'email', value: 'sam@example.com' }]), 'sam@example.com');
  assert.equal(carriedEmail([{ name: 'user[login]', value: 'sam@example.com' }]), 'sam@example.com');
  for (const hidden of [{ name: 'login_challenge', value: 'c2FtQGV4' }, { name: 'user_id', value: '83921' }, { name: 'email', value: '' }, { name: 'email', value: 'a@b' }, { name: 'email', value: 'a b@example.com' }]) assert.equal(carriedEmail([hidden]), '', hidden.name);
  // Two different ones: no guess.
  assert.equal(carriedEmail([{ name: 'email', value: 'sam@example.com' }, { name: 'support_email', value: 'help@example.com' }]), '');
  assert.equal(carriedEmail([{ name: 'email', value: 'sam@example.com' }, { name: 'login', value: 'sam@example.com' }]), 'sam@example.com');
});

// What Chrome reports for each edit was read from real Chromium: typing, pasting and deleting announce themselves with beforeinput, a page's
// execCommand does not, and one run inside a real beforeinput carries other text.
const edit = (type: string, data: string | null, value: string, start: number, end = start) => ({ type, data, value, start, end });

test('an edit is the person\'s when the value is what their key or paste makes of it', () => {
  const yes: [ReturnType<typeof edit>, string, string | null, string][] = [
    [edit('insertText', 'a', '', 0), 'insertText', 'a', 'a'],
    [edit('insertText', 'x', 'abc', 1), 'insertText', 'x', 'axbc'],
    [edit('insertText', 'Z', 'abc', 0, 3), 'insertText', 'Z', 'Z'],
    [edit('insertFromPaste', 'paste-me', 'a', 1), 'insertFromPaste', 'paste', 'apaste'], // cut by the box's maxlength
    [edit('insertFromPaste', 'two\nlines', '', 0), 'insertFromPaste', 'two\nlines', 'twolines'],
    [edit('insertCompositionText', '\u00e9', 'ab\u00b4', 3), 'insertCompositionText', '\u00e9', 'ab\u00e9'],
    [edit('deleteContentBackward', null, 'abc', 3), 'deleteContentBackward', null, 'ab'],
    [edit('deleteContentForward', null, 'abc', 1), 'deleteContentForward', null, 'ac'],
    [edit('deleteByCut', null, 'abcd', 1, 3), 'deleteByCut', null, 'ad'],
    [edit('deleteWordBackward', null, 'one two', 7), 'deleteWordBackward', null, 'one '],
    [edit('deleteContentBackward', null, 'abc', 0, 3), 'deleteContentBackward', null, ''],
  ];
  for (const [before, type, data, value] of yes) assert.ok(byPerson(before, type, data, value), `${type} ${before.value} -> ${value}`);
});

test('an edit is not the person\'s without its beforeinput, or when anything else changed', () => {
  assert.ok(!byPerson(undefined, 'insertText', 'site', 'site'));
  const before = edit('insertText', 'q', 'ab', 2);
  assert.ok(!byPerson(before, 'insertText', 'site', 'absite'), 'other text');
  assert.ok(!byPerson(before, 'insertText', 'q', 'siteq'), 'the page changed the rest in between');
  assert.ok(!byPerson(before, 'insertText', 'q', 'abqsite'));
  assert.ok(!byPerson(before, 'insertFromPaste', 'q', 'abq'), 'another kind of edit');
  assert.ok(!byPerson(before, 'insertText', 'q', 'ab'), 'nothing went in');
  assert.ok(!byPerson(edit('insertText', 'q', '', 0), 'insertText', '', ''));
  assert.ok(!byPerson(edit('deleteContentBackward', null, 'abcd', 4), 'deleteContentBackward', null, 'site'));
  assert.ok(!byPerson(edit('deleteContentBackward', null, 'ab', 2), 'deleteContentBackward', null, 'abc'));
  assert.ok(!byPerson(edit('historyUndo', null, 'b', 1), 'historyUndo', null, 'site'), 'undo can bring back anything');
});
