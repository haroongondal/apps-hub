import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Clip } from 'clipboard-core';
import { clipSubtitle, clipTitle, keepLabel, uncopiedNotice } from '../rows.ts';

const base: Clip = { id: 1, at: 0, kind: 'text', text: 'hello', mime: 'text/plain', source: null, via: 'app', grabMs: null, pinned: false, thumb: null, label: null };

test('hidden kinds never show text', () => {
  assert.equal(clipTitle({ ...base, kind: 'secret', text: null }), 'Password · hidden');
  assert.equal(clipTitle({ ...base, kind: 'code', text: null }), 'Code · hidden');
});

test('text, image and file titles', () => {
  assert.equal(clipTitle(base), 'hello');
  assert.equal(clipTitle({ ...base, kind: 'image', text: 'content://x' }), 'Image');
  assert.equal(clipTitle({ ...base, kind: 'file', mime: 'application/pdf' }), 'File · application/pdf');
});

test('subtitle shows age and source, and says when a clip was saved on open', () => {
  assert.equal(clipSubtitle(base, 30_000), 'just now · saved when you opened Clipboard');
  const clicked = { ...base, at: 0, source: 'com.whatsapp', via: 'TYPE_VIEW_CLICKED', grabMs: 154 };
  assert.equal(clipSubtitle(clicked, 5 * 60_000), '5 min ago · com.whatsapp');
  assert.equal(clipSubtitle(base, 3 * 3_600_000), '3 h ago · saved when you opened Clipboard');
  assert.equal(clipSubtitle(base, 2 * 86_400_000), '2 d ago · saved when you opened Clipboard');
});

test('pinned clips say so first', () => {
  assert.equal(clipSubtitle({ ...base, pinned: true, source: 'com.whatsapp' }, 30_000), 'Pinned · just now · com.whatsapp · saved when you opened Clipboard');
});

test('a saved text shows its name as the title and the text under it', () => {
  const saved = { ...base, text: '1 Example Street\nSampletown', pinned: true, label: 'Home' };
  assert.equal(clipTitle(saved), 'Home');
  assert.equal(clipSubtitle(saved, 30_000), 'Saved text · 1 Example Street\nSampletown');
});

test('keep labels', () => {
  assert.equal(keepLabel(7), '7 days');
  assert.equal(keepLabel(30), '30 days');
  assert.equal(keepLabel(365), '1 year');
});

test('the notice when Copy finds nothing says why', () => {
  assert.match(uncopiedNotice({ ...base, kind: 'image', text: 'content://x' }), /saved before Clipboard kept pictures/);
  assert.match(uncopiedNotice({ ...base, kind: 'code', text: null }), /never kept/);
  assert.match(uncopiedNotice({ ...base, kind: 'file', text: 'content://x' }), /no text to copy back/);
});
