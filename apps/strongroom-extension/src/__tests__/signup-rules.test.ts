import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { newPasswordBoxes, pageMakesAccount, saysEye, saysSubmit } from '../signup-rules.ts';

const { cases } = JSON.parse(readFileSync(new URL('../../../strongroom/modules/strongroom-vault/android/src/test/resources/signup-cases.json', import.meta.url), 'utf8')) as {
  cases: { why: string; boxes: { autocomplete: string; text: string }[]; new: number[] }[];
};
const plain = (text = '') => ({ autocomplete: '', text });

test('the boxes that take a new password are the same on the phone and in Chrome (shared cases)', () => {
  assert.ok(cases.length >= 23);
  for (const c of cases) assert.deepEqual(newPasswordBoxes(c.boxes, false), c.new, c.why);
});

test('a lone unmarked box takes a new password only when its form makes an account', () => {
  assert.deepEqual(newPasswordBoxes([plain('Password')], true), [0]);
  assert.deepEqual(newPasswordBoxes([plain('Password')], false), []);
  // What the box says about itself wins over the page.
  assert.deepEqual(newPasswordBoxes([{ autocomplete: 'current-password', text: '' }], true), []);
  assert.deepEqual(newPasswordBoxes([plain('Current password')], true), []);
  assert.deepEqual(newPasswordBoxes([plain('Security PIN')], true), []);
});

test('a form makes an account when its button or address says so, and not when it signs in', () => {
  for (const words of ['Sign up', 'signup', 'Create account', 'Create your free account', 'Register', 'registration-form', 'Join now', 'Get started', '/users/sign_up', 'createAccount']) assert.ok(pageMakesAccount([words]), words);
  for (const words of ['Sign in', 'Log in', '/login', 'Continue', 'Next', 'Submit', '', 'Registered users', 'cash register login']) assert.ok(!pageMakesAccount([words]), words);
  // A sign-in form on a page whose address says sign-up, and the other way round: the nearest words, given first, decide.
  assert.ok(!pageMakesAccount(['Sign in', '/signup']));
  assert.ok(pageMakesAccount(['Create account', '/login?next=/']));
  assert.ok(pageMakesAccount(['Continue', '/signup']));
});

// A clickable element that is no button counts only when its short text says so.
test('words that send a form', () => {
  for (const words of ['Create account', ' Sign up ', 'Log in', 'Continue', 'NEXT', 'Submit', 'Get started']) assert.ok(saysSubmit(words), words);
  for (const words of ['', 'Show', 'Forgot password?', 'What makes a password strong?', 'Already have an account?', 'By continuing you agree to sign up for our newsletter and offers']) assert.ok(!saysSubmit(words), words);
});

// Only a button that says nothing else is an eye: anything more could be the sign-in itself.
test('words of the button that shows or hides a password', () => {
  for (const words of ['Show', ' HIDE ', 'Show password', 'Hide\n  password', 'Hide the password', 'Show my password', 'Show or hide password', 'Show/hide password', 'Toggle password visibility']) assert.ok(saysEye(words), words);
  for (const words of ['', 'Continue', 'Log in', 'Show my account', 'Show account', 'Sign in and hide this', 'Hide this and sign in', 'Show password and continue', 'Showcase', 'Password']) assert.ok(!saysEye(words), words);
});
