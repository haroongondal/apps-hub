import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { checkItems, toggleItem } from '../nexus/checklist.ts';
import { noteTitle } from '../nexus/labels.ts';

const NOTE = 'Shopping\r\n\r\n- [x] milk\r\n- [ ] eggs, 12\r\n  * [X] brown ones\r\n- bread\r\n[ ] not a list line\r\n- [y] no\r\n- [ ]\r\n';

test('lines like "- [x] text" and "- [ ] text" are boxes, whatever the indent and the mark', () => {
  assert.deepEqual(checkItems(NOTE), [
    { line: 2, text: 'milk', done: true },
    { line: 3, text: 'eggs, 12', done: false },
    { line: 4, text: 'brown ones', done: true },
  ]);
  assert.deepEqual(checkItems('no list here'), []);
});

test('ticking changes that one mark and not a single other character', () => {
  const ticked = toggleItem(NOTE, 3);
  assert.equal(ticked, NOTE.replace('- [ ] eggs', '- [x] eggs'));
  assert.equal(toggleItem(ticked, 3), NOTE);
  assert.equal(toggleItem(NOTE, 2), NOTE.replace('- [x] milk', '- [ ] milk'));
  for (const line of [0, 1, 5, 6, 8, 99, -1]) assert.equal(toggleItem(NOTE, line), NOTE, String(line));
  assert.equal(toggleItem('- [ ] \u0627\u0646\u0688\u06d2\n- [ ] $& $1', 1), '- [ ] \u0627\u0646\u0688\u06d2\n- [x] $& $1');
});

test('a note that starts with a box is titled by its words, so a tick does not rename it', () => {
  assert.equal(noteTitle('- [ ] milk\n- [ ] eggs'), 'milk');
  assert.equal(noteTitle('- [x] milk\n- [ ] eggs'), 'milk');
  assert.equal(noteTitle('- [ ]\nmilk'), '- [ ]');
});

test('a tick is saved on its own path: no new title, no new date on the note, no due date', () => {
  const capture = readFileSync(join(import.meta.dirname, '../nexus/capture.ts'), 'utf8');
  const body = /export async function saveTick[\s\S]*?\n\}/.exec(capture)?.[0] ?? '';
  assert.match(body, /\.write\(text\)/);
  assert.match(body, /setBody/);
  assert.doesNotMatch(body, /updateItem|followDeadline|setDue/);
});

test('a save in progress cannot write over a tick: the file is written before anything is waited for', () => {
  const capture = readFileSync(join(import.meta.dirname, '../nexus/capture.ts'), 'utf8');
  for (const name of ['saveNote', 'saveTick']) {
    const body = new RegExp(`export async function ${name}\\([^{]*\\{([\\s\\S]*?)\\n\\}`).exec(capture)?.[1] ?? '';
    const written = body.indexOf('.write(text)');
    assert.ok(written > 0, name);
    assert.doesNotMatch(body.slice(0, written), /await/, name);
  }
});
