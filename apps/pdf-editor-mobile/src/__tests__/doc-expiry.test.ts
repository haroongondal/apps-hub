import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ADD_TODO, validateExtras } from '../../../../packages/app-link-contract/src/index.ts';
import { asciiDigits, EXPIRY_NOTE, expiresLine, expiryReminder, findExpiryDates, readTypedDay } from '../nexus/doc-expiry.ts';

const NOW = new Date(2026, 11, 2, 10).getTime();
const days = (text: string) => findExpiryDates(text, NOW);

test('a CNIC in English: the date after "Date of Expiry" comes first, and birth and issue dates are not offered', () => {
  const text = 'Name Ali Raza\nDate of Birth 14.08.1990\nDate of Issue 12.03.2017\nDate of Expiry 12.03.2027';
  assert.deepEqual(days(text), [{ day: '2027-03-12', labelled: true }]);
});

test('dd/mm/yyyy, dd-mm-yyyy and the ISO form read day first', () => {
  assert.deepEqual(days('Expiry: 05/04/2028'), [{ day: '2028-04-05', labelled: true }]);
  assert.deepEqual(days('Valid till 05-04-2028'), [{ day: '2028-04-05', labelled: true }]);
  assert.deepEqual(days('valid until 2028-04-05'), [{ day: '2028-04-05', labelled: true }]);
  assert.deepEqual(days('Valid up to 5 . 4 . 2028'), [{ day: '2028-04-05', labelled: true }]);
  assert.deepEqual(days('Expires 04/25/2028'), [{ day: '2028-04-25', labelled: true }], 'a middle number over 12 must be the day');
});

test('month names, in either order', () => {
  assert.deepEqual(days('EXPIRY 12-MAR-2027'), [{ day: '2027-03-12', labelled: true }]);
  assert.deepEqual(days('Expires on March 12, 2027'), [{ day: '2027-03-12', labelled: true }]);
  assert.deepEqual(days('valid thru 1st September 2029'), [{ day: '2029-09-01', labelled: true }]);
});

test('Urdu: digits in Urdu or Arabic-Indic, and "تاریخ اختتام", "تاریخ تنسیخ" or "میعاد" next to the date', () => {
  assert.equal(asciiDigits('۱۲/۰۳/۲۰۲۷ ١٢'), '12/03/2027 12');
  assert.deepEqual(days('تاریخ اختتام: ۱۲/۰۳/۲۰۲۷'), [{ day: '2027-03-12', labelled: true }]);
  assert.deepEqual(days('تاريخ تنسيخ ١٢.٠٣.٢٠٢٧'), [{ day: '2027-03-12', labelled: true }], 'Arabic yeh in the word, Arabic-Indic digits');
  assert.deepEqual(days('۲۰۲۹-۰۱-۳۱ میعاد'), [{ day: '2029-01-31', labelled: true }], 'on a right-to-left line the date can come first');
});

test('without an expiry word, only dates after today are offered, latest first, at most four', () => {
  assert.deepEqual(days('Issued 01/01/2020. Inspection 01/06/2027. Next 01/06/2028.'), [
    { day: '2028-06-01', labelled: false },
    { day: '2027-06-01', labelled: false },
  ]);
  const many = Array.from({ length: 6 }, (_, i) => `0${i + 1}/01/2030`).join(' ');
  assert.equal(days(many).length, 4);
  assert.deepEqual(days('no dates here, only 2231 and 12/34'), []);
});

test('a labelled date that has passed is still offered, and comes first', () => {
  assert.deepEqual(days('Expiry 01/01/2026 renewed 02/02/2031'), [
    { day: '2026-01-01', labelled: true },
    { day: '2031-02-02', labelled: false },
  ]);
});

test('impossible dates are skipped', () => {
  assert.deepEqual(days('Expiry 31/02/2027'), []);
  assert.deepEqual(days('Expiry 13/13/2027'), [], 'neither number can be the month');
  assert.deepEqual(days('Expiry 12/03/1890'), []);
});

test('a typed date is one real day and nothing else', () => {
  assert.equal(readTypedDay('12/03/2027'), '2027-03-12');
  assert.equal(readTypedDay(' 2027-03-12 '), '2027-03-12');
  assert.equal(readTypedDay('12 Mar 2027'), '2027-03-12');
  assert.equal(readTypedDay('۱۲/۰۳/۲۰۲۷'), '2027-03-12');
  for (const bad of ['', '12/03', '31/02/2027', 'soon', '12/03/2027 and 13/03/2027', 'about 12/03/2027']) assert.equal(readTypedDay(bad), null, bad);
});

test('the expiry line reads as a day, a short month and a year', () => {
  assert.equal(expiresLine('2027-03-12'), 'Expires 12 Mar 2027');
  assert.equal(expiresLine('2029-11-01'), 'Expires 1 Nov 2029');
});

test('the ADD_TODO extras: "Renew <title>", due 14 days before at local midday, note "From Nexus", accepted by the contract', () => {
  const r = expiryReminder('CNIC', '2027-03-12', NOW);
  assert.ok(r);
  assert.equal(r.dueAt, new Date(2027, 1, 26, 12).getTime());
  assert.deepEqual(r.extras, { title: 'Renew CNIC', source: 'Nexus', dueAt: r.dueAt, note: EXPIRY_NOTE });
  assert.equal(EXPIRY_NOTE, 'From Nexus');
  const v = validateExtras(ADD_TODO, r.extras as Record<string, unknown>);
  assert.equal(v.ok, true, v.ok ? '' : v.reason);
});

test('no reminder when its moment has passed or the day is not a real one', () => {
  assert.equal(expiryReminder('CNIC', '2026-12-10', NOW), null, 'in 8 days: the reminder would be in the past');
  assert.equal(expiryReminder('CNIC', '2026-12-16', new Date(2026, 11, 2, 12).getTime()), null, 'exactly at midday counts as passed');
  assert.ok(expiryReminder('CNIC', '2026-12-16', new Date(2026, 11, 2, 11, 59).getTime()));
  assert.equal(expiryReminder('CNIC', '2027-02-30', NOW), null);
  assert.equal(expiryReminder('CNIC', '12/03/2027', NOW), null, 'the stored form only');
});

test('a long or messy title is cleaned and cut to 200, and an empty one still names the to-do', () => {
  const long = expiryReminder(`Car\n\tpapers ${'word '.repeat(60)}`, '2027-03-12', NOW);
  assert.ok(long && long.title.length <= 200 && long.title.startsWith('Renew Car papers word'));
  assert.equal(validateExtras(ADD_TODO, long.extras as Record<string, unknown>).ok, true);
  assert.equal(expiryReminder('\u0007', '2027-03-12', NOW)?.title, 'Renew document');
});
