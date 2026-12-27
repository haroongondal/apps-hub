import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { deriving, isLocked, messageOf, unlockWithFingerprintBack, whileDeriving } from '../call.ts';

// expo-modules-core 3.0.30 wraps every function failure: FunctionCallException (CodedException.kt) keeps the cause's code and sets
// message = "Call to function '<module>.<fn>' has been rejected.\n→ Caused by: <cause message>". Async calls reach JS through
// Promise.reject(exception.code, exception.localizedMessage) and sync calls through rethrowAsCodedError (Exceptions.cpp), the same two values.
const rejected = (code: string, message: string) =>
  Object.assign(new Error(`Call to function 'StrongroomVault.unlock' has been rejected.\n→ Caused by: ${message}`), { code });

test('messageOf shows the bridge message without the Expo wrapper', () => {
  const refused = "Strongroom won't open this vault: its security settings are weaker than it allows. The vault file may have been changed.";
  assert.equal(messageOf(rejected('KDF_OUT_OF_RANGE', refused)), refused);
  assert.equal(messageOf(Object.assign(new Error('Pick the file again.'), { code: 'IMPORT_ERROR' })), 'Pick the file again.');
});

test('messageOf hides unexpected errors behind a plain sentence', () => {
  for (const e of [rejected('ERR_UNEXPECTED', 'java.lang.NullPointerException'), new Error('boom'), 'boom', null]) {
    assert.match(messageOf(e), /^Something went wrong/);
  }
});

test('isLocked reads the LOCKED code', () => {
  assert.equal(isLocked(rejected('LOCKED', 'Strongroom is locked.')), true);
  assert.equal(isLocked(rejected('NOT_SET_UP', 'x')), false);
  assert.equal(isLocked(undefined), false);
});

test('deriving is true only while a call is pending', async () => {
  assert.equal(deriving(), false);
  let release = () => {};
  const call = whileDeriving(() => new Promise<void>((resolve) => (release = resolve)));
  assert.equal(deriving(), true);
  release();
  await call;
  assert.equal(deriving(), false);
  await assert.rejects(whileDeriving(() => Promise.reject(new Error('x'))));
  assert.equal(deriving(), false);
});

test('turning fingerprint back on needs the right master password first', async () => {
  const calls: string[] = [];
  const vault = (right: boolean, turnOn: () => Promise<boolean>) => ({
    unlock: async () => (calls.push('unlock'), right),
    setBiometric: async (on: boolean, pw?: string) => (calls.push(`setBiometric ${on} ${pw}`), turnOn()),
  });
  const said: string[] = [];
  const say = (m: string) => said.push(m);
  assert.equal(await unlockWithFingerprintBack(vault(false, async () => true), 'made up', say), false);
  assert.deepEqual(calls, ['unlock']);

  // Once the password was right the vault opens, whatever happens to the fingerprint.
  calls.length = 0;
  assert.equal(await unlockWithFingerprintBack(vault(true, async () => true), 'made up', say), true);
  assert.deepEqual(calls, ['unlock', 'setBiometric true made up']);
  assert.equal(await unlockWithFingerprintBack(vault(true, async () => false), 'made up', say), true);
  assert.deepEqual(said, []);
  const none = rejected('NO_FINGERPRINT', "This phone has no fingerprint set up. Add one in the phone's settings, then try again.");
  assert.equal(await unlockWithFingerprintBack(vault(true, () => Promise.reject(none)), 'made up', say), true);
  assert.deepEqual(said, ["This phone has no fingerprint set up. Add one in the phone's settings, then try again."]);
});

test('the unlock screen says that fingerprint was turned off every time it opens, not only right after the failed try', () => {
  const src = readFileSync(join(import.meta.dirname, '..', 'UnlockScreen.tsx'), 'utf8');
  assert.match(src, /useState\(status\.biometricDropped\)/);
  assert.match(src, /\{dropped && \(?\s*<Notice/);
  // Turning it on trusts every finger the phone knows, the added one too.
  assert.match(src, /If you didn't add it, remove it in the phone's settings first\./);
  assert.match(src, /\{dropped && <Button label="Unlock and turn on fingerprint"/);
});

test('Settings warns about the added fingerprint before it is turned on there', () => {
  const src = readFileSync(join(import.meta.dirname, '..', 'SettingsScreen.tsx'), 'utf8');
  assert.match(src, /status\.biometricDropped \? .*If you didn't add it, remove it in the phone's settings first\./);
});

test('the autofill unlock screen says it too, above the password field', () => {
  const src = readFileSync(join(import.meta.dirname, '../../modules/strongroom-vault/android/src/main/java/expo/modules/strongroomvault/android/UnlockActivity.kt'), 'utf8');
  const form = src.slice(src.indexOf('private fun passwordForm('), src.indexOf('private fun submit('));
  assert.match(form, /BIOMETRIC_DROPPED, false\)\) body\(FINGERPRINT_OFF/);
});
