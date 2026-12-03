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

// W25 review 1: ids restarted from the list on every mount, so after a lock Q2 got Q1's id and Q1's late answer landed under Q2.
test('an answer to a question asked before a lock never shows after unlock, and ids never repeat', async () => {
  const { createAskSessions, endAskSession, nextAskId, sessionSetter } = await import('../ask.ts');
  const sessions = createAskSessions();
  let list: ReturnType<typeof addAsked> = [];
  const setAsked = (f: (a: typeof list) => typeof list) => {
    list = f(list);
  };
  // Q1 asked, its call still running.
  const id1 = nextAskId(sessions);
  const settle1 = sessionSetter(sessions, setAsked);
  setAsked((a) => addAsked(a, 'Q1', id1));
  // Inflow locks: App ends the session and clears the list. The screen remounts after unlock.
  endAskSession(sessions);
  list = [];
  const id2 = nextAskId(sessions);
  const settle2 = sessionSetter(sessions, setAsked);
  setAsked((a) => addAsked(a, 'Q2', id2));
  assert.notEqual(id2, id1);
  // Q1's call returns now: dropped.
  settle1((a) => settleAsked(a, id1, { answer: 'Q1 answer', basis: 'b' }));
  assert.deepEqual(list.map((a) => [a.question, a.answer]), [['Q2', null]]);
  // Q2 fails: no stale answer stays under it.
  settle2((a) => settleAsked(a, id2, { error: 'The AI took too long to answer. Try again.' }));
  assert.equal(list[0].answer, null);
  assert.equal(list[0].error, 'The AI took too long to answer. Try again.');
});

test('an error replaces an earlier answer for the same question', () => {
  let s = settleAsked(addAsked([], 'Q', 7), 7, { answer: 'old', basis: 'b' });
  s = settleAsked(s, 7, { error: 'failed' });
  assert.deepEqual([s[0].answer, s[0].basis, s[0].error], [null, null, 'failed']);
});

test('the question counter lives in Root and is never derived from the shown list', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const screen = fs.readFileSync(path.join(import.meta.dirname, '../AskScreen.tsx'), 'utf8');
  const app = fs.readFileSync(path.join(import.meta.dirname, '../../App.tsx'), 'utf8');
  assert.doesNotMatch(screen, /asked\.reduce/);
  assert.match(screen, /const id = nextAskId\(sessions\);/);
  assert.doesNotMatch(screen.slice(screen.indexOf('InflowCore.ask(q)')), /setAsked\(/, 'answers go through the session setter only');
  assert.match(app, /const askSessions = useRef\(createAskSessions\(\)\)\.current;/);
  assert.match(app, /endAskSession\(askSessions\);\n\s+setAsked\(\[\]\);/);
});
