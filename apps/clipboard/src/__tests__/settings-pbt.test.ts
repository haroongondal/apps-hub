// Property tests of Clipboard's screen helpers with random clips, pauses and gestures: a password, code, image or file never shows
// or sends its text (title, Add to Inflow); an Add to Inflow title is at most 200 characters, never empty and never ends in half
// an emoji; the pause notice shows exactly while saving is paused and never says 0 minutes; the Never save picker keeps every
// matching app once, chosen apps first; and a swipe deletes toward the side it went, the same way left and right.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Clip } from 'clipboard-core';
import { clipTodo } from '../inflow.ts';
import { isPaused, pausedText, pickerRows } from '../pause.ts';
import { clipTitle } from '../rows.ts';
import { isSwipe, swipeDirection } from '../swipe.ts';

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PIECES = ['a', ' ', 'Hunter2!', '\0', '😀', 'میرا', '\n', 'x'.repeat(50), '1234', 'https://bank.example/pay', '‏'];

test('a hidden clip never shows or sends its text; a text clip makes a short, whole to-do title', () => {
  const rnd = mulberry32(22);
  const int = (n: number) => Math.floor(rnd() * n);
  for (let i = 0; i < 20_000; i++) {
    const text = Array.from({ length: int(12) }, () => PIECES[int(PIECES.length)]).join('');
    const kind = ['text', 'text', 'secret', 'code', 'image', 'file'][int(6)];
    const clip = { id: i, kind, text: int(5) === 0 ? null : text, mime: null, at: 0, pinned: false, source: null, via: 'service' } as unknown as Clip;
    const title = clipTitle(clip);
    const todo = clipTodo(clip);
    if (kind !== 'text') {
      assert.equal(todo, null, `${kind} sent to Inflow`);
      assert.ok(['Password · hidden', 'Code · hidden', 'Image', 'File · unknown type'].includes(title), `${kind} shows ${title}`);
      continue;
    }
    const t = (clip.text ?? '').replace(/\0/g, '').trim();
    if (!t) {
      assert.equal(todo, null, JSON.stringify(clip.text));
      continue;
    }
    assert.ok(todo, JSON.stringify(clip.text));
    assert.ok(todo.title.length > 0 && todo.title.length <= 200, `${todo.title.length}`);
    assert.ok(!todo.title.includes('\0'));
    assert.equal(todo.title, todo.title.trim());
    const last = todo.title.charCodeAt(todo.title.length - 1);
    assert.ok(!(last >= 0xd800 && last <= 0xdbff), 'half an emoji at the end');
    assert.ok(t.startsWith(todo.title), 'the title is the start of the clip');
    assert.deepEqual([todo.note, todo.source], ['From Clipboard', 'Clipboard']);
  }
});

test('the pause notice shows exactly while saving is paused and never says 0 minutes', () => {
  const rnd = mulberry32(23);
  const int = (n: number) => Math.floor(rnd() * n);
  const now = 1_800_000_000_000;
  for (let i = 0; i < 20_000; i++) {
    const until = [0, -1, now, now - 1, now + 1, now + int(10 * 60_000), now + int(3 * 3_600_000), now + 59_999, now + 60_000, Number.MAX_SAFE_INTEGER][int(10)];
    const text = pausedText(until, now);
    assert.equal(isPaused(until, now), until > now);
    assert.equal(text !== '', until > now, `${until - now}`);
    if (!text) continue;
    assert.doesNotMatch(text, /\b0 (minutes|hours)\b/, `${until - now}`);
    if (until >= Number.MAX_SAFE_INTEGER) assert.match(text, /until you resume/);
    else assert.match(text, /about \d+ (minute|minutes|hour|hours) more/);
  }
});

test('the Never save picker keeps every matching app once, chosen apps first, each group A to Z', () => {
  const rnd = mulberry32(24);
  const int = (n: number) => Math.floor(rnd() * n);
  const LABELS = ['Bank', 'bank', 'WhatsApp', 'Chrome', 'Keep', 'Ümit', 'Zed', 'App'];
  for (let i = 0; i < 5000; i++) {
    const apps = Array.from({ length: int(8) }, (_, k) => ({ pkg: `com.app${k}`, label: LABELS[int(LABELS.length)] }));
    const never = apps.filter(() => int(3) === 0).map((a) => a.pkg).concat(int(4) === 0 ? ['com.gone'] : []);
    const query = ['', ' ', 'bank', 'APP3', 'com.', 'zz', ' Ch '][int(7)];
    const rows = pickerRows(apps, never, query);
    const q = query.trim().toLowerCase();
    const want = apps.filter((a) => !q || a.label.toLowerCase().includes(q) || a.pkg.toLowerCase().includes(q));
    assert.deepEqual(new Set(rows.map((r) => r.pkg)), new Set(want.map((a) => a.pkg)));
    assert.equal(rows.length, want.length);
    const chosen = rows.map((r) => never.includes(r.pkg));
    assert.ok(chosen.every((c, j) => j === 0 || !c || chosen[j - 1]), 'a chosen app below one that is not');
    for (let j = 1; j < rows.length; j++) if (chosen[j] === chosen[j - 1]) assert.ok(rows[j - 1].label.localeCompare(rows[j].label) <= 0);
  }
});

test('a swipe deletes toward the side it went, the same way left and right', () => {
  const rnd = mulberry32(25);
  for (let i = 0; i < 20_000; i++) {
    const width = 200 + Math.floor(rnd() * 900);
    const dx = (rnd() - 0.5) * 2 * width;
    const vx = (rnd() - 0.5) * 6;
    const d = swipeDirection(dx, vx, width);
    assert.equal(swipeDirection(-dx, -vx, width), d === 0 ? 0 : -d);
    if (Math.abs(dx) < width * 0.35 && Math.abs(vx) < 1) assert.equal(d, 0);
    else assert.equal(d, (dx || vx) < 0 ? -1 : 1);
    const dy = (rnd() - 0.5) * 100;
    assert.equal(isSwipe(dx, dy), isSwipe(-dx, -dy));
    if (Math.abs(dx) <= 12) assert.equal(isSwipe(dx, dy), false);
  }
});
