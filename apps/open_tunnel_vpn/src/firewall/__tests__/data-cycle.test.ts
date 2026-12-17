/** Billing-cycle math tests (node --test): month lengths, day 31, leap years. */
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  budgetStatus,
  capToBytes,
  capToField,
  cycleDaysLeft,
  cycleEnd,
  cycleStart,
  daysInMonth,
  normalizeCycleDay,
  parseCapAmount,
  parseCycleDay,
} from '../data-cycle.ts';
import { dataUseSince } from '../data-use.ts';

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const at = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h, 0, 0);

test('month lengths, including leap years', () => {
  assert.equal(daysInMonth(2026, 1), 28);
  assert.equal(daysInMonth(2028, 1), 29);
  assert.equal(daysInMonth(2100, 1), 28); // 2100 is not a leap year
  assert.equal(daysInMonth(2000, 1), 29);
  assert.equal(daysInMonth(2026, 3), 30);
});

test('on or after the billing day the cycle began this month, before it last month', () => {
  assert.equal(ymd(cycleStart(at(2026, 12, 15), 10)), '2026-12-10');
  assert.equal(ymd(cycleStart(at(2026, 12, 10, 0), 10)), '2026-12-10');
  assert.equal(ymd(cycleStart(at(2026, 12, 9, 23), 10)), '2026-11-10');
});

test('the cycle starts at local midnight and day 1 is the calendar month', () => {
  const start = cycleStart(at(2026, 12, 20), 1);
  assert.equal(start.getHours(), 0);
  assert.equal(ymd(start), '2026-12-01');
  assert.equal(ymd(cycleEnd(at(2026, 12, 20), 1)), '2027-01-01');
});

test('a cycle crossing the year end', () => {
  assert.equal(ymd(cycleStart(at(2027, 1, 3), 15)), '2026-12-15');
  assert.equal(ymd(cycleEnd(at(2027, 1, 3), 15)), '2027-01-15');
  assert.equal(ymd(cycleEnd(at(2026, 12, 20), 15)), '2027-01-15');
});

test('day 31 means the last day of a shorter month', () => {
  assert.equal(ymd(cycleStart(at(2026, 4, 30), 31)), '2026-04-30'); // April has 30
  assert.equal(ymd(cycleStart(at(2026, 4, 29), 31)), '2026-03-31');
  assert.equal(ymd(cycleEnd(at(2026, 4, 30), 31)), '2026-05-31');
  assert.equal(ymd(cycleStart(at(2026, 3, 5), 31)), '2026-02-28');
  assert.equal(ymd(cycleEnd(at(2026, 3, 5), 31)), '2026-03-31');
});

test('days 29 to 31 in February, leap and not', () => {
  assert.equal(ymd(cycleStart(at(2026, 2, 28), 30)), '2026-02-28');
  assert.equal(ymd(cycleStart(at(2028, 2, 28), 30)), '2028-01-30');
  assert.equal(ymd(cycleStart(at(2028, 2, 29), 30)), '2028-02-29');
  assert.equal(ymd(cycleEnd(at(2028, 2, 29), 30)), '2028-03-30');
  assert.equal(ymd(cycleEnd(at(2028, 1, 31), 29)), '2028-02-29');
  assert.equal(ymd(cycleEnd(at(2027, 1, 31), 29)), '2027-02-28');
});

test('the start is always before or at now and the end after it', () => {
  for (let day = 1; day <= 31; day++) {
    for (let offset = 0; offset < 800; offset += 7) {
      const now = new Date(2027, 0, 1 + offset, 9);
      assert.ok(cycleStart(now, day).getTime() <= now.getTime(), `start ${day} ${ymd(now)}`);
      assert.ok(cycleEnd(now, day).getTime() > now.getTime(), `end ${day} ${ymd(now)}`);
    }
  }
});

test('days left count today and are 1 on the last day', () => {
  assert.equal(cycleDaysLeft(at(2026, 12, 9, 23), 10), 1);
  assert.equal(cycleDaysLeft(at(2026, 12, 10, 0), 10), 31);
  assert.equal(cycleDaysLeft(at(2026, 12, 20), 10), 21);
  assert.equal(cycleDaysLeft(at(2026, 2, 27), 1), 2);
});

test('an unusable billing day reads as 1', () => {
  for (const bad of [0, 32, -3, 1.5, NaN, '5', null, undefined]) assert.equal(normalizeCycleDay(bad), 1);
  assert.equal(normalizeCycleDay(31), 31);
  assert.equal(ymd(cycleStart(at(2026, 12, 15), 99)), '2026-12-01');
});

test('the data-use window for a cycle starts at the cycle start; today and month are unchanged', () => {
  const now = at(2026, 12, 15);
  assert.equal(dataUseSince('cycle', now, 10), new Date(2026, 11, 10).getTime());
  assert.equal(dataUseSince('cycle', now, 20), new Date(2026, 10, 20).getTime());
  assert.equal(dataUseSince('month', now), new Date(2026, 11, 1).getTime());
  assert.equal(dataUseSince('today', now), new Date(2026, 11, 15).getTime());
});

test('caps convert in binary units, like the amounts the screen shows', () => {
  assert.equal(capToBytes(500, 'MB'), 500 * 1024 * 1024);
  assert.equal(capToBytes(1.5, 'GB'), 1.5 * 1024 ** 3);
  for (const bad of [0, -1, NaN, Infinity]) assert.equal(capToBytes(bad, 'GB'), null);
  assert.deepEqual(capToField(2 * 1024 ** 3), { amount: '2', unit: 'GB' });
  assert.deepEqual(capToField(1.5 * 1024 ** 3), { amount: '1536', unit: 'MB' });
  assert.deepEqual(capToField(500 * 1024 ** 2), { amount: '500', unit: 'MB' });
  assert.deepEqual(capToField(null), { amount: '', unit: 'GB' });
});

test('used, left, and the 80 and 100 percent edges', () => {
  const cap = 1000;
  assert.deepEqual(budgetStatus(500, cap), { state: 'ok', usedBytes: 500, capBytes: 1000, leftBytes: 500, percent: 50 });
  assert.equal(budgetStatus(799, cap).state, 'ok');
  assert.equal(budgetStatus(800, cap).state, 'warn');
  assert.equal(budgetStatus(999, cap).state, 'warn');
  assert.equal(budgetStatus(1000, cap).state, 'over');
  const over = budgetStatus(1500, cap);
  assert.equal(over.leftBytes, 0);
  assert.equal(over.percent, 150);
});

test('no cap means no state and no left, and junk usage reads as zero', () => {
  assert.deepEqual(budgetStatus(123, null), { state: 'none', usedBytes: 123, capBytes: null, leftBytes: null, percent: null });
  assert.equal(budgetStatus(NaN, 100).usedBytes, 0);
  assert.equal(budgetStatus(-5, 100).state, 'ok');
  assert.equal(budgetStatus(10, 0).state, 'none');
});

test('field parsing', () => {
  assert.equal(parseCycleDay('15'), 15);
  assert.equal(parseCycleDay(' 31 '), 31);
  for (const bad of ['0', '32', '', 'x', '1.5', '-1', '100']) assert.equal(parseCycleDay(bad), null);
  assert.equal(parseCapAmount('2'), 2);
  assert.equal(parseCapAmount('1,5'), 1.5);
  assert.equal(parseCapAmount(' 0.5 '), 0.5);
  for (const bad of ['', '0', '-2', 'abc', '1e3', '1.2.3']) assert.equal(parseCapAmount(bad), null);
});
