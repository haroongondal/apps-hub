process.env.TZ = 'Asia/Karachi';
import assert from 'node:assert/strict';
import test from 'node:test';

import { deadlineIn, isAllDay, readDue } from '../due-date.ts';

// Sunday 27 December 2026, 17:00
const SAID = new Date(2026, 11, 27, 17, 0).getTime();
const day = (y: number, m: number, d: number) => new Date(y, m - 1, d + 1).getTime() - 1; // all day: its last moment
const at = (y: number, m: number, d: number, h: number, min = 0) => new Date(y, m - 1, d, h, min).getTime();
const show = (ms: number) => new Date(ms).toString().slice(0, 21);

function sure(text: string, want: number, said = SAID) {
  const got = readDue(text, said);
  assert.deepEqual({ sure: got.sure, choices: got.choices.map(show) }, { sure: true, choices: [show(want)] }, `${JSON.stringify(text)} said ${show(said)}`);
}
function asks(text: string, want: number[], said = SAID) {
  const got = readDue(text, said);
  assert.deepEqual({ sure: got.sure, choices: got.choices.map(show) }, { sure: false, choices: want.map(show) }, `${JSON.stringify(text)} said ${show(said)}`);
}

test('the dates people said in the sample meeting', () => {
  sure('by Wednesday the thirtieth of December', day(2026, 12, 30));
  sure('tomorrow', day(2026, 12, 28));
  sure('tonight', day(2026, 12, 27));
  sure('the ninth of January at three in the afternoon', at(2027, 1, 9, 15));
  sure('on Friday at eleven in the morning', at(2027, 1, 1, 11));
});

test('day and month, in the ways they are written', () => {
  for (const t of ['9 January', '9th January', '9th of January', 'the 9th of January', 'January 9', 'January 9th', 'Jan 9', '9 Jan', 'on January the 9th', '9 JANUARY', 'Saturday 9 January', 'Saturday, 9 January', '9 January 2027', 'Jan 9th, 2027', '9/1/2027', '09-01-2027', '2027-01-09', '۹ January', '9 January.']) {
    sure(t, day(2027, 1, 9));
  }
  sure('the twenty-first of January', day(2027, 1, 21));
  sure('January twenty third', day(2027, 1, 23));
  sure('31 December', day(2026, 12, 31));
});

test('a day and month that has passed means next year, and today is still today', () => {
  sure('26 December', day(2027, 12, 26));
  sure('27 December', day(2026, 12, 27));
  sure('29 February', day(2028, 2, 29), new Date(2027, 5, 1).getTime());
});

test('the time beside a date', () => {
  for (const t of ['9 January at 3 pm', '9 January at 3pm', '9 January, 3 p.m.', '9 January at 15:00', 'at 3 pm on 9 January', '3 pm on the 9th of January', '9 January at three', "9 January at 3 o'clock", '9 January at 3 in the afternoon']) {
    sure(t, at(2027, 1, 9, 15));
  }
  sure('9 January at half past three', at(2027, 1, 9, 15, 30));
  sure('9 January at three thirty', at(2027, 1, 9, 15, 30));
  asks('Friday at 11', [at(2027, 1, 1, 11), at(2027, 1, 1, 23)]);
  asks('tomorrow at 9:30', [at(2026, 12, 28, 9, 30), at(2026, 12, 28, 21, 30)]);
  sure('Friday at 11 am', at(2027, 1, 1, 11));
  sure('tomorrow at 09:30', at(2026, 12, 28, 9, 30));
  sure('9 January at 9:30 am', at(2027, 1, 9, 9, 30));
  sure('9 January at noon', at(2027, 1, 9, 12));
  sure('tomorrow morning at 8', at(2026, 12, 28, 8));
  sure('tomorrow evening at 8', at(2026, 12, 28, 20));
  sure('tonight at 9', at(2026, 12, 27, 21));
  sure('tomorrow morning', day(2026, 12, 28));
  sure('14 January 2027 between 10 am and 1 pm', day(2027, 1, 14));
});

test('a number that is not a time is left alone', () => {
  sure('5 January 200 boxes', day(2027, 1, 5));
  sure('Friday 11 people come', day(2027, 1, 1));
});

test('before a day means the day before is the last one', () => {
  sure('before 5 January', day(2027, 1, 4));
  sure('before Friday', day(2026, 12, 31));
  sure('on or before 5 January', day(2027, 1, 5));
  sure('before 5 January at 3 pm', at(2027, 1, 5, 15));
  sure('by 5 January', day(2027, 1, 5));
});

test('weekdays: the next one, and a question when it could be two', () => {
  sure('Wednesday', day(2026, 12, 30));
  sure('this Friday', day(2027, 1, 1));
  const friday = new Date(2026, 11, 25, 9, 0).getTime();
  asks('Friday', [day(2026, 12, 25), day(2027, 1, 1)], friday);
  asks('Friday at 11 am', [at(2026, 12, 25, 11), at(2027, 1, 1, 11)], friday);
  sure('Friday at 11 am', at(2027, 1, 1, 11), new Date(2026, 11, 25, 15, 0).getTime()); // 11 has passed
  sure('next Friday', day(2027, 1, 1), friday);
  asks('next Friday', [day(2026, 12, 25), day(2027, 1, 1)], new Date(2026, 11, 23, 9, 0).getTime());
  sure('next Friday', day(2027, 1, 1), SAID); // said on a Sunday, both readings are the same day
});

test('a weekday that does not fit its date is asked about', () => {
  const got = readDue('Friday 9 January', SAID);
  assert.equal(got.sure, false);
  assert.ok(got.choices.includes(day(2027, 1, 9)));
});

test('days counted from the day it was said', () => {
  sure('the day after tomorrow', day(2026, 12, 29));
  sure('in three days', day(2026, 12, 30));
  sure('within 2 weeks', day(2027, 1, 10));
  sure('in a week', day(2027, 1, 3));
  sure('by the 30th', day(2026, 12, 30));
  sure('by the 5th', day(2027, 1, 5));
});

test('two different dates are a question', () => {
  asks('the launch moves from 5 January to 12 January', [day(2027, 1, 5), day(2027, 1, 12)]);
  sure('by Wednesday, that is 30 December', day(2026, 12, 30));
});

test('words that name no day give nothing, so the app asks instead of guessing', () => {
  for (const t of ['', 'soon', 'next week', 'by the end of the month', 'in January', 'at 3 pm', 'every Friday', 'on Fridays', 'last Friday', 'yesterday', 'Black Friday', 'in a second', 'the second option', 'on the third floor', 'no one may enter', 'you may 5 times', 'they march 3 miles', '1/2 cup', '45 January', '31 February', '5 January 2020', 'version 2.0.1', 'at 45 January']) {
    assert.deepEqual(readDue(t, SAID).choices.map(show), [], t);
    assert.equal(readDue(t, SAID).sure, false, t);
  }
});

test('when the day it was said is not known, only dates with a year are sure', () => {
  assert.deepEqual(readDue('tomorrow', SAID, { dayKnown: false }), { sure: false, choices: [day(2026, 12, 28)] });
  assert.deepEqual(readDue('Friday at 11 am', SAID, { dayKnown: false }), { sure: false, choices: [at(2027, 1, 1, 11)] });
  assert.deepEqual(readDue('9 January at 3 pm', SAID, { dayKnown: false }), { sure: false, choices: [at(2027, 1, 9, 15)] });
  assert.deepEqual(readDue('9 January 2027 at 3 pm', SAID, { dayKnown: false }), { sure: true, choices: [at(2027, 1, 9, 15)] });
  assert.equal(deadlineIn('Pay the rent by tomorrow', SAID, { dayKnown: false }), null);
  assert.equal(deadlineIn('Pay the rent by 5 January 2027', SAID, { dayKnown: false }), day(2027, 1, 5));
});

test('words beside a date that change it leave a question, never a sure date', () => {
  asks('after 5 January', [day(2027, 1, 5)]);
  asks('5 or 6 January', [day(2027, 1, 5), day(2027, 1, 6)]);
  asks('5-6 January', [day(2027, 1, 5), day(2027, 1, 6)]);
  asks('January 5 or 6', [day(2027, 1, 5), day(2027, 1, 6)]);
  asks('a week from Friday', [day(2027, 1, 8)]);
  asks('two days before 5 January', [day(2027, 1, 3)]);
  asks('the Friday after next', [day(2027, 1, 8)]);
  asks('5 to 7 January', [day(2027, 1, 5), day(2027, 1, 7)]);
  asks('Monday to Wednesday', [day(2026, 12, 28), day(2026, 12, 30)]);
  asks('Friday at 8', [at(2027, 1, 1, 8), at(2027, 1, 1, 20)]);
  for (const t of [
    'since 5 January', 'from 5 January', 'from 5 January on', 'any day except Friday', 'by Friday or so', 'moved to 12 January', 'the Friday after next', 'a week on Friday', '5 to 7 January', '5 January to 9 January', 'Monday to Wednesday', 'due Monday to Wednesday', 'from Friday to the 5th of January', 'not before 5 January', 'later than 5 January',
    'the week before 5 January', 'three weeks after 5 January', 'a month from Friday', 'Friday at 3 or 4', 'between 3 and 5 pm on 9 January', 'on the third', '5 to 9 January', 'Monday or Tuesday',
    'around 5 January', 'the week of 5 January', 'maybe Friday', 'by Friday every week',
  ]) {
    assert.equal(readDue(t, SAID).sure, false, t);
    assert.equal(deadlineIn(`Send it ${t}`, SAID), null, t);
  }
  // ... while these still are one plain date.
  assert.equal(deadlineIn('It was due on Friday', SAID), null);
  sure('no later than 5 January', day(2027, 1, 5));
  sure('by Friday - urgent', day(2027, 1, 1));
  sure('by Friday on the portal', day(2027, 1, 1));
  sure('by the 5th', day(2027, 1, 5));
  sure('2 May', day(2027, 5, 2));
  sure('by May second', day(2027, 5, 2));
  sure('the second of May', day(2027, 5, 2));
  sure('January first, please', day(2027, 1, 1));
});

test('ordinary sentences about errands, meetings, bills and calls give one sure date', () => {
  const said: [string, number][] = [
    ['I have to go to the bank tomorrow at 10 am to sign the papers', at(2026, 12, 28, 10)],
    ['Go to the branch on Friday to deposit the cheque', day(2027, 1, 1)],
    ['Wedding 20 March in Lahore', day(2027, 3, 20)],
    ['Wedding 20 May in Lahore', day(2027, 5, 20)],
    ['Convocation on March 20 at the main campus', day(2027, 3, 20)],
    ['Results come out May 5 in the evening', day(2027, 5, 5)],
    ['Pick up the dry cleaning on Friday', day(2027, 1, 1)],
    ['Drop the kids at school tomorrow at 7:30 am', at(2026, 12, 28, 7, 30)],
    ['Pay the gas bill by 10 January', day(2027, 1, 10)],
    ['The electricity bill is due on 6 January', day(2027, 1, 6)],
    ['Rent is due tomorrow', day(2026, 12, 28)],
    ['Renew the car insurance before 31 January', day(2027, 1, 30)],
    ['School fee, last date 10 January', day(2027, 1, 10)],
    ['Submit the form no later than 5 January', day(2027, 1, 5)],
    ['Call the plumber on Monday morning', day(2026, 12, 28)],
    ['Call Ammi tonight', day(2026, 12, 27)],
    ['Call Ali about the car on Monday', day(2026, 12, 28)],
    ['Remind me to call the school on Monday', day(2026, 12, 28)],
    ['Meeting with Bilal on Tuesday at 3 pm', at(2026, 12, 29, 15)],
    ['Meeting on 12 January at 11 am in the office', at(2027, 1, 12, 11)],
    ['Meeting moved, now it is on Tuesday at 4 pm', at(2026, 12, 29, 16)],
    ['Interview on Wednesday 30 December at 2 pm', at(2026, 12, 30, 14)],
    ['Lunch with the team on Friday at 1', at(2027, 1, 1, 13)],
    ['Dentist on Thursday at half past four', at(2026, 12, 31, 16, 30)],
    ['Doctor appointment 8 January 5:30 pm', at(2027, 1, 8, 17, 30)],
    ['Flight on 15 January at 6 am', at(2027, 1, 15, 6)],
    ['Send the report by Wednesday evening', day(2026, 12, 30)],
    ['Send the invoice to Sara by Thursday', day(2026, 12, 31)],
    ['Return the library books on Saturday', day(2027, 1, 2)],
    ['Order 12 boxes by Tuesday', day(2026, 12, 29)],
    ['Pay the driver 5,000 on Friday', day(2027, 1, 1)],
    ['Eid shopping the day after tomorrow', day(2026, 12, 29)],
    ['Let us meet tomorrow after lunch', day(2026, 12, 28)],
    ['The guests arrive on the 2nd of January', day(2027, 1, 2)],
    ['Passport office on 4 January, bring photos', day(2027, 1, 4)],
    ['Give the keys back to the landlord on 31 December', day(2026, 12, 31)],
    ['Take the car for service in two days', day(2026, 12, 29)],
    ['Follow up with the supplier in a week', day(2027, 1, 3)],
    ['Exam on January 18 at 9 am', at(2027, 1, 18, 9)],
    ['Cricket match on Sunday 3 January', day(2027, 1, 3)],
    ['We are busy all day on Friday', day(2027, 1, 1)],
  ];
  for (const [text, want] of said) sure(text, want);
  // ... and those that say when something has to be done set a note's due date.
  for (const [text, want] of said.filter(([t]) => /\b(?:by|before|due|no later than)\b/.test(t))) assert.equal(deadlineIn(text, SAID), want, text);
});

test('ordinary sentences hold no date', () => {
  for (const t of [
    'the second may be cheaper', 'the 2nd may, in fact, be cheaper', 'it may first need a test', 'you may 2nd guess it', '1 in 5 may fail', 'no one may enter', 'the second march was bigger', 'May 5 people join us?', 'soldiers march 20 miles', 'we march second in line',
    'the two March meetings', 'the first January sale', 'by January first week', 'in the December second half',
    'call 5 January Street', 'House 12, 9 March Road', 'first and second floor', 'on the first and second floor', 'the flat is on the third floor', 'near Sunday Bazaar', 'block 7, 23 March Colony',
    'I sat there', 'the sun was out', 'they wed in secret', 'every Monday', 'we meet on Fridays', 'last Friday was fun', 'Black Friday deals', "Monday's soup", "tomorrow's problem", "today's news",
    'in a second', 'the first of many', 'a quarter to nine', 'at 3 pm', 'room 101 at 9', 'next week', 'in May 2027', 'January 2027', 'chapter 5 to 7', 'version 2.0.1', 'call 0300-1234567', '1/2 cup of milk', 'Rs 5,000 for two people', 'twenty one people came',
  ]) {
    assert.deepEqual(readDue(t, SAID), { sure: false, choices: [] }, t);
    assert.equal(deadlineIn(t, SAID), null, t);
  }
});

test('a time today that has passed is asked about', () => {
  assert.equal(readDue('today at 9', SAID).sure, false);
  assert.deepEqual(readDue('today at 9', SAID).choices, [at(2026, 12, 27, 21)]);
  sure('today at 6', at(2026, 12, 27, 18));
});

test('only a deadline sets a note’s due date by itself', () => {
  assert.equal(deadlineIn('Pay the electricity bill before 5 January', SAID), day(2027, 1, 4));
  assert.equal(deadlineIn('Report due Friday', SAID), day(2027, 1, 1));
  assert.equal(deadlineIn('Bill of Rs 500. Due: 6 January 2027', SAID), day(2027, 1, 6));
  assert.equal(deadlineIn('Send it by tomorrow at 3 pm.\nThen rest', SAID), at(2026, 12, 28, 15));
  assert.equal(deadlineIn('Met Ali on 3 January, he likes tea', SAID), null);
  assert.equal(deadlineIn('Pay one by 5 January\nPay two by 9 January', SAID), null, 'two deadlines: the owner picks');
  assert.equal(deadlineIn('Met Ali on 3 January. Call him by 9 January', SAID), day(2027, 1, 9));
  assert.equal(deadlineIn('nothing here', SAID), null);
  for (const t of ['away until Friday', 'away till 5 January']) assert.equal(deadlineIn(t, SAID), null, t);
});

test('all day is the last moment of a day', () => {
  assert.equal(isAllDay(day(2027, 1, 9)), true);
  assert.equal(isAllDay(at(2027, 1, 9, 15)), false);
});

test('any text is read without an error, and a sure answer is one real time from that day on', () => {
  const bits = ['friday', 'the', '9th', 'of', 'january', 'at', '3', 'pm', 'before', 'next', '30', 'tomorrow', 'one', 'may', ':', '-', '/', '2027', 'half past', 'night', '\n', '٣'];
  let seed = 7;
  const next = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  for (let i = 0; i < 5_000; i++) {
    const text = Array.from({ length: 1 + Math.floor(next() * 8) }, () => bits[Math.floor(next() * bits.length)]).join(' ');
    const got = readDue(text, SAID);
    assert.ok(got.choices.every((c) => Number.isSafeInteger(c)), text);
    if (got.sure) assert.ok(got.choices.length === 1 && got.choices[0] >= new Date(2026, 11, 27).getTime(), text);
  }
});

test('dates are read on the phone too, where matchAll gives its matches no named groups', () => {
  // Hermes leaves .groups out of a matchAll match (exec has it), which crashed the page of every item with a date in it.
  const real = String.prototype.matchAll;
  const texts = ['Confirm the order tomorrow', 'Send the date tonight', 'in 3 days', 'Book him for 9 January at 3 pm', 'by 05/01/2027', 'on Friday at 11', 'by the 30th', '5 to 9 January', 'January 5 or 6'];
  const said = new Date(2026, 11, 28, 12).getTime();
  const here = texts.map((t) => readDue(t, said));
  String.prototype.matchAll = function* (this: string, re: RegExp) {
    for (const m of real.call(this, re)) {
      delete m.groups;
      yield m;
    }
  } as typeof real;
  try {
    assert.deepEqual(texts.map((t) => readDue(t, said)), here);
  } finally {
    String.prototype.matchAll = real;
  }
  assert.ok(here.every((r) => r.choices.length > 0));
});
