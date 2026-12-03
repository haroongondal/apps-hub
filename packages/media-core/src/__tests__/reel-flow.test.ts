// The reel screen's glue: the phone's raw candidates are read as untrusted, the title comes from the words or the dates,
// and faces are asked for only where they are missing.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseReelQuery, windowText } from '../reel.ts';
import { boxesOf, cleanupLinks, defaultTitle, fromRaw, mergeOrder, needFaces, pickFor, reelPhotos, withFaces, type RawCandidate } from '../reel-flow.ts';
import { vecToBase64 } from '../reel-score.ts';
import { makeCandidates, BAD_KINDS } from './reel-fixtures.ts';

const raw = (over: Partial<RawCandidate> = {}): RawCandidate => ({
  uri: 'content://media/external/images/media/1', takenAt: 1, width: 4000, height: 3000, mime: 'image/jpeg', folder: 'DCIM/Camera/',
  camera: true, screenSized: false, sharpness: 300, pixels: null, kinds: null, relevance: null, verdict: null, vec: null, faces: null, ...over,
});

test('raw candidates: vectors decode, bad faces and numbers are dropped', () => {
  const v = Int8Array.from({ length: 512 }, (_, i) => (i % 255) - 127);
  const c = fromRaw(raw({ vec: vecToBase64(v), faces: [[0.1, 0.2, 0.1, 0.1], [0.9, 0.9, 0.5, 0.5], [1, 2], 'x' as unknown as number[]], sharpness: NaN }));
  assert.deepEqual([...c.vec!], [...v]);
  assert.deepEqual(c.faces, [{ x: 0.1, y: 0.2, w: 0.1, h: 0.1 }]);
  assert.equal(c.sharpness, null);
  assert.equal(fromRaw(raw()).faces, null, 'not looked at yet');
  assert.equal(fromRaw(raw({ vec: '!!' })).vec, null);
  assert.equal(boxesOf('nope'), null);
});

test('the default title is the words or the dates, capitalised and at most 40 characters', () => {
  const now = new Date(2026, 11, 3);
  assert.equal(defaultTitle('beach trip', parseReelQuery('beach trip', now)), 'Beach trip');
  assert.equal(defaultTitle('last weekend', parseReelQuery('last weekend', now)), 'Last weekend');
  assert.equal(defaultTitle('  ', { words: '', window: { fromMs: new Date(2026, 10, 1).getTime(), toMs: new Date(2026, 10, 16).getTime() } }).length > 0, true);
  assert.equal(defaultTitle('x'.repeat(80), parseReelQuery('x'.repeat(80), now)).length, 40);
  // review W24-6: a trip chip's query is machine dates; the title shows them as words, not "2026-11-01 to 2026-11-04".
  const trip = parseReelQuery('2026-11-01 to 2026-11-04', now);
  const t = defaultTitle('2026-11-01 to 2026-11-04', trip);
  assert.ok(!/\d{4}-\d{2}/.test(t), t);
  assert.equal(t, windowText(trip.window!).charAt(0).toUpperCase() + windowText(trip.window!).slice(1));
});

test('faces are asked for only where missing, and land on the right photos', () => {
  const cands = [fromRaw(raw({ uri: 'a' })), fromRaw(raw({ uri: 'b', faces: [] })), fromRaw(raw({ uri: 'c' }))];
  assert.deepEqual(needFaces(cands, ['a', 'b', 'c', 'z']), ['a', 'c']);
  const got = withFaces(cands, [{ uri: 'a', faces: [[0.2, 0.2, 0.1, 0.1]] }, { uri: 'c', faces: [] }]);
  assert.deepEqual(needFaces(got, ['a', 'b', 'c']), []);
  assert.deepEqual(reelPhotos(got, ['c', 'a', 'z']).map(p => [p.uri, p.faces!.length]), [['c', 0], ['a', 1]]);
});

test('pickFor gives the preset and length their photo count and never a receipt, screenshot or meme', () => {
  const cands = makeCandidates(300, { seed: 4 });
  for (const [preset, length] of [['calm', 15], ['upbeat', 30], ['cinematic', 60]] as const) {
    const r = pickFor(cands, preset, length, {});
    assert.ok(r.picks.length >= 6 && r.picks.length <= 40, `${preset} ${length}: ${r.picks.length}`);
    const kinds = new Map(cands.map(c => [c.uri, c.kind]));
    assert.equal(r.picks.filter(u => BAD_KINDS.includes(kinds.get(u)!)).length, 0);
  }
});

test('the owner\'s order survives a re-pick: gone photos drop out, new ones join at the end', () => {
  assert.deepEqual(mergeOrder(null, ['a', 'b']), ['a', 'b']);
  assert.deepEqual(mergeOrder(['c', 'a', 'b'], ['a', 'b', 'c']), ['c', 'a', 'b']);
  assert.deepEqual(mergeOrder(['c', 'a', 'b'], ['a', 'd', 'c']), ['c', 'a', 'd']);
});

test('left-out photos point at the matching Clean up group, biggest first, with plain counts', () => {
  const l = (reason: Parameters<typeof cleanupLinks>[0][number]['reason'], n: number) => Array.from({ length: n }, (_, i) => ({ uri: `${reason}${i}`, reason }));
  const links = cleanupLinks([...l('blurry', 1), ...l('screenshot', 12), ...l('document', 5), ...l('repeat', 3), ...l('never-folder', 2)]);
  assert.deepEqual(links.map(x => [x.kind, x.count, x.title]), [
    ['screenshots', 12, '12 screenshots'], ['lookalikes', 3, '3 repeat photos'], ['blurry', 1, '1 blurry photo'],
  ]);
  assert.equal(links[0].subtitle, 'Clean them up in Photos');
  assert.deepEqual(cleanupLinks([...l('graphic', 2), ...l('own', 1)]), []);
});
