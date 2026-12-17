import assert from 'node:assert/strict';
import { test } from 'node:test';
import { REASONS, checkSections, checkSummary } from '../password-check.ts';
import type { PasswordCheck } from '../service.ts';

const report: PasswordCheck = {
  checked: 6,
  weak: 2,
  reused: 4,
  common: 1,
  logins: [
    { id: 'e', site: 'forum.example', username: 'me', flags: ['reused'], group: 2 },
    { id: 'd', site: '', username: 'you', flags: ['short', 'digits', 'common'], group: 0 },
    { id: 'b', site: 'mail.example', username: 'me@mail.example', flags: ['reused', 'name'], group: 1 },
    { id: 'a', site: 'bank.example', username: 'me@bank.example', flags: ['reused'], group: 1 },
    { id: 'c', site: 'shop.example', username: '', flags: ['reused'], group: 2 },
  ],
};

test('the summary counts in the phone\'s plain words', () => {
  assert.equal(checkSummary(report), 'Checked 6 passwords: 4 used on more than one login, 2 easy to guess, 1 well known.');
  assert.equal(checkSummary({ checked: 0, weak: 0, reused: 0, common: 0, logins: [] }), 'You have no saved passwords to check yet.');
  assert.equal(checkSummary({ checked: 1, weak: 0, reused: 0, common: 0, logins: [] }), 'Checked 1 password. Nothing needs changing.');
});

test('sections group shared passwords, then easy to guess, then well known, each row by site and username', () => {
  const sections = checkSections(report);
  assert.deepEqual(sections.map((s) => s.key), ['group-1', 'group-2', 'weak', 'common']);
  assert.deepEqual(sections[0], {
    key: 'group-1',
    title: 'Same password on 2 logins',
    footer: undefined,
    rows: [{ id: 'a', title: 'bank.example', subtitle: 'me@bank.example' }, { id: 'b', title: 'mail.example', subtitle: 'me@mail.example' }],
  });
  assert.match(sections[1].footer!, /its own password/);
  assert.deepEqual(sections[1].rows, [{ id: 'e', title: 'forum.example', subtitle: 'me' }, { id: 'c', title: 'shop.example', subtitle: '' }]);
  assert.deepEqual(sections[2].rows, [
    { id: 'd', title: 'No website', subtitle: `you · ${REASONS.short} · ${REASONS.digits}` },
    { id: 'b', title: 'mail.example', subtitle: `me@mail.example · ${REASONS.name}` },
  ]);
  assert.deepEqual(sections[3].rows, [{ id: 'd', title: 'No website', subtitle: 'you' }]);
});

test('nothing flagged gives no sections', () => {
  assert.deepEqual(checkSections({ checked: 3, weak: 0, reused: 0, common: 0, logins: [] }), []);
});
