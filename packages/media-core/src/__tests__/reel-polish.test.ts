// Phase 4 of the reel redesign (docs/design-editor/reel-redesign.md): another version, the storyboard, swaps that learn
// from removals, and the tiles' screen-reader labels.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rng, swapChoices } from '../reel-pick.ts';
import { planReel, type ReelPhoto } from '../reel-plan.ts';
import { anotherVersion, keptPicks, NEXT_PRESET, storyboard, tileLabel, whyPicked } from '../reel-polish.ts';
import { scoreContext, type ReelCandidate } from '../reel-score.ts';
import { vec } from './reel-fixtures.ts';

const photo = (over: Partial<ReelCandidate> = {}): ReelCandidate => ({
  uri: 'content://media/external/images/media/1', takenAt: 0, width: 4000, height: 3000, mime: 'image/jpeg', folder: 'DCIM/Camera/',
  camera: false, screenSized: false, sharpness: null, pixels: null, kinds: null, relevance: null, verdict: null, vec: null, faces: [], ...over,
});
const photos = (n: number): ReelPhoto[] => Array.from({ length: n }, (_, i) => ({ uri: `content://p/${i}`, width: 4000, height: 3000, faces: [] }));

test('another version: the next style, the same photos in the same order', () => {
  assert.deepEqual(Object.values(NEXT_PRESET).sort(), ['calm', 'cinematic', 'upbeat'], 'every style comes round');
  const picks = ['a', 'b', 'c'];
  const v = anotherVersion('calm', picks);
  assert.equal(v.preset, 'upbeat');
  assert.deepEqual(v.keep, picks);
  assert.notEqual(v.keep, picks, 'a copy, so later edits to the picks do not change it');
  assert.equal(anotherVersion('cinematic', picks).preset, 'calm');
  const cands = ['a', 'c', 'd'].map(uri => photo({ uri }));
  assert.deepEqual(keptPicks(['c', 'b', 'a', 'c'], cands), ['c', 'a'], 'a photo that is gone drops out; each photo once, in order');
  // The planner takes exactly the kept photos for the new style.
  const ps = photos(8);
  const a = planReel(ps, { preset: 'calm', length: 30, size: 'reel', title: null, seed: 1 });
  const b = planReel(ps, { preset: 'upbeat', length: 30, size: 'reel', title: null, seed: 1 });
  assert.ok(a.ok && b.ok);
  assert.deepEqual(a.plan.clips.map(c => c.uri), b.plan.clips.map(c => c.uri));
});

test('the storyboard reads the reel shot by shot, with the title card and each hand-over', () => {
  const r = planReel(photos(6), { preset: 'calm', length: 30, size: 'reel', title: { text: 'Beach day', sub: '' }, seed: 2 });
  assert.ok(r.ok);
  const cards = storyboard(r.plan);
  assert.equal(cards.length, r.plan.clips.length);
  assert.equal(cards[0].title, true);
  assert.match(cards[0].label, /^Title card, 0\.0 s to \d+\.\d s, then a /);
  assert.match(cards[1].label, /^Photo 1, /);
  assert.equal(cards.filter(c => !c.title).length, 6);
  // Cards follow on: each starts where the one before ended, and the last ends at the reel's length.
  for (let i = 1; i < cards.length; i++) assert.ok(Math.abs(cards[i].startS - (cards[i - 1].startS + cards[i - 1].durS)) < 1e-9);
  const last = cards[cards.length - 1];
  assert.ok(Math.abs(last.startS + last.durS - r.lengthS) < 0.05, `${last.startS + last.durS} vs ${r.lengthS}`);
  assert.equal(last.then, null);
  assert.ok(cards.slice(0, -1).every(c => c.then && !c.then.includes('-')), 'transitions in words, never their code names');
});

test('swap choices learn from photos taken out earlier in the session', () => {
  const r = rng(5);
  const base = vec(r);
  // One moment of ten photos; 6 to 9 are near-copies of each other and score best.
  const cands = Array.from({ length: 10 }, (_, i) => photo({ uri: `m${i}`, takenAt: i * 10_000, vec: i >= 6 ? vec(r, base, 0.2) : vec(r) }));
  const momentOf = new Map(cands.map(c => [c.uri, 0]));
  const scores = new Map(cands.map((c, i) => [c.uri, i]));
  const picked = { picks: ['m0'], leftOut: [], scores, momentOf, short: false };
  assert.deepEqual(swapChoices(cands, picked, 'm0', 6), ['m9', 'm8', 'm7', 'm6', 'm5', 'm4']);
  // The owner took m9 out (the picker then leaves it out of the moment): its near-copies go behind every other choice.
  const after = { ...picked, momentOf: new Map([...momentOf].filter(([u]) => u !== 'm9')) };
  assert.deepEqual(swapChoices(cands, after, 'm0', 6, ['m9']), ['m5', 'm4', 'm3', 'm2', 'm1', 'm8']);
  assert.deepEqual(swapChoices(cands, after, 'm0', 6, []), ['m8', 'm7', 'm6', 'm5', 'm4', 'm3'], 'without removals nothing changes');
  // Without CLIP vectors, the same Clean up group counts as alike; the photo being swapped is never counted against itself.
  const plain = cands.map((c, i) => ({ ...c, vec: null, verdict: i >= 6 ? { blurry: false, dark: false, group: 'g1', best: i === 9 } : null }));
  assert.deepEqual(swapChoices(plain as ReelCandidate[], after, 'm0', 3, ['m9', 'm0']), ['m5', 'm4', 'm3']);
});

test('each photo tile says which photo it is and why it was picked', () => {
  const cands = [
    photo({ uri: 'a', faces: [{ x: 0.1, y: 0.1, w: 0.1, h: 0.1 }, { x: 0.4, y: 0.1, w: 0.1, h: 0.1 }, { x: 0.7, y: 0.1, w: 0.1, h: 0.1 }], sharpness: 900 }),
    photo({ uri: 'b', sharpness: 50, kinds: { document: 0, screen: 0, graphic: 0, people: 0, place: 0.6, event: 0.1 } }),
    photo({ uri: 'c', sharpness: 300, relevance: 0.3 }),
    photo({ uri: 'd', sharpness: 100 }),
  ];
  const ctx = scoreContext(cands);
  assert.equal(whyPicked(cands[0], ctx), 'Picked because it has people in it and it is sharp.');
  assert.equal(whyPicked(cands[1], ctx), 'Picked because it shows the place.');
  assert.equal(whyPicked(cands[2], ctx), 'Picked because it matches your words and it is sharp.');
  assert.equal(whyPicked(cands[3], ctx), 'One of the best photos from its time.');
  assert.equal(whyPicked(cands[3], ctx, true), 'You chose it.');
  assert.equal(tileLabel(2, 12, 'You chose it.'), 'Photo 3 of 12. You chose it.');
});
