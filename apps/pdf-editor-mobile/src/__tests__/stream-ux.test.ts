import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { test } from 'node:test';

import { AiError } from '@apps-hub/knowledge-core';

import { ADD_TODO, PROPOSE_TASK, validateExtras } from '../../../../packages/app-link-contract/src/index.ts';
import { DEPUTY_TASK } from '../nexus/action-links.ts';
import { askExamples, askOnceMore, bringQuestion, fillIfBlank, handAskWords, ideaLinks, runCaught, StreamPlace, takeAskWords, takeBeside, type Box, type ExampleSource } from '../nexus/stream-ux.ts';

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
  // Only the question's own draft is read and written, and as it is now, not as it was in the first render.
  assert.match(receiver, /setBox\(\(was\) => \(\{ \.\.\.was, ask: fillIfBlank\(was\.ask, words\) \?\? was\.ask, mode: 'ask' \}\)\)/);
  const fill = stream.slice(stream.indexOf('const fill ='), stream.indexOf('const empty ='));
  assert.match(fill, /write\('ask', \(now\) => fillIfBlank\(now, question\) \?\? now\)/);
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
  assert.match(askChat, /kn\.ask\(question, \{ \.\.\.ctx, earlier, withHealth \}\)/);
  assert.match(askChat, /turn\.answer\?\.leftOut \?[\s\S]{0,300}Sent without the health part of this chat\.[\s\S]{0,120}label="Include it"[\s\S]{0,80}onRetry\(turn\.id, true\)/);
  assert.match(askChat, /confirmAction\(\{\s*title: 'Start a new chat\?',\s*message: 'The questions and answers here are deleted from this phone\. Your library stays as it is\.',/);
  assert.match(askChat, /await removalsDone\(\);/, 'an item being deleted takes its answers along before the chat is read');
  const stream = app('(tabs)/index.tsx');
  const send = stream.slice(stream.indexOf('const send ='), stream.indexOf('const toggleRecording ='));
  const wait = send.indexOf('if (chat.waiting) return;');
  assert.ok(wait > 0 && wait < send.indexOf('chat.ask(value)') && !/write\('ask'/.test(send.slice(0, wait)), 'the typed question stays in the box while an answer is on its way');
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

test('looking for facts can be stopped on its page, and the number waiting comes from the database', () => {
  const page = app('memory.tsx');
  assert.match(page, /kn\.factsWaiting\(\)/);
  assert.match(page, /label="Stop"[^\n]*act\('Could not stop', stop\)/);
  assert.match(page, /const stop = async \(\) => \(await openKnowledge\(\)\)\.stopFacts\(\)/);
  assert.doesNotMatch(page, /setStarted/, 'nothing is remembered by the page alone');
});

test('typing redraws neither the answers nor the memories', () => {
  assert.match(askChat, /export const TurnView = memo\(/);
  const stream = app('(tabs)/index.tsx');
  assert.match(stream, /<TurnView turn=\{row\} onRetry=\{chat\.retry\} \/>/, 'the same function every time');
  const page = app('memory.tsx');
  assert.ok(page.indexOf('const [draft, setDraft]') < page.indexOf('export default function MemoryScreen'), 'the draft lives in its own part');
});

// The Jarvis button (docs/handoffs/ai-hub.md)
test('Stream has the Jarvis button in its header, on Android alone, and not while Nexus records: Jarvis would take the microphone', () => {
  const stream = app('(tabs)/index.tsx');
  const header = stream.slice(stream.indexOf('<Header\n'), stream.indexOf('<HubNotice'));
  assert.match(header, /\{jarvisLink && !recording\.isRecording && meeting !== 'recording' \? <JarvisButton jarvis=\{jarvisLink\} \/> : null\}/);
  assert.match(stream, /import \{ jarvisLink \} from '\.\.\/\.\.\/src\/nexus\/hub-binding';/);
  const binding = (f: string) => readFileSync(path.join(import.meta.dirname, '../nexus', f), 'utf8');
  assert.match(binding('hub-binding.ts'), /export const jarvisLink: JarvisOpener \| null = null;/);
  assert.match(binding('hub-binding.android.ts'), /export \{ jarvisLink \} from 'ai-hub-client';/);
});

// ASK_NEXUS: a question Jarvis hands over
const Q = 'What does my lease say about pets?';

const EMPTY: Box = { capture: '', ask: '', mode: 'capture', beside: [] };

test('a note and a question have a draft each: neither ends up in the other', () => {
  const stream = app('(tabs)/index.tsx');
  assert.match(stream, /const text = box\[mode\];/);
  assert.match(stream, /value=\{text\}\s*onChangeText=\{\(words\) => write\(mode, \(\) => words\)\}/);
  const send = stream.slice(stream.indexOf('const send ='), stream.indexOf('const toggleRecording ='));
  // What could not be saved or asked goes back to its own draft, also when the owner has changed the mode since.
  assert.match(send, /write\('capture', \(\) => value\);[^\n]*\n\s*throw err;/);
  assert.match(send, /const back = \(\) => write\('ask', \(now\) => fillIfBlank\(now, value\) \?\? now\);/);
});

test("Jarvis's question goes into Ask, beside a question that is typed there, and leaves the note alone", () => {
  assert.deepEqual(bringQuestion({ ...EMPTY, ask: ' ' }, Q), { ...EMPTY, ask: Q, mode: 'ask' });
  assert.deepEqual(bringQuestion({ ...EMPTY, capture: 'Call the plumber' }, Q), { capture: 'Call the plumber', ask: Q, mode: 'ask', beside: [] });
  const typed: Box = { ...EMPTY, ask: 'When did I call Sara?' };
  const waits = bringQuestion(typed, Q);
  assert.deepEqual(waits, { ...typed, mode: 'ask', beside: [{ words: Q, jarvis: true }] });
  assert.deepEqual(bringQuestion(waits, 'Newer?').beside.map((b) => b.words), ['Newer?'], 'one question waits at a time');
  assert.deepEqual(bringQuestion({ ...EMPTY, ask: Q }, Q).beside, [], 'the same question twice is one');
  assert.deepEqual(bringQuestion({ ...typed, beside: [{ words: Q, jarvis: false }] }, Q).beside, [{ words: Q, jarvis: true }], 'also when it was kept from the box before');
  assert.deepEqual(takeBeside({ ...EMPTY, ask: Q, beside: [{ words: 'a', jarvis: false }, { words: Q, jarvis: false }] }, 0).beside.map((b) => b.words), [Q]);
});

test('taking the question never loses the one that was typed: the two change places, as often as the owner likes', () => {
  const typed: Box = { ...EMPTY, capture: 'Call the plumber', ask: 'When did I call Sara?', mode: 'ask' };
  const taken = takeBeside(bringQuestion(typed, Q), 0);
  assert.deepEqual(taken, { ...typed, ask: Q, beside: [{ words: 'When did I call Sara?', jarvis: false }] });
  assert.deepEqual(takeBeside({ ...taken, ask: '' }, 0), typed, 'asked, then the first one comes back');
  assert.deepEqual(takeBeside(taken, 0), { ...typed, beside: [{ words: Q, jarvis: false }] });
  assert.equal(takeBeside({ ...taken, mode: 'capture' }, 0).mode, 'ask', 'the notice shows in Capture too');
  const again = bringQuestion(taken, 'Newer?');
  assert.deepEqual(again.beside.map((b) => b.words), ['When did I call Sara?', 'Newer?'], 'a new question never pushes out the kept one');
  assert.deepEqual(takeBeside(taken, 5), taken);
});

test('Stream takes the question from memory when the link comes, and only fills the box: the owner taps Ask', () => {
  const stream = app('(tabs)/index.tsx');
  const effect = stream.match(/useEffect\(\(\) => \{\n\s+if \(!capture\) return;[\s\S]*?\}, \[capture\]\);/)?.[0] ?? '';
  assert.match(effect, /if \(capture === 'jarvis'\) takeJarvisQuestion\(\);/);
  assert.match(stream, /const question = NexusLinks\?\.takeQuestion\(\);\s*if \(question\) setBox\(\(was\) => bringQuestion\(was, question\)\);/);
  // The owner stayed in the editor when the link came: the question waits until Stream is in front again.
  const focus = stream.slice(stream.indexOf('const words = takeAskWords()') - 80, stream.indexOf('const guard ='));
  assert.match(focus, /useFocusEffect\(\s*useCallback\(\(\) => \{[\s\S]*takeJarvisQuestion\(\);\s*\}, \[\]\)/);
  assert.doesNotMatch(effect, /chat\.|send\(/);
  assert.match(stream, /onPress=\{\(\) => setBox\(\(was\) => takeBeside\(was, i\)\)\}/);
});

// Phone check 2026-12-30: with the header stuck to the top of a chat, a tap on Capture did nothing, 6 of 6 times. React Native 0.81 moves a sticky header by a
// native animation whose place never reaches JavaScript: a value driven natively no longer calls the listeners of what is computed from it, and the header
// waits on such a listener. A press checks the finger against that place at the first move, so the button counts as left behind and the press is dropped.
// The same value starts at 0 on a list that is scrolled already, which cut off the title. The clipping that opened Ask blank came from sticky headers too.
test('the switch back to Capture stands above the chat, not in it as a sticky header, and stays in reach however tall the header is', () => {
  const stream = app('(tabs)/index.tsx');
  assert.doesNotMatch(stream, /stickyHeaderIndices/);
  // It scrolls by itself when a long notice, large text or the keyboard leaves no room, so the box under the chat stays on the screen. "handled": the first tap counts with the keyboard open.
  assert.match(stream, /\{mode === 'ask' \? \(\s*<ScrollView keyboardShouldPersistTaps="handled" style=\{\{ flexGrow: 0 \}\}[^>]*>\s*\{header\}\s*<\/ScrollView>\s*\) : null\}\s*<FlatList</);
  const list = stream.slice(stream.indexOf('<FlatList<'), stream.indexOf('{busy ||'));
  assert.match(list, /\n\s*style=\{\{ flex: 1 \}\}\n/, 'the chat gives way before the header does');
  assert.match(list, /ListHeaderComponent=\{mode === 'capture' \? header : null\}/);
  const header = stream.slice(stream.indexOf('const header ='), stream.indexOf('<Screen>'));
  for (const part of ['<Header\n', '<HubNotice', 'Recording a meeting', 'beside.map(', '<Segmented<Mode>']) assert.ok(header.includes(part), part);
  assert.match(list, /\n\s*removeClippedSubviews=\{false\}\n/);
  // While React Native does this, no list may hold its buttons in a sticky header.
  const rn = (file: string) => readFileSync(createRequire(import.meta.url).resolve(`react-native/Libraries/${file}`), 'utf8');
  assert.match(rn('Animated/nodes/AnimatedWithChildren.js'), /super\.__callListeners\(value\);\s*if \(!this\.__isNative\) \{\s*const children/);
  assert.match(rn('Components/ScrollView/ScrollViewStickyHeader.js'), /newAnimatedTranslateY\.addListener\(\s*animatedValueListener/);
});

test('Ask stays at its newest turn when the header above it comes or grows, which makes the list shorter and not its content', () => {
  const follow = askChat.slice(askChat.indexOf('export function useFollow'), askChat.indexOf('export function LostTurnsView'));
  assert.match(follow, /onLayout: \(\) => \{\s*if \(active && follow\.current\) list\.current\?\.scrollToEnd\(\{ animated: false \}\);/);
});

test('Capture is where the owner left it after a look at Ask, which shares its list', () => {
  const place = new StreamPlace();
  assert.equal(place.back(), null, 'nothing to go back to when the app opens');
  place.scrolled(840);
  place.leave();
  place.scrolled(3000); // Ask goes to its newest answer
  assert.equal(place.back(), 840);
  assert.equal(place.back(), 840, 'asked for twice: the cards are laid out only after the mode has changed');
  place.settle();
  assert.equal(place.back(), null, 'a new card does not move the list again');
  place.scrolled(100);
  place.leave();
  assert.equal(place.back(), 100);
  const follow = askChat.slice(askChat.indexOf('export function useFollow'), askChat.indexOf('export function LostTurnsView'));
  assert.match(follow, /if \(active\) place\.current\.leave\(\);\s*else goBack\(\);/);
  assert.match(follow, /if \(!active\) \{\s*goBack\(\);\s*place\.current\.settle\(\);\s*\} else if \(follow\.current\)/);
  assert.match(follow, /if \(!active\) place\.current\.settle\(\);/, 'scrolling in Ask does not lose the place in Capture');
  assert.match(follow, /if \(!active\) place\.current\.scrolled\(e\.nativeEvent\.contentOffset\.y\);/);
});

test("a note's title is its whole first line, so on its page it takes two lines at most; the note under it shows all of it", () => {
  assert.match(app('item.tsx'), /<Text variant="display" accessibilityRole="header" numberOfLines=\{item\.kind === 'note' && !data\.source \? 2 : undefined\}>\s*\{item\.title\}/);
});
