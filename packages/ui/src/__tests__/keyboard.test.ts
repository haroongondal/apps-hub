import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keyboardLift } from '../keyboard.ts';

// An 800 pt window with a keyboard whose top edge is at 500.
test('keyboardLift: nothing moves while the keyboard is closed', () => {
  assert.equal(keyboardLift(800, undefined), 0);
});

test('keyboardLift: a window the keyboard covers ends at the top of the keyboard, over a tab bar or not', () => {
  assert.equal(keyboardLift(800, 500), 300);
  assert.equal(keyboardLift(740, 500), 240);
});

test('keyboardLift: a window the phone already made shorter is not lifted a second time', () => {
  assert.equal(keyboardLift(500, 500), 0);
  assert.equal(keyboardLift(440, 500), 0);
});

test("keyboardLift: iOS reports a top of 0 with Prefer Cross-Fade Transitions, which must not squeeze the screen away", () => {
  assert.equal(keyboardLift(800, 0), 0);
});
