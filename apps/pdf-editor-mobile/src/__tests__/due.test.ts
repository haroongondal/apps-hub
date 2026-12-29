import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import type { MinutesAction } from '@apps-hub/knowledge-core';

import { actionDue, actionDetail, dayText, dueAfterEdit, noteDates, saidAt } from '../nexus/due.ts';
import { captureTitle, madeHere } from '../nexus/labels.ts';
import { dueFor, dueText } from '../nexus/today.ts';

process.env.TZ = 'Asia/Karachi';

// Sunday 27 December 2026, 17:00
const SAID = new Date(2026, 11, 27, 17, 0).getTime();
const DAY = 86_400_000;
const allDay = (y: number, m: number, d: number) => new Date(y, m - 1, d + 1).getTime() - 1;
const at = (y: number, m: number, d: number, h: number, min = 0) => new Date(y, m - 1, d, h, min).getTime();
const action = (text: string, due: string | null): MinutesAction => ({ text, owner: null, due, cites: [{ segment: 1, startSec: 60 }] });

test('the tasks of the sample meeting get their real due dates', () => {
  const dues = [
    action('Fix the discount code bug', 'by Wednesday the thirtieth of December'),
    action('Confirm the order with the supplier', 'tomorrow'),
    action('Send the new launch date to the marketing team', 'tonight'),
    action('Book the photographer', 'the ninth of January at three in the afternoon'),
    action('Book the photographer for 9 January at 3 pm', null),
    action('Book the photographer for 9 January at 3 pm', '9 January'),
    action('Think about the logo', null),
  ].map((a) => actionDue(a, SAID, true));
  assert.deepEqual(dues, [
    { dueAt: allDay(2026, 12, 30), ask: null },
    { dueAt: allDay(2026, 12, 28), ask: null },
    { dueAt: allDay(2026, 12, 27), ask: null },
    { dueAt: at(2027, 1, 9, 15), ask: null },
    { dueAt: at(2027, 1, 9, 15), ask: null },
    { dueAt: at(2027, 1, 9, 15), ask: null }, // the time is only in the task itself
    { dueAt: null, ask: null },
  ]);
});

test('a due date nobody can be sure of is asked about, with what it could be', () => {
  assert.deepEqual(actionDue(action('Call the bank', 'next week'), SAID, true), { dueAt: null, ask: [] });
  assert.deepEqual(actionDue(action('Call the bank', 'tomorrow'), SAID, false), { dueAt: null, ask: [allDay(2026, 12, 28)] }, 'a recording from another app');
  assert.deepEqual(actionDue(action('Move the launch from 5 January to 12 January', null), SAID, true), { dueAt: null, ask: null }, 'dates inside a task are not its due date');
});

test('a line of a recording was said before the recording was saved', () => {
  const segments = [{ text: 'a', locator: { startSec: 0, endSec: 60 } }, { text: 'b', locator: { startSec: 60, endSec: 1800 } }];
  assert.equal(saidAt(SAID, segments, 60), SAID - 1740_000);
  assert.equal(saidAt(SAID, [{ text: 'a', locator: null }], 60), SAID);
});

test('an action line shows the date it will get, and the words it came from', () => {
  const a: MinutesAction = { text: 't', owner: 'Sara', due: 'by Wednesday', cites: [{ segment: 1, startSec: 24 }] };
  assert.equal(actionDetail(a, allDay(2026, 12, 30), SAID), 'Sara · Due Wed 30 Dec, said “by Wednesday” · 0:24');
  assert.equal(actionDetail(a, null, SAID), 'Sara · by Wednesday · 0:24');
  assert.equal(actionDetail({ ...a, owner: null, due: null }, at(2027, 1, 9, 15), SAID), 'Due Sat 9 Jan 2027 at 15:00 · 0:24');
});

test('a due date shows its time, and its year when that is another one', () => {
  assert.equal(dueText(at(2026, 12, 27, 21, 5), SAID), 'Due today at 21:05');
  assert.equal(dueText(at(2026, 12, 28, 9), SAID), 'Due tomorrow at 09:00');
  assert.equal(dueText(allDay(2027, 1, 9), SAID), 'Due Sat 9 Jan 2027');
});

test('a deadline typed in a note becomes its due date, and follows its words', () => {
  const friday = allDay(2027, 1, 1);
  const edit = (before: string, after: string, o: Partial<Parameters<typeof dueAfterEdit>[2]> = {}) => dueAfterEdit(before, after, { due: null, byWords: false, now: SAID, dayKnown: true, ...o });
  const fromWords = { due: friday, byWords: true };
  assert.equal(edit('', 'Pay the bill before 5 January'), allDay(2027, 1, 4));
  assert.equal(edit('', 'Met Ali on 3 January'), undefined, 'a date that is no deadline is only offered');
  assert.equal(edit('Pay it by Friday', 'Pay it by Friday at 11 am', fromWords), at(2027, 1, 1, 11));
  assert.equal(edit('Pay it by Friday', 'Pay it by Friday, please', fromWords), undefined, 'other words changed');
  assert.equal(edit('Pay it by Friday', 'Pay it', fromWords), null, 'the deadline is gone from the note');
  assert.equal(edit('Pay it by Friday', 'Pay it after Friday', fromWords), null, 'no longer one sure date: the note asks');
  assert.equal(edit('Pay it by Friday', 'Pay it by Friday, please'), undefined, 'cleared by the owner: it stays cleared');

  // The next day the note holds words of two days, so the old date goes and the new one is a question.
  const monday = { ...fromWords, now: SAID + DAY, dayKnown: false };
  assert.equal(edit('Pay it by Friday', 'Pay it by Monday', monday), null);
  assert.deepEqual(noteDates('Pay it by Wednesday', null, SAID + DAY), { offer: [allDay(2026, 12, 30)], sure: null });
  assert.equal(edit('Pay it by Friday', 'Pay it by 9 January 2027', monday), allDay(2027, 1, 9));
  assert.equal(edit('Pay it by Friday', 'Pay it', monday), null);
  assert.equal(edit('Pay it by Friday', 'Pay it by Friday. Thanks', monday), undefined);
  // On the Friday itself "by Friday" could be two days; taking it out still clears the date.
  assert.equal(edit('Pay it by Friday', 'Pay it', { ...monday, now: friday - 3_600_000 }), null);
});

test('a due date picked by hand never changes with the words', () => {
  const picked = { due: dueFor('today', SAID), byWords: false, now: SAID, dayKnown: true };
  for (const after of ['Pay it by Monday', 'Pay it', 'Pay it by 9 January 2027']) assert.equal(dueAfterEdit('Pay it by Friday', after, picked), undefined, after);
  const read = (file: string) => readFileSync(join(import.meta.dirname, '..', '..', file), 'utf8');
  assert.match(read('src/nexus/capture.ts'), /setDue\(itemId, due, true\)/);
  assert.match(read('app/item.tsx'), /\.setDue\(item\.id, dueAt\);/);
});

test('a note offers the dates in it that the buttons do not already offer', () => {
  const now = SAID;
  assert.deepEqual(noteDates('Met Ali on 6 January', now, now), { offer: [allDay(2027, 1, 6)], sure: allDay(2027, 1, 6) });
  assert.deepEqual(noteDates('call tomorrow', now, now), { offer: [], sure: allDay(2026, 12, 28) });
  assert.equal(noteDates('call on Friday', at(2026, 12, 20, 9), now).sure, null, 'it has passed');
  assert.deepEqual(noteDates('1 January, 2 January, 3 January, 4 January', now, now).offer, [], 'a list of dates is not a due date');
});

test('a note whose day is not known never has a sure date but one with its year', () => {
  assert.equal(noteDates('Pay the rent tomorrow', null, SAID).sure, null);
  assert.deepEqual(noteDates('Pay the rent before 6 January', null, SAID), { offer: [allDay(2027, 1, 5)], sure: null });
  assert.equal(noteDates('Lease ends 5 January 2027', null, SAID).sure, allDay(2027, 1, 5));
  assert.equal(dueAfterEdit('Pay the rent', 'Pay the rent by tomorrow', { due: null, byWords: false, now: SAID, dayKnown: false }), undefined);
  assert.equal(dueAfterEdit('Lease', 'Lease, sign by 5 January 2027', { due: null, byWords: false, now: SAID, dayKnown: false }), allDay(2027, 1, 5));
});

test('only what was typed or recorded in Nexus has a known day; shared text, imports without a date and older items have none', () => {
  const read = (file: string) => readFileSync(join(import.meta.dirname, '..', '..', file), 'utf8');
  const capture = read('src/nexus/capture.ts');
  assert.match(capture, /addNote\(text, 'me', Date\.now\(\)\)/);
  assert.match(capture, /addSharedAudio[\s\S]{0,160}setWritten\(id, null\)/);
  assert.match(read('src/nexus/share-inbox.ts'), /addNote\(text, 'shared'\)/);
  assert.match(read('src/nexus/import-settings.tsx'), /addNote\(text, null, parsed\.written\?\.get\(text\) \?\? null\)/);
  assert.doesNotMatch(read('app/item.tsx'), /noteDates\([^)]*createdAt/);
});

test('recordings made before the day was kept are known by the name Nexus gave them', () => {
  assert.equal(madeHere(captureTitle('audio', new Date(SAID))), true);
  assert.equal(madeHere(captureTitle('meeting', new Date(SAID))), true);
  for (const title of ['PTT-20261220-WA0003', 'Meeting with Ali', 'Voice note', 'Photo, 18 Nov 09:05']) assert.equal(madeHere(title), false, title);
});

test('a date on a button reads without "Due"', () => {
  assert.equal(dayText(at(2027, 1, 9, 15), SAID), 'Sat 9 Jan 2027 at 15:00');
  assert.equal(dayText(allDay(2026, 12, 27), SAID), 'Today');
});

test('only a thought typed in Nexus sets a due date by itself: shared and imported text may be old', () => {
  const read = (file: string) => readFileSync(join(import.meta.dirname, '..', '..', file), 'utf8');
  assert.match(read('app/(tabs)/index.tsx'), /captureNote\(value\)/);
  for (const file of ['src/nexus/share-inbox.ts', 'src/nexus/import-settings.tsx']) assert.doesNotMatch(read(file), /captureNote/, file);
});
