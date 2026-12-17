import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  canTranscribeAgain,
  hubLanguage,
  LANGUAGE_OPTIONS,
  parseLanguage,
  pieceKey,
  readLanguage,
  saveLanguage,
  transcribeAgainMessage,
  type LanguageFile,
} from '../nexus/transcribe-language.ts';

function memory(initial: string | null = null): LanguageFile & { text: string | null } {
  const f = {
    text: initial,
    read: async () => f.text,
    write: async (t: string) => void (f.text = t),
    remove: async () => void (f.text = null),
  };
  return f;
}

test('the choices are Auto, English, Urdu and Arabic, with Auto first', () => {
  assert.deepEqual(LANGUAGE_OPTIONS.map((o) => [o.key, o.label]), [
    ['auto', 'Auto'],
    ['en', 'English'],
    ['ur', 'Urdu'],
    ['ar', 'Arabic'],
  ]);
});

test('no file, an unknown code or a damaged file reads as Auto, which sends no language', async () => {
  assert.equal(await readLanguage(memory()), 'auto');
  assert.equal(parseLanguage('fr'), 'auto');
  assert.equal(parseLanguage(' ur\n'), 'ur');
  assert.equal(await readLanguage({ ...memory(), read: () => Promise.reject(new Error('gone')) }), 'auto');
  assert.equal(hubLanguage('auto'), undefined);
  assert.equal(hubLanguage('ar'), 'ar');
});

test('a choice is saved per recording, and Auto removes the file', async () => {
  const f = memory();
  await saveLanguage(f, 'ur');
  assert.equal(f.text, 'ur');
  assert.equal(await readLanguage(f), 'ur');
  await saveLanguage(f, 'auto');
  assert.equal(f.text, null);
});

test('saved pieces are reused only for the same language, and Auto keeps the keys pieces already have', () => {
  assert.equal(pieceKey('file:///a.m4a|10|5', 'auto'), 'file:///a.m4a|10|5');
  assert.notEqual(pieceKey('file:///a.m4a|10|5', 'ur'), pieceKey('file:///a.m4a|10|5', 'en'));
  assert.notEqual(pieceKey('file:///a.m4a|10|5', 'ur'), 'file:///a.m4a|10|5');
});

test('Transcribe again is offered only for a recording in Nexus with a transcript and no transcription waiting', () => {
  const base = { kind: 'audio', keptOut: false, hasTranscript: true, job: { stage: 'done', status: 'done' } };
  assert.equal(canTranscribeAgain(base), true);
  assert.equal(canTranscribeAgain({ ...base, job: { stage: 'graph', status: 'failed' } }), true);
  assert.equal(canTranscribeAgain({ ...base, job: { stage: 'text', status: 'failed' } }), true);
  assert.equal(canTranscribeAgain({ ...base, job: null }), true);
  assert.equal(canTranscribeAgain({ ...base, kind: 'note' }), false);
  assert.equal(canTranscribeAgain({ ...base, keptOut: true }), false);
  assert.equal(canTranscribeAgain({ ...base, hasTranscript: false }), false);
  assert.equal(canTranscribeAgain({ ...base, job: { stage: 'text', status: 'queued' } }), false);
  assert.equal(canTranscribeAgain({ ...base, job: { stage: 'text', status: 'running' } }), false);
});

test('the Transcribe again message names Groq, AI hub, the language, and that the old transcript stays', () => {
  const m = transcribeAgainMessage('ur');
  assert.match(m, /Groq/);
  assert.match(m, /AI hub/);
  assert.match(m, /as Urdu/);
  assert.match(m, /stays until the new one is ready/);
  assert.match(transcribeAgainMessage('auto'), /find the language/);
});
