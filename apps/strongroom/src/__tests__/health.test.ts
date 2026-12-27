import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { HealthReport, Row } from 'strongroom-vault';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REASONS, fixProgress, fixReason, sections, summary } from '../health.ts';

const rows: Row[] = [
  { id: 'a', type: 'login', name: 'Bank', subtitle: 'me@bank.com' },
  { id: 'b', type: 'login', name: 'Mail', subtitle: 'me@mail.com' },
  { id: 'c', type: 'login', name: 'Shop', subtitle: 'me' },
  { id: 'd', type: 'login', name: '', subtitle: 'you' },
  { id: 'e', type: 'login', name: 'Forum', subtitle: 'me' },
];

const report: HealthReport = {
  checked: 6,
  weak: 2,
  reused: 4,
  common: 1,
  items: [
    { id: 'e', flags: ['reused'], group: 2 },
    { id: 'd', flags: ['short', 'digits', 'common'], group: 0 },
    { id: 'b', flags: ['reused', 'name'], group: 1 },
    { id: 'a', flags: ['reused'], group: 1 },
    { id: 'c', flags: ['reused'], group: 2 },
    { id: 'gone', flags: ['reused'], group: 1 },
  ],
};

test('the summary counts in plain words', () => {
  assert.equal(summary(report), 'Checked 6 passwords: 4 used on more than one login, 2 easy to guess, 1 well known.');
  assert.equal(summary({ checked: 1, weak: 0, reused: 0, common: 0, items: [] }), 'Checked 1 password. Nothing needs changing.');
  assert.equal(summary({ checked: 0, weak: 0, reused: 0, common: 0, items: [] }), 'You have no saved passwords to check yet.');
});

test('reused logins are grouped, then easy-to-guess with reasons, then well known, in the vault list order', () => {
  const s = sections(report, rows);
  assert.deepEqual(s.map((x) => x.key), ['group-1', 'group-2', 'weak', 'common']);
  assert.deepEqual(s[0]!.rows.map((r) => r.id), ['a', 'b']);
  assert.equal(s[0]!.title, 'Same password on 2 logins');
  assert.equal(s[0]!.footer, undefined);
  assert.ok(s[1]!.footer);
  assert.deepEqual(s[2]!.rows, [
    { id: 'b', title: 'Mail', subtitle: REASONS.name },
    { id: 'd', title: 'Untitled', subtitle: `${REASONS.short} · ${REASONS.digits}` },
  ]);
  assert.deepEqual(s[3]!.rows.map((r) => r.id), ['d']);
});

test('nothing flagged gives no sections', () => {
  assert.deepEqual(sections({ checked: 3, weak: 0, reused: 0, common: 0, items: [] }, rows), []);
});

test('each of the five says in plain words why it matters', () => {
  assert.equal(fixReason({ id: 'a', guards: true, shared: 12, flags: ['reused'] }), 'Guards money or other accounts · Same password on 12 logins');
  assert.equal(fixReason({ id: 'b', guards: false, shared: 1, flags: ['short', 'common'] }), `Well known · ${REASONS.short}`);
});

test('the progress line counts the day and what is left', () => {
  assert.equal(fixProgress({ picked: 5, done: 2, left: 120 }), '2 of 5 done today. 120 left for other days.');
  assert.equal(fixProgress({ picked: 3, done: 3, left: 0 }), '3 of 3 done today.');
  assert.equal(fixProgress({ picked: 0, done: 0, left: 4 }), 'Skipped for today. 4 left for other days.');
  assert.equal(fixProgress({ picked: 0, done: 0, left: 0 }), '');
});

const source = (name: string) => readFileSync(join(import.meta.dirname, '..', name), 'utf8');

test('the guided fix never brings a password into the screen, and asks before either one is deleted', () => {
  const src = source('FixScreen.tsx');
  assert.doesNotMatch(src, /Vault\.(reveal|generatePassword|save|remove)\(/);
  for (const [call, args] of [['acceptNewPassword', 'id, shown'], ['restoreOldPassword', 'id']]) {
    assert.equal(src.split(`Vault.${call}(`).length, 2, `${call} is called in one place`);
    assert.match(src, new RegExp(`onConfirm: \\(\\) => run\\(\\(\\) => Vault\\.${call}\\(${args}\\)`), `${call} runs only from a confirmation`);
  }
});

test('Password check opens on the five for today, with the long list behind a button', () => {
  const src = source('PasswordCheckScreen.tsx');
  assert.match(src, /Vault\.fixToday\(\)/);
  assert.match(src, /all &&\s+sections\(/);
});
