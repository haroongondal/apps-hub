import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { AiError } from '@apps-hub/knowledge-core';

import { ADD_TODO, PROPOSE_TASK, validateExtras } from '../../../../packages/app-link-contract/src/index.ts';
import { DEPUTY_TASK } from '../nexus/action-links.ts';
import { askExamples, askOnceMore, fillIfBlank, handAskWords, ideaLinks, runCaught, takeAskWords, type ExampleSource } from '../nexus/stream-ux.ts';

const askChat = readFileSync(path.join(import.meta.dirname, '../nexus/ask-chat.tsx'), 'utf8');
const app = (file: string) => readFileSync(path.join(import.meta.dirname, '../../app', file), 'utf8');
const item = (kind: ExampleSource['kind'], title: string, extra: Partial<ExampleSource> = {}): ExampleSource => ({ kind, title, ready: true, keptOut: false, ...extra });

// N1
test('Ask examples come from the newest ready items, one per kind, at most three', () => {
  const q = askExamples([
    item('audio', 'Team call, 3 Nov'),
    item('audio', 'Older call'),
    item('pdf', 'Lease agreement.'),
    item('note', 'Holiday plans'),
    item('image', 'Whiteboard'),
  ]);
  assert.deepEqual(q, ['What did we decide in “Team call, 3 Nov”?', 'Summarise “Lease agreement”', 'What did I write about “Holiday plans”?']);
});

test('Ask examples never name a kept-out item or one Nexus has not finished reading', () => {
  assert.deepEqual(askExamples([item('pdf', 'Secret', { keptOut: true }), item('audio', 'Not yet', { ready: false })]), []);
  assert.deepEqual(askExamples([]), []);
  assert.deepEqual(askExamples([item('note', '   ')]), [], 'a blank title gives no chip');
});

test('a long or messy title is cleaned and cut inside the question', () => {
  const [q] = askExamples([item('pdf', `Report\n\twith ${'very '.repeat(30)}long title`)]);
  assert.ok(q.length <= 'Summarise “”'.length + 60, q);
  assert.doesNotMatch(q, /[\n\t]/);
});

// N3
test('Library hands its words to Ask once, cleaned, and never a blank question', () => {
  assert.equal(takeAskWords(), null);
  assert.equal(handAskWords('  electricity\nbill  '), true);
  assert.equal(takeAskWords(), 'electricity bill');
  assert.equal(takeAskWords(), null, 'taken only once');
  assert.equal(handAskWords('   '), false);
  assert.equal(takeAskWords(), null);
  handAskWords('x'.repeat(2000));
  assert.equal(takeAskWords()?.length, 500);
});

test('Stream takes the words in memory only: no link parameter can fill the question box', () => {
  const stream = app('(tabs)/index.tsx');
  assert.match(stream, /takeAskWords\(\)/);
  assert.doesNotMatch(stream, /useLocalSearchParams<\{[^}]*\bask\b/);
  // Filling the box never asks: the Ask path is still only send() from the button.
  const receiver = stream.slice(stream.indexOf('const words = takeAskWords()'), stream.indexOf('const words = takeAskWords()') + 300);
  assert.doesNotMatch(receiver, /chat\.|send\(/);
  const library = app('(tabs)/library.tsx');
  assert.match(library, /label="Ask Nexus instead"/);
  assert.match(library, /handAskWords\(query\)/);
});

// N1 and N2 wiring
test('Stream shows the example chips only in Ask mode, and they only fill the box', () => {
  const stream = app('(tabs)/index.tsx');
  assert.match(stream, /mode === 'ask' && examples\.length/);
  assert.match(stream, /onPress=\{\(\) => fill\(q\)\}/);
  const fill = stream.slice(stream.indexOf('const fill ='), stream.indexOf('const empty ='));
  assert.doesNotMatch(fill, /chat\.|send\(/);
});

test('the Stream composer has Scan a document, which starts the same scan as Library > Add', () => {
  const stream = app('(tabs)/index.tsx');
  assert.match(stream, /addActions\.find\(\(a\) => a\.key === 'scan'\)/);
  assert.match(stream, /label="Scan a document"/);
  assert.match(stream, /scanAction\.run\(\{ folderId: null/);
});

// N4
test('an idea on the owner’s own item builds the same extras the contract accepts', () => {
  const links = ideaLinks('Book the venue for the launch', 'Team call, 3 Nov', false);
  assert.ok(links);
  assert.deepEqual(links.inflow, { title: 'Book the venue for the launch', note: 'An idea from Team call, 3 Nov', source: 'Nexus' });
  assert.deepEqual(links.deputy, { task: DEPUTY_TASK, context: 'Book the venue for the launch' });
  const a = validateExtras(ADD_TODO, links.inflow as unknown as Record<string, unknown>);
  assert.equal(a.ok, true);
  const b = validateExtras(PROPOSE_TASK, links.deputy as unknown as Record<string, unknown>);
  assert.equal(b.ok, true);
  assert.equal(links.inflow && 'dueAt' in links.inflow, false, 'an idea has no due date');
});

test('an item read from another app never offers Add to Inflow or Do with Deputy', () => {
  assert.equal(ideaLinks('Pay Sara back', 'From Inflow message, 3 Nov', true), null);
  assert.equal(ideaLinks('   ', 'Mine', false), null);
  const screen = app('item.tsx');
  assert.match(screen, /ideaLinks\(idea\.text, item\.title, data\.source !== null\)/);
});

// Wave 28 review fixes
test('handed words and example chips fill only a blank box, never over typed text', () => {
  assert.equal(fillIfBlank('', 'electricity bill'), 'electricity bill');
  assert.equal(fillIfBlank('  \n ', 'electricity bill'), 'electricity bill', 'only spaces count as blank');
  assert.equal(fillIfBlank('Call the plumber about the leak', 'electricity bill'), null, 'an unsaved thought is kept');
  assert.equal(fillIfBlank('What did Sara say?', 'Summarise “Lease agreement”'), null, 'a typed question is kept');
  assert.equal(fillIfBlank('', null), null);
  assert.equal(fillIfBlank('', '   '), null);
});

test('Stream fills the box from Library or a chip only through fillIfBlank', () => {
  const stream = app('(tabs)/index.tsx');
  const start = stream.indexOf('const words = takeAskWords()');
  const receiver = stream.slice(start, stream.indexOf('}, []),', start));
  assert.match(receiver, /fillIfBlank\(/);
  assert.doesNotMatch(receiver, /setText\(words\)/, 'the handed words never overwrite the box directly');
  // The mode only changes when the words are actually put in the box, so a Capture thought never becomes a question.
  assert.ok(receiver.indexOf("setMode('ask')") > receiver.indexOf('fillIfBlank('), 'Ask mode only after the blank check');
  const fill = stream.slice(stream.indexOf('const fill ='), stream.indexOf('const empty ='));
  assert.match(fill, /fillIfBlank\(/);
  assert.doesNotMatch(fill, /setText\(question\)/);
  // The box text must be read fresh, not from a stale closure of the first render.
  assert.match(stream, /textRef\.current = text/);
});

test('runCaught reports a synchronous throw and a rejection alike', async () => {
  const seen: unknown[] = [];
  await runCaught(
    () => {
      throw new Error('storage full');
    },
    (err) => seen.push((err as Error).message),
  );
  await runCaught(() => Promise.reject(new Error('camera busy')), (err) => seen.push((err as Error).message));
  let ran = false;
  await runCaught(() => {
    ran = true;
  }, (err) => seen.push(err));
  assert.deepEqual(seen, ['storage full', 'camera busy']);
  assert.equal(ran, true);
  // The old shape let a synchronous throw escape before any catch was attached.
  const sync = () => {
    throw new Error('storage full');
  };
  assert.throws(() => void Promise.resolve(sync()).catch(() => undefined), /storage full/);
});

test('Scan a document in the Stream catches a synchronous throw from the scan action', () => {
  const stream = app('(tabs)/index.tsx');
  assert.doesNotMatch(stream, /Promise\.resolve\(scanAction\.run\(/);
  assert.match(stream, /runCaught\(\s*\(\) => scanAction\.run\(\{ folderId: null/);
});

// Phone check 2026-12-17: in Capture the note box sat beside six buttons and showed one word a line on a 1080-wide phone.
test('Capture puts the note box on its own full-width line, the buttons on the line under it', () => {
  const stream = app('(tabs)/index.tsx');
  assert.match(stream, /const wideBox = mode === 'capture' && !recording\.isRecording;/);
  assert.match(stream, /flexWrap: wideBox \? 'wrap' : 'nowrap'/);
  assert.match(stream, /accessibilityLabel=\{mode === 'capture' \? 'Note' : 'Question'\}\s*multiline[\s\S]{0,300}style=\{\{ flexShrink: 1, flexBasis: '100%',/);
});

// Phone check 2026-12-25: React Native keeps a live view's old flexBasis, so Capture's 100% stayed in Ask and the Ask button was off the screen.
test('the note box never switches flexBasis between Capture and Ask', () => {
  assert.doesNotMatch(app('(tabs)/index.tsx'), /flexBasis: wideBox/);
});

test('Ask tries once more by itself after a lost connection, and after nothing else', async () => {
  const run = async (...results: (string | AiError)[]) => {
    let calls = 0;
    const out = await askOnceMore(async () => {
      const r = results[calls++];
      if (r instanceof AiError) throw r;
      return r;
    }).catch((e: unknown) => e);
    return { calls, out };
  };
  const dropped = new AiError('dropped', 'The connection was lost.');
  assert.deepEqual(await run(dropped, 'answer'), { calls: 2, out: 'answer' });
  assert.deepEqual(await run(dropped, dropped, 'never'), { calls: 2, out: dropped });
  for (const kind of ['server', 'timeout', 'too_long', 'bad_request', 'auth', 'rate', 'offline', 'unanswered', 'bad_reply'] as const) {
    const err = new AiError(kind, 'x');
    assert.deepEqual(await run(err, 'never'), { calls: 1, out: err }, kind);
  }
});

// In a render the React Compiler may keep the first answer for as long as the screen lives.
test('the phone\'s connection is read each time a screen loads its data, never in a render', () => {
  for (const [file, line] of [['(tabs)/index.tsx', 'setOffline(phoneOffline());'], ['item.tsx', 'offline: phoneOffline(),']] as const) {
    const src = app(file);
    assert.ok(src.includes(line), file);
    assert.equal(src.match(/phoneOffline\(/g)?.length, 1, file);
  }
});

test('CV is a main tab, and Library > Add has no second way in', () => {
  const layout = app('(tabs)/_layout.tsx');
  assert.match(layout, /\{ key: 'cv', label: 'CV' \}/);
  assert.match(layout, /<Tabs\.Screen name="cv" \/>/);
  assert.match(app('(tabs)/cv.tsx'), /listCvs/);
  assert.doesNotMatch(app('_layout.tsx'), /cv\/index/);
  assert.doesNotMatch(readFileSync(path.join(import.meta.dirname, '../library/add-actions.ts'), 'utf8'), /Your CVs/);
});

// Text inside a document can tell the AI to write an address that carries private facts; one tap would send them.
test('an answer opens only addresses that stood in its sources', () => {
  assert.match(askChat, /<Markdown text=\{turn\.answer\.text\} openable=\{turn\.answer\.links\} \/>/);
  assert.equal([askChat, app('(tabs)/index.tsx')].join('').match(/<Markdown/g)?.length, 1);
});

test('deleting an idea that indexing has just replaced says so', () => {
  assert.match(app('item.tsx'), /if \(!\(await kn\.deleteIdea\(idea\)\)\) throw new Error\(IDEAS_CHANGED\);/);
});

test('Ask Nexus is one chat: earlier turns go along, it is emptied only after a question, and a wait blocks a second one', () => {
  assert.match(askChat, /kn\.ask\(question, \{ \.\.\.ctx, earlier \}\)/);
  assert.match(askChat, /confirmAction\(\{\s*title: 'Start a new chat\?',\s*message: 'The questions and answers here are deleted from this phone\. Your library stays as it is\.',/);
  assert.match(askChat, /await removalsDone\(\);/, 'an item being deleted takes its answers along before the chat is read');
  const stream = app('(tabs)/index.tsx');
  const send = stream.slice(stream.indexOf('const send ='), stream.indexOf('const toggleRecording ='));
  const wait = send.indexOf('if (chat.waiting) return;');
  assert.ok(wait > 0 && wait < send.indexOf('chat.ask(value)') && !/mode === 'ask'[^;]*setText/.test(send.slice(0, wait)), 'the typed question stays in the box while an answer is on its way');
  assert.match(app('cv/[id].tsx'), /forgetCv\(cv\.id\)/);
});

test('questions wait on What Nexus knows and as one quiet line in Ask: no pop-up and no notification', () => {
  const page = app('memory.tsx');
  assert.match(page, /questions\.length \? <QuestionCard key=\{questions\[0\]\.key\}/, 'one at a time');
  for (const label of ['Skip', 'Stop asking']) assert.ok(page.includes(`label="${label}"`), label);
  assert.match(askChat, /questions === 1 \? 'Nexus has a question for you' : `Nexus has \$\{questions\} questions for you`/);
  for (const src of [askChat, page]) assert.doesNotMatch(src, /[Nn]otifications?\b.*schedule|Alert\.alert\([^)]*question/i);
});

test('many answers that went with a deleted item read as one line instead of a gap', () => {
  assert.match(app('(tabs)/index.tsx'), /foldGone\(chat\.turns\)/);
  assert.match(askChat, /\$\{lost\} answers in a row used something you deleted, changed or took out of Nexus, or followed one that did, so they are gone\./);
});
