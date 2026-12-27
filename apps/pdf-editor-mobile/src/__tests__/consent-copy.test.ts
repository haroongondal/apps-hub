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
  assert.match(copy.SETTINGS_LEAVES, /name and notes from About you, and your saved CVs/);
});

test('the scan consent says the page pictures go to Gemini through AI hub', () => {
  assert.match(copy.SCAN_SEARCHABLE, /^The page pictures go to Gemini, through AI hub, to read their text\./);
  assert.match(copy.SETTINGS_LEAVES, /Read for Ask on a scan, Nexus sends its page pictures to Gemini/);
  // A scan's text leaves the phone only after that tap; search in the Library never needs it to.
  assert.doesNotMatch(copy.SETTINGS_LEAVES.split('When you tap Read for Ask')[0], /scans?[^.]*(?:to Gemini|to Groq)/);
  assert.match(copy.SETTINGS_LEAVES, /your scans itself for Library search, and that text stays here/);
});
