import assert from 'node:assert/strict';
import { test } from 'node:test';
import { importCopy } from '../import-copy.ts';

test('one login is one login, not "1 logins"', () => {
  const c = importCopy({ added: 1, merged: 0, flagged: 0 });
  assert.equal(c.found, '1 login found.');
  assert.equal(c.button, 'Import 1 login');
  assert.equal(c.done, 'Imported 1 login.');
});

test('duplicates and logins to review are counted in plain words', () => {
  assert.equal(importCopy({ added: 3, merged: 1, flagged: 1 }).found, '4 logins found, 1 duplicate merged, 1 needs review.');
  assert.equal(importCopy({ added: 5, merged: 2, flagged: 2 }).found, '7 logins found, 2 duplicates merged, 2 need review.');
  assert.equal(importCopy({ added: 5, merged: 2, flagged: 2 }).button, 'Import 5 logins');
});

test('a file with no logins offers nothing to import', () => {
  const c = importCopy({ added: 0, merged: 0, flagged: 0 });
  assert.equal(c.button, null);
  assert.match(c.found, /no logins/);
});
