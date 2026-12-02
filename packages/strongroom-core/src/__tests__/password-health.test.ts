import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { Entry, Login } from '../entry.ts';
import { MIN_BITS, checkPasswords, isCommonPassword, parseCommonPasswords, passwordBits, passwordFlags } from '../password-health.ts';
import { loadPublicSuffixList } from '../public-suffix.ts';

// The phone's own files: the same cases PasswordHealthTest.kt runs, the same bundled list and the same public suffix list.
const android = '../../../../apps/strongroom/modules/strongroom-vault/android/src';
const read = (rel: string) => readFileSync(new URL(`${android}/${rel}`, import.meta.url), 'utf8');
loadPublicSuffixList(read('main/resources/public_suffix_list.dat'));
const common = parseCommonPasswords(read('main/resources/common_passwords.txt'));

const login = (password: string, name = 'Example', username = 'sam', site = 'example.org'): Login => ({
  type: 'login', name, username, password, sites: [{ https: true, host: site }], apps: [], note: '', updatedAt: 1,
});

type Case = { why: string; password: string; username: string; site: string; name: string; flags: string[] };

test('every shared fixture case gets the flags the phone gives it', () => {
  const cases = JSON.parse(read('test/resources/password-health-cases.json')) as Case[];
  assert.equal(cases.length, 10);
  for (const c of cases) {
    assert.deepEqual(new Set(passwordFlags(login(c.password, c.name, c.username, c.site), common)), new Set(c.flags), c.why);
  }
});

test('weak patterns need to cover half the password', () => {
  assert.deepEqual(passwordFlags(login('asdfghjkl;Zx9!'), new Set()).filter((f) => f !== 'short'), ['run']);
  assert.deepEqual(passwordFlags(login('Wv7!qRz2-1234-pXmT8&kL'), new Set()), []);
  assert.deepEqual(passwordFlags(login('Wv7!qRz2-aaa-pXmT8&kL'), new Set()), []);
  assert.ok(passwordFlags(login('9876543210zyxw'), new Set()).includes('run'));
});

test('too short depends on length and kinds of characters', () => {
  assert.ok(passwordBits('abcdefghij') < MIN_BITS);
  assert.ok(passwordBits('Ab3!Ab3!') > MIN_BITS);
  assert.equal(passwordBits(''), 0);
});

test('the bundled list is the phone\'s SecLists ten thousand, lowercased', () => {
  assert.ok(common.size >= 10_000);
  for (const p of ['password', '123456', 'qwerty']) assert.ok(common.has(p));
  for (const p of common) assert.ok(p === p.toLowerCase() && p !== '' && !p.startsWith('//'));
  assert.deepEqual(parseCommonPasswords('// note\r\nabc\n\nxyz\r'), new Set(['abc', 'xyz']));
});

test('common is case-blind and sees a few characters added', () => {
  const list = new Set(['dragon', 'letmein']);
  assert.ok(isCommonPassword('dragon', list));
  assert.ok(passwordFlags(login('DRAGON'), list).includes('common'));
  assert.ok(isCommonPassword('letmein99!', list));
  assert.equal(isCommonPassword('letmein12345', list), false);
  assert.equal(isCommonPassword('dragonfly', list), false);
});

test('reused passwords form groups, biggest first', () => {
  const shared = 'Same-Pass-word!93x';
  const pair = 'Other-Shared#Pw-71q';
  const entries: { id: string; entry: Entry }[] = [
    { id: 'a', entry: login(shared) }, { id: 'b', entry: login(shared, 'Two') }, { id: 'c', entry: login(shared, 'Three') },
    { id: 'd', entry: login(pair) }, { id: 'e', entry: login(pair, 'Five') },
    { id: 'f', entry: login('Unique-Strong%Pw-28z') }, { id: 'g', entry: login('same-pass-word!93x') },
    { id: 'h', entry: login('') }, { id: 'n', entry: { type: 'note', name: 'Note', text: shared, updatedAt: 1 } }, { id: 'x', entry: { type: 'deleted', updatedAt: 1 } },
  ];
  const report = checkPasswords(entries.reverse(), new Set());
  assert.equal(report.checked, 7);
  assert.deepEqual(Object.fromEntries(report.items.map((it) => [it.id, it.group])), { a: 1, b: 1, c: 1, d: 2, e: 2 });
  assert.ok(report.items.every((it) => it.flags.length === 1 && it.flags[0] === 'reused'));
  assert.equal(report.reused, 5);
  assert.equal(report.weak, 0);
  assert.equal(report.common, 0);
});

test('the counts split weak, reused and well known as the phone does', () => {
  const report = checkPasswords([
    { id: '1', entry: login('123456') },
    { id: '2', entry: login('123456', 'Other') },
    { id: '3', entry: login('Sunshine24!') },
  ], common);
  assert.deepEqual(report.items.map((it) => it.id), ['1', '2', '3']);
  assert.equal(report.weak, 2);
  assert.equal(report.reused, 2);
  assert.equal(report.common, 3);
});

test('the result cannot carry a password', () => {
  const secret = 'Unique-Strong%Pw-28z';
  const report = checkPasswords([{ id: 'a', entry: login(secret) }, { id: 'b', entry: login(secret) }, { id: 'c', entry: login('123456') }], common);
  const text = JSON.stringify(report);
  assert.equal(text.includes(secret), false);
  assert.equal(text.includes('123456'), false);
  assert.deepEqual(Object.keys(report).sort(), ['checked', 'common', 'items', 'reused', 'weak']);
  for (const it of report.items) assert.deepEqual(Object.keys(it).sort(), ['flags', 'group', 'id']);
});
