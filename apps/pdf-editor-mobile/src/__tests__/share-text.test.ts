import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Answer, Minutes } from '@apps-hub/knowledge-core';

import { NAME_NUDGE } from '../nexus/about-you.ts';
import { answerText, minutesText, transcriptText } from '../nexus/share-text.ts';

const at = (startSec: number) => ({ segment: 0, startSec });

test('minutes come out as summary, decisions and action items with their times, in Urdu and English', () => {
  const m: Minutes = {
    summary: 'بجٹ پر بات ہوئی اور اگلے ماہ کا منصوبہ طے ہوا۔',
    decisions: [{ text: 'Move the launch to March', cites: [at(75), at(3725)] }],
    actions: [
      { text: 'رپورٹ بھیجیں', owner: 'Sara', due: 'Friday', cites: [at(12)] },
      { text: 'Book the room', owner: null, due: null, cites: [at(600)] },
    ],
  };
  assert.equal(
    minutesText('Team call', m),
    [
      'Minutes of Team call',
      '',
      'Summary',
      'بجٹ پر بات ہوئی اور اگلے ماہ کا منصوبہ طے ہوا۔',
      '',
      'Decisions',
      '- Move the launch to March (1:15, 1:02:05)',
      '',
      'Action items',
      '- رپورٹ بھیجیں (Sara · Friday · 0:12)',
      '- Book the room (10:00)',
    ].join('\n'),
  );
  assert.equal(minutesText('Quiet', { summary: 'Nothing was decided.', decisions: [], actions: [] }), 'Minutes of Quiet\n\nSummary\nNothing was decided.');
  assert.match(minutesText('Long', { summary: 'S', decisions: [], actions: [], missing: [{ startSec: 600, endSec: 1200 }] }), /\n\nNot in these minutes: 10:00 to 20:00$/);
});

test('a transcript keeps each line with its start time and skips empty ones', () => {
  const text = transcriptText('Voice note, 3 Nov 10:00', [
    { text: 'السلام علیکم، آج کی میٹنگ شروع کرتے ہیں', locator: { startSec: 0, endSec: 4 } },
    { text: '  ', locator: { startSec: 4, endSec: 5 } },
    { text: 'First item is the budget.', locator: { startSec: 65.7, endSec: 70 } },
    { text: 'No time here', locator: null },
  ]);
  assert.equal(text, ['Transcript of Voice note, 3 Nov 10:00', '', '[0:00] السلام علیکم، آج کی میٹنگ شروع کرتے ہیں', '[1:05] First item is the budget.', 'No time here'].join('\n'));
});

test('an answer carries its question and its sources\' titles, never the name nudge', () => {
  const answer: Answer = {
    text: `آپ کا ڈاکٹر سے وقت جمعہ کو ہے [1]. The bill is due on the 5th [2].\n\n${NAME_NUDGE}`,
    citations: [
      { n: 1, itemId: 'a', title: 'Clinic letter', kind: 'pdf', locator: { page: 2 }, text: 'secret page text', origin: null },
      { n: 2, itemId: 'b', title: 'Message from Bank', kind: 'note', locator: null, text: 'message body', origin: 'From Inflow message, 3 Nov' },
      { n: 3, itemId: 'c', title: 'Call', kind: 'audio', locator: { startSec: 62, endSec: 70 }, text: 't', origin: null },
    ],
  };
  const text = answerText('  when is my appointment? ', answer);
  assert.equal(
    text,
    [
      'when is my appointment?',
      '',
      'آپ کا ڈاکٹر سے وقت جمعہ کو ہے [1]. The bill is due on the 5th [2].',
      '',
      'Sources',
      '[1] Clinic letter, p. 2',
      '[2] From Inflow message, 3 Nov',
      '[3] Call, 1:02',
    ].join('\n'),
  );
  assert.ok(!text.includes(NAME_NUDGE));
  assert.ok(!text.includes('secret page text') && !text.includes('message body'), 'only titles of the sources, not their text');
  assert.equal(answerText('q', { text: 'Nothing in your library matches that yet.', citations: [] }), 'q\n\nNothing in your library matches that yet.');
});

test('Share and Copy carry the words of a formatted answer without its bold and heading marks', () => {
  const answer: Answer = { text: '## Bills\n- **Gas**: 3 Jan [1]\n- Dial *777#', citations: [] };
  assert.equal(answerText('Which bills?', answer), 'Which bills?\n\nBills\n- Gas: 3 Jan [1]\n- Dial *777#');
});
