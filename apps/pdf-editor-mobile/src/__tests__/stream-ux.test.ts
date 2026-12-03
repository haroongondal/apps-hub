import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { ADD_TODO, PROPOSE_TASK, validateExtras } from '../../../../packages/app-link-contract/src/index.ts';
import { DEPUTY_TASK } from '../nexus/action-links.ts';
import { askExamples, handAskWords, ideaLinks, takeAskWords, type ExampleSource } from '../nexus/stream-ux.ts';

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
  assert.doesNotMatch(receiver, /runAsk|send\(/);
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
  assert.doesNotMatch(fill, /runAsk|send\(/);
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
