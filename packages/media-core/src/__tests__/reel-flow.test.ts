// The reel screen's glue: the phone's raw candidates are read as untrusted, the title comes from the words or the dates,
// and faces are asked for only where they are missing.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseReelQuery, windowText } from '../reel.ts';
import { boxesOf, cleanupLinks, copiesNeeded, defaultTitle, focusAt, fromRaw, markAt, mergeOrder, needFaces, pickFor, reelPhotos, withFaces, type RawCandidate } from '../reel-flow.ts';
import { planReel, rectAt, SIZES, type ReelPhoto } from '../reel-plan.ts';
import { vecToBase64 } from '../reel-score.ts';
import { makeCandidates, BAD_KINDS } from './reel-fixtures.ts';

const raw = (over: Partial<RawCandidate> = {}): RawCandidate => ({
  uri: 'content://media/external/images/media/1', takenAt: 1, width: 4000, height: 3000, mime: 'image/jpeg', folder: 'DCIM/Camera/',
  camera: true, screenSized: false, sharpness: 300, pixels: null, kinds: null, relevance: null, verdict: null, vec: null, faces: null, area: null, ...over,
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

// The review of 2026-12-27: all 8 portraits of a weekend were left out as documents, because nobody looked for their faces.
test('photos left out as documents are looked at for faces, and portraits come back while receipts stay out', () => {
  const kinds = { document: 0.75, screen: 0, graphic: 0, people: 0.2, place: 0, event: 0.05 };
  const page = { paper: 0.6, colour: 6, edges: 0.3, rhythm: 0.8, flat: 0.4 };
  const at = (i: number) => i * 3_600_000;
  const cands = [
    ...Array.from({ length: 8 }, (_, i) => fromRaw(raw({ uri: `portrait${i}`, takenAt: at(i), kinds }))),
    fromRaw(raw({ uri: 'receipt', takenAt: at(9), kinds, pixels: page })),
    fromRaw(raw({ uri: 'scan', takenAt: at(10), kinds, folder: 'Pictures/Receipts/' })),
  ];
  const before = pickFor(cands, 'calm', 30, {});
  assert.deepEqual(before.picks, []);
  const ask = needFaces(cands, before.picks, before.leftOut);
  assert.deepEqual(ask, cands.slice(0, 8).map(c => c.uri), 'a page of text and a folder of receipts need no second look');
  const after = pickFor(withFaces(cands, ask.map(uri => ({ uri, faces: [[0.3, 0.2, 0.3, 0.3]] }))), 'calm', 30, {});
  assert.equal(after.picks.length, 8);
  assert.deepEqual(after.leftOut.map(l => l.uri), ['receipt', 'scan']);
});

test('faces are asked for a few at a time, the reel\'s own photos first', () => {
  const kinds = { document: 0.9, screen: 0, graphic: 0, people: 0, place: 0, event: 0 };
  const cands = [...Array.from({ length: 200 }, (_, i) => fromRaw(raw({ uri: `d${i}`, kinds }))), fromRaw(raw({ uri: 'pick' }))];
  const ask = needFaces(cands, ['pick'], cands.slice(0, 200).map(c => ({ uri: c.uri, reason: 'document' as const })));
  assert.equal(ask[0], 'pick');
  assert.equal(ask.length, 1 + 40);
});

// ---- a photo that needs help: people cut off, lying on its side, or with black bars (review of 2026-12-27) ----
const people = (...xs: number[]) => xs.map(x => [x, 0.3, 0.08, 0.12]);
const plan1 = (p: ReelPhoto[]) => { const r = planReel(p, { preset: 'calm', length: 'fit', title: null, seed: 3 }); assert.ok(r.ok); return r.plan; };
// Every face of the first photo is in the frame for the whole of its shot.
const allSeen = (photos: ReelPhoto[]) => {
  const plan = plan1(photos), dur = plan.clips[0].outS;
  return [0, 0.25, 0.5, 0.75, 1].every(u => {
    const r = rectAt(plan, 0, u * dur);
    return photos[0].faces!.every(f => f.x >= r.x - 1e-4 && f.x + f.w <= r.x + r.w + 1e-4 && f.y >= r.y - 1e-4 && f.y + f.h <= r.y + r.h + 1e-4);
  });
};

test('a wide group photo is shown whole over a blurred copy, so nobody is cut off', () => {
  const group = fromRaw(raw({ uri: 'g', faces: people(0.05, 0.3, 0.55, 0.85) }));
  assert.equal(allSeen(reelPhotos([group], ['g'])), false, 'a tall crop of it shows only some of them');
  const [ask, ...more] = copiesNeeded([group], ['g'], SIZES.reel, {});
  assert.deepEqual([ask.uri, ask.turn, ask.area, ask.fit, more.length], ['g', 0, null, { width: 1080, height: 1920 }, 0]);
  const photos = reelPhotos([group], ['g'], SIZES.reel, {}, { [ask.key]: { uri: 'file:///g.jpg', width: 1080, height: 1920 } });
  assert.deepEqual([photos[0].uri, photos[0].width, photos[0].height, photos[0].faces!.length], ['file:///g.jpg', 1080, 1920, 4]);
  assert.equal(allSeen(photos), true);
  // One person, a group that fits, and a wide reel need no copy; a copy that could not be made leaves the photo as it was.
  assert.deepEqual(copiesNeeded([fromRaw(raw({ uri: 'g', faces: people(0.85) }))], ['g'], SIZES.reel, {}), []);
  assert.deepEqual(copiesNeeded([fromRaw(raw({ uri: 'g', faces: people(0.4, 0.52) }))], ['g'], SIZES.reel, {}), []);
  assert.deepEqual(copiesNeeded([group], ['g'], SIZES.wide, {}), []);
  assert.equal(reelPhotos([group], ['g'], SIZES.reel, {}, { [ask.key]: null })[0].uri, 'g');
});

test('Rotate: the photo is turned with its faces, and the group is judged the way up it is shown', () => {
  const side = fromRaw(raw({ uri: 's', width: 4000, height: 3000, faces: [[0.1, 0.2, 0.1, 0.3]] }));
  const [ask] = copiesNeeded([side], ['s'], SIZES.reel, { s: { turn: 90 } });
  assert.deepEqual([ask.turn, ask.fit], [90, null]);
  const [p] = reelPhotos([side], ['s'], SIZES.reel, { s: { turn: 90 } }, { [ask.key]: { uri: 'file:///s.jpg', width: 1800, height: 2400 } });
  assert.deepEqual([p.uri, p.width, p.height], ['file:///s.jpg', 1800, 2400]);
  const f = p.faces![0]; // a quarter turn clockwise: the left edge becomes the top, the bottom becomes the left
  assert.deepEqual([f.x, f.y, f.w, f.h].map(v => +v.toFixed(4)), [0.5, 0.1, 0.3, 0.1]);
  assert.notEqual(ask.key, copiesNeeded([side], ['s'], SIZES.reel, { s: { turn: 270 } })[0].key);
});

test('a tap on the photo in the sheet keeps that part in view, whichever way it is turned', () => {
  const c = fromRaw(raw({ uri: 'c', width: 4000, height: 3000, faces: people(0.05, 0.85) }));
  for (const turn of [0, 90, 180, 270] as const) {
    const at = focusAt(60, 90, 200, c, turn);
    assert.ok(at.x >= 0 && at.x <= 1 && at.y >= 0 && at.y <= 1);
    const back = markAt(at, 200, c, turn);
    assert.ok(Math.abs(back.x - 60) < 1e-6 && Math.abs(back.y - 90) < 1e-6, `turn ${turn}`);
  }
  assert.deepEqual(focusAt(-50, 500, 200, c, 0), { x: 0, y: 1 }, 'outside the photo is its nearest edge');
  const focus = { x: 0.9, y: 0.5 };
  assert.deepEqual(copiesNeeded([c], ['c'], SIZES.reel, { c: { focus } }), [], 'the owner chose, so the group is not fitted');
  const plan = plan1(reelPhotos([c], ['c'], SIZES.reel, { c: { focus } }));
  const r = rectAt(plan, 0, 0);
  assert.ok(focus.x >= r.x && focus.x <= r.x + r.w);
});

test('black bars baked into a photo never show', () => {
  const area = [0, 0.2, 1, 0.6];
  const c = fromRaw(raw({ uri: 'b', width: 1080, height: 1920, faces: [], area }));
  const plan = plan1(reelPhotos([c], ['b']));
  for (const u of [0, 0.5, 1]) {
    const r = rectAt(plan, 0, u * plan.clips[0].outS);
    assert.ok(r.y >= 0.2 - 1e-4 && r.y + r.h <= 0.8 + 1e-4, `${r.y} ${r.h}`);
    assert.ok(Math.abs((r.w * 1080) / (r.h * 1920) - 9 / 16) < 1e-3, 'still the shape of the frame');
  }
  assert.equal(fromRaw(raw({ area: [0, 0.5, 1, 0.9] })).area, null, 'an area outside the photo is ignored');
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

test('Wave 25: the phone\'s beat grid is checked before the planner uses it, and the screen says what it found', async () => {
  const { beatGridFrom, beatLine } = await import('../reel-flow.ts');
  const beats = Array.from({ length: 64 }, (_, i) => 0.3 + i * 0.469);
  const ok = beatGridFrom({ bpm: 128, beats, downbeat: 1, confidence: 0.8, bestStartS: 12 }, 120);
  assert.deepEqual(ok, { bpm: 128, beats, downbeat: 1, confidence: 0.8, bestStartS: 12 });
  for (const bad of [
    null, 'x', { bpm: Number.NaN, beats, downbeat: 0, confidence: 0.8, bestStartS: 0 }, { bpm: 128, beats: [2, 1], downbeat: 0, confidence: 0.8, bestStartS: 0 },
    { bpm: 128, beats, downbeat: 4, confidence: 0.8, bestStartS: 0 }, { bpm: 128, beats, downbeat: 0, confidence: 2, bestStartS: 0 },
    { bpm: 128, beats: [500], downbeat: 0, confidence: 0.8, bestStartS: 0 }, { bpm: 128, beats: Array(601).fill(0).map((_, i) => i / 10), downbeat: 0, confidence: 0.8, bestStartS: 0 },
    { bpm: 128, beats, downbeat: 0.5, confidence: 0.8, bestStartS: 0 }, { bpm: 128, beats: ['1'], downbeat: 0, confidence: 0.8, bestStartS: 0 },
  ]) assert.equal(beatGridFrom(bad, 120), null, JSON.stringify(bad)?.slice(0, 80));
  assert.equal(beatLine(null, true), null);
  assert.equal(beatLine({ state: 'finding' }, true), 'Finding the beat…');
  assert.equal(beatLine({ state: 'found', grid: ok! }, true), 'On the beat: 128 beats a minute. Photos change on the beat.');
  assert.equal(beatLine({ state: 'found', grid: { ...ok!, confidence: 0.2 } }, true), 'This song has no steady beat, so photos change at an even pace.');
  assert.equal(beatLine({ state: 'none' }, true), 'This song has no steady beat, so photos change at an even pace.');
});

// W25 review 3: the line decided from the grid alone, while the plan fell back to an even pace when the beat did not fit.
test('the beat line follows what the plan did, not only the grid', async () => {
  const { beatLine } = await import('../reel-flow.ts');
  const { planReel } = await import('../reel-plan.ts');
  const photo = (i: number) => ({ uri: `content://p/${i}`, width: 4000, height: 3000, faces: [] });
  // The reviewer's case: a 30 s song at 60 beats a minute, Calm, 15 s, no title.
  const beats = Array.from({ length: 30 }, (_, i) => 0.31 + i);
  const grid = { bpm: 60, beats, downbeat: 0, confidence: 0.8, bestStartS: 0 };
  const planned = planReel(Array.from({ length: 6 }, (_, i) => photo(i)), { preset: 'calm', length: 15, title: null, song: { uri: 's', name: 'S', durationS: 30, grid } });
  assert.ok(planned.ok);
  assert.equal(planned.ok && planned.onBeat, false, 'the planner keeps an even pace here');
  const line = beatLine({ state: 'found', grid }, planned.ok && planned.onBeat);
  assert.doesNotMatch(line ?? '', /on the beat/i);
  assert.equal(line, '60 beats a minute, but the beat does not fit these photos and this length, so photos change at an even pace.');
  // And the screen passes the plan's answer in.
  const fs = await import('node:fs');
  const screen = fs.readFileSync(new URL('../../../../apps/design-editor-mobile/app/reel.tsx', import.meta.url), 'utf8');
  assert.match(screen, /beatLine\(beats, planned\?\.ok === true && planned\.onBeat\)/);
});
