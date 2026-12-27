// What the reel screen shows after a search (review W24-2): the way out of a never-pick rule and the left-out photos
// must stay on screen when the rules leave no photos at all.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gridTile, reelSections } from '../reel/sections.ts';

test('with no picks left, Forget and the left-out photos are still offered', () => {
  const s = reelSections({ searched: true, picks: 0, leftOut: 12, choices: 2 });
  assert.equal(s.grid, false);
  assert.equal(s.group, true);
  assert.equal(s.leftOut, true);
  assert.equal(s.never, true);
  assert.equal(s.noPhotos, true);
});

test('before a search nothing shows; with picks the grid shows', () => {
  assert.deepEqual(reelSections({ searched: false, picks: 0, leftOut: 0, choices: 3 }), { group: false, grid: false, leftOut: false, never: false, noPhotos: false });
  const s = reelSections({ searched: true, picks: 8, leftOut: 0, choices: 0 });
  assert.equal(s.grid && s.group && !s.leftOut && !s.never && !s.noPhotos, true);
});

test('the screen draws its picks group from reelSections, not from the picks alone', () => {
  const src = readFileSync(new URL('../../app/reel.tsx', import.meta.url), 'utf8');
  assert.match(src, /reelSections\(/);
  assert.doesNotMatch(src, /\{picked && picks\.length \? \(/);
});

test('review W24-5: the suggestions come from every photo counted per day, not a 500-photo sample', () => {
  const src = readFileSync(new URL('../../app/reel.tsx', import.meta.url), 'utf8');
  assert.match(src, /DesignMedia\.photoDayCounts\(/);
  assert.match(src, /suggestReelsFromDays\(dayCountsFrom\(/);
  assert.doesNotMatch(src, /photosTaken\(/);
});

test('four photos fit in a row inside the group\'s border, and a fifth would not', () => {
  const ui = readFileSync(new URL('../../../../packages/ui/src/components.tsx', import.meta.url), 'utf8');
  assert.match(ui, /export function Group\([\s\S]*?borderRadius: radius\.group, borderWidth: 1,/, 'the border gridTile leaves room for');
  for (const width of [320, 360, 392.7, 411.4, 432, 800]) {
    const inner = width - 2 * 16 - 2;
    const t = gridTile(width, 16, 4);
    assert.ok(4 * t + 3 * 4 <= inner, `${width}: ${t}`);
    assert.ok(5 * t + 4 * 4 > inner, `${width}: ${t}`);
  }
  assert.match(readFileSync(new URL('../../app/reel.tsx', import.meta.url), 'utf8'), /const tile = gridTile\(width, space\.lg, space\.xs\);/);
});
