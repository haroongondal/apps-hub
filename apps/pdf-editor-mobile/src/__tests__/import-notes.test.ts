import assert from 'node:assert/strict';
import { test } from 'node:test';

import { IMPORT_SAY, importLine, MAX_IMPORT_NOTES, MAX_NOTE_CHARS, newNotes, noteText, parseNotesFile } from '../nexus/import-notes.ts';

test('a title and body become one note; a title the body already starts with is not repeated', () => {
  assert.equal(noteText('Plan', 'Buy milk'), 'Plan\n\nBuy milk');
  assert.equal(noteText('AXE-942', ''), 'AXE-942');
  assert.equal(noteText('', 'Just a body'), 'Just a body');
  assert.equal(noteText('Groceries', 'Groceries\n- eggs'), 'Groceries\n- eggs');
});

test('control characters are removed and line endings become \\n', () => {
  assert.equal(noteText('', 'a\r\nb\u0000c\u0007'), 'a\nbc');
});

test('a notes object and a bare array both parse, and empty entries are counted', () => {
  const a = parseNotesFile(JSON.stringify({ notes: [{ title: 'One', text: '- [ ] x' }, { title: '', text: '' }, 7, null, { text: 'Two' }] }));
  assert.deepEqual(a, { ok: true, texts: ['One\n\n- [ ] x', 'Two'], dropped: 3 });
  const b = parseNotesFile(JSON.stringify([{ title: 'Solo' }]));
  assert.deepEqual(b, { ok: true, texts: ['Solo'], dropped: 0 });
});

test('files that are not notes are refused with a plain sentence', () => {
  for (const bad of ['not json', '{}', '{"notes":"x"}', '42', 'null']) {
    assert.deepEqual(parseNotesFile(bad), { ok: false, reason: IMPORT_SAY.notNotes });
  }
  assert.deepEqual(parseNotesFile('{"notes":[{"title":""}]}'), { ok: false, reason: IMPORT_SAY.none });
});

test('too many notes are refused and a very long note is cut', () => {
  const many = JSON.stringify({ notes: Array.from({ length: MAX_IMPORT_NOTES + 1 }, () => ({ title: 'a' })) });
  assert.deepEqual(parseNotesFile(many), { ok: false, reason: IMPORT_SAY.tooMany });
  const long = parseNotesFile(JSON.stringify({ notes: [{ title: 'x'.repeat(MAX_NOTE_CHARS + 50) }] }));
  assert.ok(long.ok && long.texts[0]!.length === MAX_NOTE_CHARS);
});

test('notes already in Nexus, and repeats in the file, are skipped', () => {
  const r = newNotes(['Buy  milk', 'Call Ali', 'buy milk', 'New one'], ['  CALL ali ']);
  assert.deepEqual(r, { add: ['Buy  milk', 'New one'], skipped: 2 });
  assert.deepEqual(newNotes(['a'], []), { add: ['a'], skipped: 0 });
});

test('the result line says what happened in plain words', () => {
  assert.equal(importLine(1, 0, 0), 'Added 1 note.');
  assert.equal(importLine(55, 3, 1), 'Added 55 notes, 3 already in Nexus, 1 empty entry left out.');
  assert.equal(importLine(0, 4, 2), 'Added 0 notes, 4 already in Nexus, 2 empty entries left out.');
});

test('a note keeps the day it was written when the file has one', () => {
  const at = Date.UTC(2023, 4, 9, 10);
  const parsed = parseNotesFile(JSON.stringify({ notes: [
    { title: 'Keep', createdTimestampUsec: at * 1000, userEditedTimestampUsec: at * 1000 + 5_000_000 },
    { title: 'Plain', createdAt: at },
    { title: 'Text', createdAt: '2023-05-09T10:00:00Z' },
    { title: 'Written over months', createdTimestampUsec: at * 1000, userEditedTimestampUsec: (at + 90 * 86_400_000) * 1000 },
    { title: 'Nonsense', createdAt: 'yesterday' },
    { title: 'Tiny', createdAt: 5 },
    { title: 'Future', createdAt: Date.now() + 86_400_000 },
  ] }));
  assert.ok(parsed.ok);
  assert.deepEqual([...parsed.written!], [['Keep', at + 5_000], ['Plain', at], ['Text', at]]);
});
