import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BACKUP_WARNING, RESTORE_SYNC_NOTE, restoreProblem, restoredNotice, savedNotice } from '../backup-flow.ts';

test('the warning is the owner-approved wording', () => {
  assert.equal(
    BACKUP_WARNING,
    'This file is locked with your master password (and your account key, if you use one). Keep it somewhere safe. Anyone who has it can try to guess your password.',
  );
});

test('the saved notice counts every kind, passes included', () => {
  assert.equal(savedNotice({ logins: 12, cards: 1, notes: 0, passes: 3 }), 'Backup saved with 12 logins, 1 card, 0 notes and 3 passes. Keep the file somewhere safe.');
});

test('restore asks for the password, and for the account key only when the file needs it', () => {
  assert.match(restoreProblem('', '', false)!, /master password/);
  assert.equal(restoreProblem('pw', '', false), null);
  assert.match(restoreProblem('pw', ' ', true)!, /account key/);
  assert.equal(restoreProblem('pw', 'ABCD', true), null);
});

test('entries a newer Strongroom wrote are named, not hidden', () => {
  assert.equal(restoredNotice(0), null);
  assert.equal(restoredNotice(1), "1 entry can't be opened on this version of Strongroom. It's kept unchanged; update Strongroom to see it.");
  assert.match(restoredNotice(3)!, /^3 entries .* They're kept unchanged/);
});

test('the sync rule is said plainly', () => {
  assert.match(RESTORE_SYNC_NOTE, /Sync stays off after a restore/);
  assert.match(RESTORE_SYNC_NOTE, /different vault, Strongroom refuses and changes nothing/);
});
