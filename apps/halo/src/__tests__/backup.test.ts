import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LINKS_STAY, backupError, previewLines } from '../backup.ts';

test('a rejected export or import shows plain copy, never the native message', () => {
  assert.equal(backupError({ code: 'NOT_HALO_FILE', message: 'java.lang.Something' }, 'x'), 'That is not a Halo settings file. Pick a file Halo saved.');
  assert.equal(backupError({ code: 'CHANGED' }, 'x'), 'Your settings changed since the file was read. Pick the file again.');
  assert.equal(backupError({ code: 'BACKUP_TOO_BIG' }, 'x'), 'Nothing was saved: with all your theme photos the file would be too big to load again. Remove a photo or delete a theme you don\'t need, then save again.');
  assert.equal(backupError(new Error('boom'), 'Try again.'), 'Try again.');
  assert.equal(backupError(null, 'Try again.'), 'Try again.');
  assert.equal(backupError({ code: 'SOMETHING_NEW' }, 'Try again.'), 'Try again.');
});

test('the preview always says the link switches stay, and says so when nothing changes', () => {
  assert.deepEqual(previewLines([]), ['Nothing would change.', LINKS_STAY]);
  assert.deepEqual(previewLines(['Edge lights turn off.', ' ', 'Adds theme Evening (2).']), ['Edge lights turn off.', 'Adds theme Evening (2).', LINKS_STAY]);
});
