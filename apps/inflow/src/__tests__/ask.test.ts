import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addAsked, ASK_EXAMPLES, MAX_ASKED, settleAsked, TURN_ON_AI } from '../ask.ts';
import { AI_OFF_ASK } from '../aiHub.ts';

test('Ask AI offers four example questions and a way to turn AI on', () => {
  assert.equal(ASK_EXAMPLES.length, 4);
  for (const q of ASK_EXAMPLES) assert.match(q, /^[A-Z][^?]*\?$/);
  assert.equal(TURN_ON_AI, 'Turn on AI');
  assert.equal(AI_OFF_ASK, 'AI is off, so Ask AI cannot answer. Turn it on in Settings, under Use AI.');
});

test('earlier questions and answers stay on screen; a new one goes on top', () => {
  let s = addAsked([], 'What bills are due this week?', 1);
  s = settleAsked(s, 1, { answer: 'K-Electric on Friday.', basis: 'From 12 messages.' });
  s = addAsked(s, 'Who messaged me?', 2);
  assert.deepEqual(s.map((a) => a.question), ['Who messaged me?', 'What bills are due this week?']);
  assert.equal(s[1].answer, 'K-Electric on Friday.');
  assert.equal(s[0].answer, null);
  s = settleAsked(s, 2, { error: 'The AI took too long to answer. Try again.' });
  assert.equal(s[0].error, 'The AI took too long to answer. Try again.');
  assert.equal(s[1].error, null, 'only the question asked is touched');
  for (let i = 3; i < 40; i++) s = addAsked(s, `q${i}`, i);
  assert.equal(s.length, MAX_ASKED);
  assert.equal(s[0].question, 'q39');
});
