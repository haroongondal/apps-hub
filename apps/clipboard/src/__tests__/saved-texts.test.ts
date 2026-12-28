// Saved texts (a clip row with a name in `label`) against real SQLite: ClipStore runs ClipSchema's SQL, so this reads the statements from
// ClipSchema.kt. Every name, number and address here is made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { SaveTextOutcome } from 'clipboard-core';
import { saveErrors } from '../saved.ts';

const kotlin = join(import.meta.dirname, '..', '..', 'modules', 'clipboard-core', 'android', 'src', 'main', 'java', 'expo', 'modules', 'clipboardcore');
const schema = readFileSync(join(kotlin, 'core', 'ClipSchema.kt'), 'utf8');
const store = readFileSync(join(kotlin, 'android', 'ClipStore.kt'), 'utf8');

/** One `const val NAME = "..." + "..."` of ClipSchema. */
function sql(name: string): string {
  const literal = new RegExp(`const val ${name} =((?:\\s*"[^"]*"(?: \\+)?)+)`).exec(schema)?.[1];
  assert.ok(literal, `ClipSchema.${name}`);
  return [...literal.matchAll(/"([^"]*)"/g)].map((m) => m[1]).join('').replace(/\$([A-Z_]+)/g, (_, other: string) => sql(other));
}

const PAGE = 200;
const IBAN = 'XX00 TEST 0000 1111 2222';
const ADDRESS = '1 Example Street, Sampletown';

function db(): DatabaseSync {
  const d = new DatabaseSync(':memory:');
  d.exec(sql('CREATE'));
  const add = d.prepare("INSERT INTO clips (id, at, kind, text, via, pinned, pinned_at, label) VALUES (?, ?, 'text', ?, 'x', ?, ?, ?)");
  add.run(1, 100, 'an old clip', 0, null, null);
  add.run(2, 200, 'a pinned clip', 1, 210, null);
  add.run(3, 900, IBAN, 1, 300, 'Bank account');
  add.run(4, 150, ADDRESS, 1, 400, 'Home');
  add.run(5, 500, 'the newest clip', 0, null, null);
  return d;
}
const ids = (rows: unknown[]) => rows.map((r) => (r as { id: number }).id);

test('the query other apps use for pinned clips refuses saved texts', () => {
  const d = db();
  const served = () => d.prepare(sql('PINNED')).all(0, PAGE);
  assert.deepEqual(ids(served()), [2]);
  // The same text pinned as an ordinary clip would hand the saved text over all the same.
  d.prepare("INSERT INTO clips (id, at, kind, text, via, pinned) VALUES (6, 600, 'text', ?, 'x', 1)").run(IBAN);
  assert.deepEqual(ids(served()), [2]);
  // Nor does it cross with other spaces or line breaks; the same cases as ClipLinksTest.kt.
  const pin = (text: string) => d.prepare('UPDATE clips SET text = ? WHERE id = 6').run(text);
  for (const text of ['XX00TEST000011112222', `${IBAN}\n`, '\tXX00 TEST\r\n0000  1111 2222 ', IBAN.replaceAll(' ', '\u00A0')]) {
    pin(text);
    assert.deepEqual(ids(served()), [2], JSON.stringify(text));
  }
  pin('XX00 TEST 0000 1111 2223');
  assert.deepEqual(ids(served()), [2, 6]);
  assert.match(store, /rawQuery\(ClipSchema\.PINNED, arrayOf\(since\.toString\(\), limit\.toString\(\)\)\)/);
});

const list = (d: DatabaseSync) => ids(d.prepare(`${sql('ROWS')} ${sql('ORDER')}`).all());
const save = (d: DatabaseSync, name: string, text: string, now: number, id: number) => Number(d.prepare(sql('SAVE')).run(name, text, now, id).changes);
const row = (d: DatabaseSync, id: number) => ({ ...(d.prepare('SELECT text, pinned, pinned_at, label FROM clips WHERE id = ?').get(id) as object) });

test('saved texts are listed first, in the order they were saved, then pinned clips, then the newest', () => {
  const d = db();
  assert.deepEqual(list(d), [3, 4, 2, 5, 1]);
  assert.equal(save(d, 'Aunt', 'Hello, I will call you back tonight.', 500, 1), 1);
  assert.deepEqual(list(d), [3, 4, 1, 2, 5], 'a new one goes last, whatever its name and however old its clip is');
  assert.equal(save(d, 'Account', 'XX00 TEST 0000 1111 3333', 600, 3), 1);
  assert.deepEqual(list(d), [3, 4, 1, 2, 5], 'a changed one keeps its place');
  assert.deepEqual(row(d, 3), { text: 'XX00 TEST 0000 1111 3333', pinned: 1, pinned_at: 300, label: 'Account' });
});

test('saving with a name only ever changes the text clip it was asked for', () => {
  const d = db();
  d.exec("INSERT INTO clips (id, at, kind, text, via) VALUES (7, 700, 'image', 'content://example/7', 'x'), (8, 800, 'secret', NULL, 'x')");
  for (const id of [0, 7, 8, 99]) assert.equal(save(d, 'Name', 'text', 900, id), 0, `row ${id}`);
  assert.deepEqual(ids(d.prepare('SELECT id FROM clips WHERE label IS NOT NULL ORDER BY id').all()), [3, 4]);
});

test('naming a pinned clip takes it out of what other apps read', () => {
  const d = db();
  save(d, 'Office', 'a pinned clip', 500, 2);
  assert.deepEqual(d.prepare(sql('PINNED')).all(0, PAGE), []);
});

test('Clear all, the sweep and the newest-clip check see only the history', () => {
  const d = db();
  // The bank account has the latest time of all: taken for the newest clip it would hide a repeat, or let one in.
  assert.deepEqual(ids(d.prepare(sql('NEWEST')).all()), [5]);
  const sweep = /sweepSelect\(recheckChars: Int\): String =\s*"([^"]*)"/.exec(schema)?.[1].replace('$recheckChars', '256') ?? '';
  assert.deepEqual(ids(d.prepare(sweep).all()).sort(), [1, 2, 5]);
  d.exec(`DELETE FROM clips WHERE ${sql('HISTORY')}`);
  assert.deepEqual(list(d), [3, 4]);
});

test('the sheet says what to do for every answer Kotlin gives, beside the field it is about', () => {
  const ids = [...readFileSync(join(kotlin, 'core', 'SavedText.kt'), 'utf8').matchAll(/^ {2}[A-Z_]+\("([a-z_]+)"\)/gm)].map((m) => m[1]);
  assert.deepEqual(ids, ['saved', 'no_name', 'no_text', 'too_long', 'code', 'failed']);
  assert.deepEqual(saveErrors('saved'), {});
  assert.match(saveErrors('no_name').name ?? '', /name/);
  assert.match(saveErrors('no_text').text ?? '', /text/);
  assert.match(saveErrors('too_long').text ?? '', /2,000/);
  assert.match(saveErrors('code').text ?? '', /4 to 8 digits/);
  for (const id of ids.slice(1)) assert.equal(Object.keys(saveErrors(id as SaveTextOutcome)).length, 1, id);
});

test('the app: Clear all says saved texts stay and counts only clips, and a saved text can be edited but not unpinned', () => {
  const app = readFileSync(join(import.meta.dirname, '..', '..', 'App.tsx'), 'utf8');
  const ask = app.slice(app.indexOf('const askClearAll'), app.indexOf('const now = Date.now()'));
  assert.match(ask, /history\.length/);
  assert.match(ask, /Saved texts stay/);
  assert.match(app, /label="New saved text"/);
  assert.match(app, /'Save with a name'/);
  assert.match(app, /Saved texts, clips that apps mark as passwords, one-time codes and pictures never go/);
});
