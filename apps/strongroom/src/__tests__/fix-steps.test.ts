import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import type { EntryView } from 'strongroom-vault';
import { fixSteps } from '../fix-steps.ts';

type Fix = NonNullable<EntryView['fix']>;
const login = (fix?: Omit<Fix, 'accepted'> & Partial<Fix>): EntryView => ({ id: 'L', type: 'login', name: 'Example', note: '', ...(fix && { fix: { accepted: false, ...fix } }) });
const copies = (fix: Parameters<typeof login>[0]) => fixSteps(login(fix))!.copies.map((c) => [c.title, c.id, c.field]);

test('a login with nothing waiting has no steps to finish', () => {
  assert.equal(fixSteps(login()), null);
});

test('each Copy button copies the password its row names', () => {
  assert.deepEqual(copies({ oldId: 'O', holds: 'new', made: true }), [
    ['Old password', 'O', 'password'],
    ['New password', 'L', 'password'],
  ]);
  // The login's own password is the old one here, so "New password" must come from what this phone kept.
  assert.deepEqual(copies({ oldId: 'O', holds: 'old', made: true }), [
    ['Old password', 'O', 'password'],
    ['New password', 'L', 'made'],
  ]);
  assert.deepEqual(copies({ oldId: 'O', holds: 'other', made: true }), [
    ['Old password', 'O', 'password'],
    ['Password in this login now', 'L', 'password'],
    ['New password made here', 'L', 'made'],
  ]);
});

test('the old password back in the login can be undone, and can never be accepted', () => {
  const s = fixSteps(login({ oldId: 'O', holds: 'old', made: true }))!;
  assert.match(s.title, /old password is back/);
  assert.equal(s.accept, null);
  assert.equal(s.putBack, 'now');
  assert.equal(s.goBack, true);
});

test('the old password back with no new one on this phone says so and offers only the way back', () => {
  const s = fixSteps(login({ oldId: 'O', holds: 'old', made: false }))!;
  assert.deepEqual([s.accept, s.putBack, s.goBack], [null, null, true]);
  assert.match(s.body, /isn't on this phone/);
  assert.deepEqual(copies({ oldId: 'O', holds: 'old', made: false }), [['Old password', 'O', 'password']]);
});

test('a different password in the login asks before it is replaced or accepted', () => {
  const s = fixSteps(login({ oldId: 'O', holds: 'other', made: true }))!;
  assert.deepEqual([s.accept, s.putBack], ['other', 'ask']);
  // Its old record deleted elsewhere: nothing to go back to, the rest stays.
  const gone = fixSteps(login({ oldId: null, holds: 'other', made: true }))!;
  assert.deepEqual([gone.accept, gone.putBack, gone.goBack], ['other', 'now', false], 'putting it back then keeps what the login held');
  assert.deepEqual(gone.copies.map((c) => c.id), ['L', 'L']);
});

test('a login that changed after its site took the new password asks whose change it was and says how long the copy is kept', () => {
  const s = fixSteps(login({ oldId: null, holds: 'other', made: true, accepted: true }))!;
  assert.equal(s.title, 'This login has another password now');
  assert.match(s.body, /This phone keeps the new one until you choose\./);
  assert.match(fixSteps(login({ oldId: 'O', holds: 'other', made: true }))!.body, /This phone keeps the new one until you choose\./);
  assert.deepEqual([s.accept, s.acceptLabel, s.putBack, s.goBack], ['other', 'I changed it myself', 'now', false]);
  assert.equal(fixSteps(login({ oldId: 'O', holds: 'new', made: true }))!.acceptLabel, 'The site accepted it');
});

test('accepting says that this phone keeps a copy for thirty days', () => {
  assert.match(readFileSync(join(import.meta.dirname, '..', 'FixScreen.tsx'), 'utf8'), /This phone keeps a copy of the new one for 30 days/);
});

test('the fix screen draws exactly these steps and tells the vault what it showed', () => {
  const src = readFileSync(join(import.meta.dirname, '..', 'FixScreen.tsx'), 'utf8');
  assert.match(src, /steps\.copies\.map\(\(c\) => /);
  assert.match(src, /Vault\.copy\(c\.id, c\.field\)/);
  assert.match(src, /Vault\.acceptNewPassword\(id, shown\)/);
  assert.equal(src.split('Vault.copy(').length, 2, 'one place copies');
});
