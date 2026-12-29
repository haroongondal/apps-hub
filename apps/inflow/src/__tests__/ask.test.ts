import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { ASK_EXAMPLES, CHAT_NOTE, isWaiting, newChatConfirm, TURN_ON_AI } from '../ask.ts';
import { AI_OFF_ASK } from '../aiHub.ts';
import { addressToOpen, linkLabel, parseMarkdown } from '../../../../packages/ui/src/markdown.ts';

const read = (f: string) => readFileSync(join(import.meta.dirname, '..', f), 'utf8');

test('Ask AI offers four example questions and a way to turn AI on', () => {
  assert.equal(ASK_EXAMPLES.length, 4);
  for (const q of ASK_EXAMPLES) assert.match(q, /^[A-Z][^?]*\?$/);
  assert.equal(TURN_ON_AI, 'Turn on AI');
  assert.equal(AI_OFF_ASK, 'AI is off, so Ask AI cannot answer. Turn it on in Settings, under Use AI.');
});

test('a question waits until it has an answer or an error', () => {
  const t = { id: 1, question: 'Q', answer: null, error: null, from: 0, to: 0, items: 0, txns: 0 };
  assert.equal(isWaiting(t), true);
  assert.equal(isWaiting({ ...t, answer: 'A' }), false);
  assert.equal(isWaiting({ ...t, error: 'E' }), false);
});

test('the note under the chat says it is not saved, when it goes, and what is sent again', () => {
  assert.match(CHAT_NOTE, /not saved/);
  assert.match(CHAT_NOTE, /start a new chat or close Inflow/);
  assert.match(CHAT_NOTE, /earlier questions and answers go to the AI again/);
  assert.match(CHAT_NOTE, /Totals Inflow adds up itself stay on the phone/);
});

test('New chat says what goes before it goes', () => {
  assert.deepEqual(newChatConfirm(1), { title: 'Start a new chat?', message: 'Inflow forgets the question in this one and its answer. This can’t be undone.', confirmLabel: 'New chat' });
  assert.match(newChatConfirm(4).message, /^Inflow forgets the 4 questions in this one and their answers\./);
  assert.match(read('AskScreen.tsx'), /confirmAction\(\{ title: c\.title, message: c\.message, confirmLabel: c\.confirmLabel, onConfirm: startNew \}\)/);
});

// The owner's rule of 2026-12-29: the chat outlives a lock, in the native side's memory only (AskChatTest.kt), and while Inflow is locked no turn can be read from here.
test('no turn of the chat is kept outside the Ask screen, which a lock takes away', () => {
  const app = read('../App.tsx');
  assert.doesNotMatch(app, /setAsked|AskTurn|\baskChat\(/);
  assert.match(app, /<AskScreen onTurnOnAi=/);
  const holders = readdirSync(join(import.meta.dirname, '..')).filter((f) => /\.tsx?$/.test(f) && /InflowCore\.askChat\(/.test(read(f)));
  assert.deepEqual(holders, ['AskScreen.tsx']);
  assert.doesNotMatch(read('AskScreen.tsx') + read('ask.ts'), /^(?:let|var|const) \w+(?:: [^=]+)? = (?:\[\]|new |\{\})/m, 'nothing at module level outlives the screen');
  // The answer is read from the chat, never from the call that asked.
  assert.match(read('AskScreen.tsx'), /InflowCore\.ask\(q\)\s*\.catch\(\(\) => setError\(ASK_FAILED\)\)\s*\.finally\(/);
});

// A message can carry a link that lies about where it goes, and an answer can repeat it: it is read, never tapped.
test('no link in an Ask answer can be opened, and each one shows its address', () => {
  const screen = read('AskScreen.tsx');
  assert.equal(screen.match(/<Markdown /g)?.length, 1, 'one place draws an answer');
  assert.match(screen, /return <Markdown text=\{text\} \/>;/);
  assert.doesNotMatch(screen, /openable|Linking/);
  const answer = 'See [your bank](https://bank.example/login), https://pay.example/a?b=1 and **[this](http://other.example)**.\n\n| Site |\n|---|\n| [shop](https://shop.example) |\n\n- ![photo](https://pic.example/x.png)';
  const spans = parseMarkdown(answer).flatMap((b) => ('spans' in b ? b.spans : b.kind === 'table' ? [...b.head, ...b.rows.flat()].flat() : []));
  const links = spans.filter((s) => s.link !== undefined);
  assert.equal(links.length, 5);
  for (const s of links) {
    assert.equal(addressToOpen(s), null, s.link);
    assert.ok(linkLabel(s).includes(s.link!), s.link);
  }
});

test('every lock closes the chat before the lock screen shows, and so does a fresh start', () => {
  const app = read('../App.tsx');
  assert.match(app, /const lock = useCallback\(\(\) => \{\s*try \{\s*InflowCore\.lockAskChat\(\);/);
  assert.match(app, /useEffect\(lock, \[lock\]\);/);
  assert.equal(app.match(/setLocked\(true\)/g)?.length, 1, 'only lock() locks');
  assert.equal(app.match(/\block\(\);/g)?.length, 2, 'on the way out, and on coming back too late');
});

test('the chat reads from top to bottom with the question box under it', () => {
  const screen = read('AskScreen.tsx');
  assert.ok(screen.indexOf('turns.map(') > 0 && screen.indexOf('turns.map(') < screen.indexOf('label="Your question"'));
  assert.match(screen, /turns\.length > 0 && <Button label="New chat"/);
});
