import assert from 'node:assert/strict';
import { test } from 'node:test';

import * as copy from '../nexus/consent-copy.ts';

// AI hub sends chat to Groq, or to Gemini when Groq has no working key; the owner must be told both.
const CHAT_TEXTS = {
  MINUTES_REPLACE: copy.MINUTES_REPLACE,
  MINUTES_FOOTER: copy.MINUTES_FOOTER,
  MINUTES_HINT: copy.MINUTES_HINT,
  SETTINGS_LEAVES: copy.SETTINGS_LEAVES,
  ASK_KEEPS: copy.ASK_KEEPS,
  MEMORY_LEAVES: copy.MEMORY_LEAVES,
  READ_FOR_FACTS: copy.readForFacts(12, 30),
  RECEIPT_START: copy.RECEIPT_START,
  SCAN_SEARCHABLE: copy.SCAN_SEARCHABLE,
  CV_NEW_HINT: copy.CV_NEW_HINT,
  CV_IMPORT_NOTE: copy.CV_IMPORT_NOTE,
  CV_CHANGE_FOOTER: copy.CV_CHANGE_FOOTER,
};

test('every text that says where chat goes names Groq, Gemini and AI hub', () => {
  for (const [name, text] of Object.entries(CHAT_TEXTS)) {
    assert.match(text, /Groq/, name);
    assert.match(text, /Gemini/, name);
    assert.match(text, /AI hub/, name);
  }
});

test('the chat texts say AI hub decides between Groq and Gemini', () => {
  for (const [name, text] of Object.entries(CHAT_TEXTS)) assert.match(text, /Groq or Gemini, whichever AI hub uses for chat/, name);
});

test('the consent texts name no key of the owner and no old provider', () => {
  for (const [name, text] of Object.entries(CHAT_TEXTS)) assert.doesNotMatch(text, /your (Gemini|Groq)? ?keys?|OpenAI|Anthropic/i, name);
  assert.match(copy.MINUTES_FOOTER, /no keys of its own/);
  assert.match(copy.SETTINGS_LEAVES, /Without AI hub nothing is sent/);
  assert.match(copy.SETTINGS_LEAVES, /your name from About you and your saved CVs/);
});

test('the scan consent says the page pictures go to Gemini through AI hub', () => {
  assert.match(copy.SCAN_SEARCHABLE, /^The page pictures go to Gemini, through AI hub, to read their text\./);
  assert.match(copy.SETTINGS_LEAVES, /Read for Ask on a scan, Nexus sends its page pictures to Gemini/);
  // A scan's text leaves the phone only after that tap; search in the Library never needs it to.
  assert.doesNotMatch(copy.SETTINGS_LEAVES.split('When you tap Read for Ask')[0], /scans?[^.]*(?:to Gemini|to Groq)/);
  assert.match(copy.SETTINGS_LEAVES, /your scans itself for Library search, and that text stays here/);
});

test('the settings text says a follow-up sends the chat before it, and where the chat is kept', () => {
  assert.match(copy.SETTINGS_LEAVES, /Your question goes to Gemini first, to find what it is about; a follow-up goes with the question before it\./);
  assert.match(copy.SETTINGS_LEAVES, /With a follow-up question it also sends the last questions and answers of that chat, up to six\./);
  assert.match(copy.SETTINGS_LEAVES, /The chat stays on this phone until you tap New chat\./);
});

test('both texts say that matching memories go with any question, and health ones only with a health question', () => {
  assert.match(copy.SETTINGS_LEAVES, /Lines from What Nexus knows that match a question go with it to Groq or Gemini, whichever AI hub uses for chat, whatever it is about; those about health go only with a question about health\./);
  assert.match(copy.MEMORY_LEAVES, /match a question go with it, .*Lines about health go only with a question about health\./);
});

test('the texts say which items facts are found in, and how many requests reading the older ones takes', () => {
  assert.match(copy.SETTINGS_LEAVES, /To find ideas and facts about you, .*A note too short for ideas is sent for facts too, unless it holds a password or a code\./);
  assert.match(copy.MEMORY_LEAVES, /never in messages from other apps/);
  assert.match(copy.readForFacts(12, 30), /the text of 12 items .* in about 30 requests\./);
  assert.match(copy.readForFacts(1, 1), /the text of one item .* in one request\./);
});
