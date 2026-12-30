import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { SIGN_UP_NOTE, settledSignUp } from '../sign-up.ts';
import type { Login } from '../entry.ts';

const kotlin = readFileSync(
  new URL('../../../../apps/strongroom/modules/strongroom-vault/android/src/main/java/expo/modules/strongroomvault/core/SignUps.kt', import.meta.url),
  'utf8',
);
const login = (over: Partial<Login>): Login => ({ type: 'login', name: 'Shop', username: '', password: 'made-up-1', sites: [], apps: [], note: '', updatedAt: 1, ...over });

test('the mark of an unfinished sign-up is the sentence the phone writes', () => {
  const constant = (name: string) => new RegExp(`const val ${name} = "([^"]+)"`).exec(kotlin)![1]!;
  assert.equal(SIGN_UP_NOTE, constant('NOTE').replace('$LABEL', constant('LABEL')));
});

test('a username finishes a sign-up: the mark goes and the note the owner wrote stays', () => {
  assert.equal(settledSignUp(login({ username: 'sam', note: `${SIGN_UP_NOTE}\nmine` })).note, 'mine');
  assert.equal(settledSignUp(login({ username: 'sam', note: SIGN_UP_NOTE })).note, '');
  for (const same of [login({ note: SIGN_UP_NOTE }), login({ username: ' ', note: SIGN_UP_NOTE }), login({ username: 'sam', note: 'mine' })]) assert.deepEqual(settledSignUp(same), same);
});
