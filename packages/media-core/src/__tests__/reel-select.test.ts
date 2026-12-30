// Reel photo selection (reel-redesign.md P1-1, P1-2, P1-4): hard excludes, scores, moments, picks, swaps and the owner's rules.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseReelQuery } from '../reel.ts';
import { busyDays, moments, suggestReels, trips } from '../reel-moments.ts';
import { leftOutText, movePick, NEAR_COSINE, NEAR_MS, pickReel, rng, shares, similarity, swapChoices, swapPick } from '../reel-pick.ts';
import { EMPTY_PREFS, MAX_LIKE, neverFolder, neverKind, neverLike, parseReelPrefs, prefsText, rulesOf } from '../reel-prefs.ts';
import { folderName, hardExclude, lookKind, REASON_TEXT, scoreContext, scorePhoto, vecFromBase64, vecToBase64, type LeftOutReason, type ReelCandidate } from '../reel-score.ts';
import { BAD_KINDS, makeCandidates, vec } from './reel-fixtures.ts';

const photo = (over: Partial<ReelCandidate> = {}): ReelCandidate => ({
  uri: 'content://media/external/images/media/1', takenAt: 0, width: 4000, height: 3000, mime: 'image/jpeg', folder: 'DCIM/Camera/',
  camera: true, screenSized: false, sharpness: 400, pixels: null, kinds: null, relevance: null, verdict: null, vec: null, faces: [], ...over,
});
const K = (o: Partial<Record<'document' | 'screen' | 'graphic' | 'people' | 'place' | 'event', number>>) => ({ document: 0, screen: 0, graphic: 0, people: 0, place: 0, event: 0, ...o });

test('folders, screen-sized pictures and tiny images never go in a reel', () => {
  assert.equal(hardExclude(photo({ folder: 'Pictures/Screenshots/' })), 'screenshot');
  assert.equal(hardExclude(photo({ folder: 'DCIM/Screenshots' })), 'screenshot');
  assert.equal(hardExclude(photo({ folder: 'Movies/Screen recordings/' })), 'screenshot');
  assert.equal(hardExclude(photo({ folder: 'Android/media/com.whatsapp/WhatsApp/Media/WhatsApp Documents/' })), 'document');
  assert.equal(hardExclude(photo({ folder: 'WhatsApp/Media/WhatsApp Stickers/' })), 'document');
  assert.equal(hardExclude(photo({ folder: 'Download/' })), 'document');
  assert.equal(hardExclude(photo({ folder: 'Pictures/Receipts/' })), 'document');
  assert.equal(hardExclude(photo({ folder: 'Documents/CamScanner/' })), 'document');
  assert.equal(hardExclude(photo({ folder: 'Movies/Design Editor/' })), 'own');
  assert.equal(hardExclude(photo({ folder: 'Pictures/Design Editor/' })), 'own');
  assert.equal(hardExclude(photo({ screenSized: true, mime: 'image/png', camera: false })), 'screenshot');
  assert.equal(hardExclude(photo({ screenSized: true, mime: 'image/png', camera: true })), null, 'a camera PNG of that size is a photo');
  assert.equal(hardExclude(photo({ width: 800, height: 539 })), 'small');
  assert.equal(hardExclude(photo({ width: 1280, height: 591 })), null, 'the size WhatsApp sends a wide phone photo at');
  assert.equal(hardExclude(photo({ width: 1080, height: 1080, area: { x: 0, y: 0.3, w: 1, h: 0.4 } })), 'small', 'what is left between the black bars counts');
  assert.equal(hardExclude(photo({ folder: 'DCIM/Camera/' })), null);
  assert.equal(hardExclude(photo({ folder: 'WhatsApp/Media/WhatsApp Images/' })), null);
  assert.equal(folderName('WhatsApp/Media/WhatsApp Images/'), 'WhatsApp Images');
});

test('CLIP kinds: a receipt, a screen and a meme go; a face lifts the bar; without CLIP the pixels decide', () => {
  assert.equal(hardExclude(photo({ kinds: K({ document: 0.7 }) })), 'document');
  assert.equal(hardExclude(photo({ camera: false, kinds: K({ screen: 0.5, document: 0.2 }) })), 'screenshot');
  assert.equal(hardExclude(photo({ kinds: K({ graphic: 0.45, document: 0.2 }) })), 'graphic');
  assert.equal(hardExclude(photo({ kinds: K({ document: 0.59, people: 0.4 }) })), null);
  // A family dinner with the bill in view: faces keep it unless CLIP is very sure.
  const face = [{ x: 0.4, y: 0.3, w: 0.1, h: 0.1 }];
  assert.equal(hardExclude(photo({ faces: face, kinds: K({ document: 0.7 }) })), null);
  // However sure CLIP is, a photo with a face is a document only when text covers it; then the face changes nothing.
  const page = { paper: 0.6, colour: 6, edges: 0.3, rhythm: 0.8, flat: 0.4 };
  const skin = { paper: 0.1, colour: 32, edges: 0.1, rhythm: 0.2, flat: 0.3 };
  for (const pixels of [skin, null]) assert.equal(hardExclude(photo({ faces: face, pixels, kinds: K({ document: 0.95 }) })), null);
  assert.equal(hardExclude(photo({ faces: face, pixels: page, kinds: K({ document: 0.7 }) })), 'document');
  const never = { folders: [], kinds: ['documents' as const], like: [] };
  assert.equal(hardExclude(photo({ faces: face, pixels: skin, kinds: K({ document: 0.5 }) }), never), null, 'nor for "never pick documents"');
  // No CLIP: a white page with lines of text is a document; a flat picture with no camera behind it is a graphic.
  assert.equal(lookKind(photo({ pixels: { paper: 0.6, colour: 6, edges: 0.3, rhythm: 0.8, flat: 0.4 } })), 'document');
  assert.equal(lookKind(photo({ pixels: { paper: 0.6, colour: 40, edges: 0.3, rhythm: 0.8, flat: 0.4 } })), null, 'a white wedding dress is colourful');
  assert.equal(lookKind(photo({ camera: false, pixels: { paper: 0.1, colour: 30, edges: 0.1, rhythm: 0.2, flat: 0.8 } })), 'graphic');
  assert.equal(lookKind(photo({ camera: true, pixels: { paper: 0.1, colour: 30, edges: 0.1, rhythm: 0.2, flat: 0.8 } })), null, 'a camera photo of a blue sky is flat but real');
});

test('a photo the camera took is never called a screenshot', () => {
  const screen = K({ screen: 0.7, graphic: 0.1, place: 0.2 });
  assert.equal(hardExclude(photo({ camera: false, folder: 'WhatsApp/Media/WhatsApp Images/', kinds: screen })), 'screenshot');
  assert.equal(hardExclude(photo({ kinds: screen })), null, 'an ordinary photo, or one of a screen');
  assert.equal(lookKind(photo({ kinds: screen })), null, 'so its sheet does not offer "never pick screenshots" either');
  assert.equal(hardExclude(photo({ kinds: screen, verdict: { blurry: false, dark: true, group: null, best: false } })), 'dark', 'a nearly black photo');
  assert.equal(hardExclude(photo({ kinds: screen }), { folders: [], kinds: ['screenshots'], like: [] }), null, 'nor does "never pick screenshots" take it');
  assert.equal(hardExclude(photo({ kinds: K({ document: 0.5, screen: 0.2 }) })), 'document', 'a receipt the camera took is still one');
  const pair = [photo({ uri: 'screen', kinds: screen }), photo({ uri: 'street', kinds: K({ place: 1 }) })];
  const ctx = scoreContext(pair);
  assert.ok(scorePhoto(pair[0], ctx) < scorePhoto(pair[1], ctx) - 1, 'a photo of a screen ranks far below');
});

test('Clean up verdicts and the owner rules', () => {
  assert.equal(hardExclude(photo({ verdict: { blurry: true, dark: false, group: null, best: false } })), 'blurry');
  assert.equal(hardExclude(photo({ verdict: { blurry: false, dark: true, group: null, best: false } })), 'dark');
  const r = rng(3);
  const v = vec(r);
  const rules = { folders: ['WhatsApp/Media/WhatsApp Images'], kinds: ['documents' as const], like: [v] };
  assert.equal(hardExclude(photo({ folder: 'WhatsApp/Media/WhatsApp Images/' }), rules), 'never-folder');
  assert.equal(hardExclude(photo({ kinds: K({ document: 0.7 }) }), rules), 'never-kind');
  assert.equal(hardExclude(photo({ kinds: K({ document: 0.4, place: 0.6 }) }), rules), 'never-kind', 'never documents also takes a likely one');
  assert.equal(hardExclude(photo({ vec: v }), rules), 'like-this');
  assert.equal(hardExclude(photo({ vec: vec(r) }), rules), null);
});

test('scores: people over places over plain photos, relevance first, a receipt-like photo pays', () => {
  const cands = [
    photo({ uri: 'a', faces: [{ x: 0.3, y: 0.3, w: 0.1, h: 0.1 }, { x: 0.5, y: 0.3, w: 0.1, h: 0.1 }], kinds: K({ people: 0.6, event: 0.2 }) }),
    photo({ uri: 'b', kinds: K({ place: 0.7 }) }),
    photo({ uri: 'c', camera: false, kinds: K({ place: 0.2, people: 0.1 }) }),
    photo({ uri: 'd', kinds: K({ place: 0.3, document: 0.3 }) }),
  ];
  const ctx = scoreContext(cands);
  const s = cands.map(c => scorePhoto(c, ctx));
  assert.ok(s[0] > s[1] && s[1] > s[2], `${s}`);
  assert.ok(s[3] < s[1], 'the document penalty');
  const rel = cands.map((c, i) => ({ ...c, relevance: i === 2 ? 0.3 : 0.1 }));
  const ctx2 = scoreContext(rel);
  assert.ok(scorePhoto(rel[2], ctx2) - scorePhoto(cands[2], ctx) > 0.9, 'the best match for the words gains the whole relevance weight');
});

test('a portrait CLIP took for a document scores like any other portrait', () => {
  const face = [{ x: 0.3, y: 0.2, w: 0.3, h: 0.3 }];
  const [plain, doubted] = [K({ people: 0.2 }), K({ people: 0.2, document: 0.8 })].map(kinds => photo({ faces: face, kinds }));
  const ctx = scoreContext([plain, doubted]);
  assert.equal(scorePhoto(doubted, ctx), scorePhoto(plain, ctx));
});

// P1-1: 200 synthetic rows per seed; no receipt, document, screenshot or meme is ever picked, with or without CLIP, for a date
// query (no relevance), a words query (receipts ranked high for "dinner") and both.
test('P1-1: no receipt, document, screenshot or meme is picked for any query shape', () => {
  for (let seed = 1; seed <= 60; seed++) {
    for (const clip of [true, false]) {
      const base = makeCandidates(200, { seed, clip });
      const shapes = [
        base,
        base.map((c, i) => ({ ...c, relevance: c.kind === 'receipt' ? 0.32 : 0.2 + (i % 7) / 100 })),
        base.filter((_, i) => i % 3 !== 0).map(c => ({ ...c, relevance: c.kind === 'people' ? 0.3 : 0.22 })),
      ];
      for (const cands of shapes) {
        for (const count of [8, 28, 40]) {
          const r = pickReel(cands, { count });
          const kinds = new Map(cands.map(c => [c.uri, c.kind]));
          const bad = r.picks.filter(u => BAD_KINDS.includes(kinds.get(u)!));
          assert.deepEqual(bad, [], `seed ${seed} clip ${clip} count ${count}: ${bad.map(u => kinds.get(u))}`);
          assert.equal(new Set(r.picks).size, r.picks.length);
          assert.ok(r.picks.length <= count);
        }
      }
    }
  }
});

// P1-2: every moment with a photo above the median gets a pick; no two picks within 90 s are near copies.
test('P1-2: coverage of strong moments and no near copies', () => {
  for (let seed = 1; seed <= 80; seed++) {
    const cands = makeCandidates(160, { seed });
    const r = pickReel(cands, { count: 30 });
    const by = new Map(cands.map(c => [c.uri, c]));
    const usable = [...r.momentOf.keys()].map(u => by.get(u)!);
    const scores = [...r.scores.values()].sort((a, b) => a - b);
    const med = scores[scores.length >> 1];
    const momentsWithStrong = new Set(usable.filter(c => r.scores.get(c.uri)! > med).map(c => r.momentOf.get(c.uri)));
    const covered = new Set(r.picks.map(u => r.momentOf.get(u)));
    if (momentsWithStrong.size <= 30) for (const m of momentsWithStrong) assert.ok(covered.has(m), `seed ${seed}: moment ${m} has no pick`);
    const picks = r.picks.map(u => by.get(u)!);
    for (let i = 0; i < picks.length; i++) for (let j = i + 1; j < picks.length; j++) {
      const near = Math.abs(picks[i].takenAt - picks[j].takenAt) <= NEAR_MS;
      assert.ok(!(near && similarity(picks[i], picks[j]) >= NEAR_COSINE), `seed ${seed}: near copies ${picks[i].uri} ${picks[j].uri}`);
    }
  }
});

test('the hero opens, a group photo closes, the rest run in time order; picks are repeatable and Shuffle changes them', () => {
  const cands = makeCandidates(120, { seed: 7 });
  const a = pickReel(cands, { count: 12 });
  const b = pickReel(cands, { count: 12 });
  assert.deepEqual(a.picks, b.picks);
  const by = new Map(cands.map(c => [c.uri, c]));
  const middle = a.picks.slice(1, -1).map(u => by.get(u)!.takenAt);
  assert.deepEqual(middle, [...middle].sort((x, y) => x - y));
  assert.ok((by.get(a.picks[0])!.faces?.length ?? 0) > 0, 'a people photo opens');
  const shuffled = pickReel(cands, { count: 12, seed: 99 });
  assert.notDeepEqual(new Set(shuffled.picks), new Set(a.picks));
});

test('the owner: removed photos stay out, Use it anyway brings a left-out one in, Swap offers the same moment first', () => {
  const cands = makeCandidates(120, { seed: 11 });
  const first = pickReel(cands, { count: 10 });
  const gone = first.picks[3];
  const again = pickReel(cands, { count: 10, removed: [gone] });
  assert.ok(!again.picks.includes(gone) && !again.leftOut.some(l => l.uri === gone));
  const receipt = first.leftOut.find(l => l.reason === 'document')!;
  assert.ok(receipt, 'a receipt was left out');
  const forced = pickReel(cands, { count: 10, forced: [receipt.uri] });
  assert.ok(forced.picks.includes(receipt.uri) && !forced.leftOut.some(l => l.uri === receipt.uri));
  const choices = swapChoices(cands, first, first.picks[2]);
  assert.ok(choices.length > 0 && choices.length <= 6);
  for (const u of choices) assert.ok(!first.picks.includes(u) && first.momentOf.has(u));
  const m = first.momentOf.get(first.picks[2]);
  if (choices.length) assert.equal(first.momentOf.get(choices[0]), m, 'the best swap is from the same moment');
  const swapped = swapPick(first.picks, first.picks[2], choices[0]);
  assert.equal(swapped[2], choices[0]);
  assert.deepEqual(movePick(['a', 'b', 'c'], 'b', -1), ['b', 'a', 'c']);
  assert.deepEqual(movePick(['a', 'b', 'c'], 'c', 1), ['a', 'b', 'c']);
});

test('left out: every photo is named as what it was, in plain words', () => {
  const left = (...reasons: LeftOutReason[]) => leftOutText(reasons.map((reason, i) => ({ uri: `${i}`, reason })));
  assert.equal(left('graphic'), 'Left out 1 meme or graphic.');
  assert.equal(left('blurry', 'document', 'screenshot', 'document', 'never-folder'), 'Left out 1 screenshot, 2 receipts or documents, 1 blurry photo and 1 you never pick.');
  assert.equal(left('dark', 'dark', 'small', 'repeat', 'own'), 'Left out 1 picture made by Design Editor, 1 photo too small for a video, 2 too dark or bright photos and 1 repeat photo.');
  assert.equal(left('never-folder', 'never-kind', 'like-this'), 'Left out 3 you never pick.', 'one count, whichever rule it was');
  assert.equal(left(), null);
  for (const reason of Object.keys(REASON_TEXT) as LeftOutReason[]) assert.match(left(reason)!, /^Left out 1 [a-z]/, reason);
});

test('shares: sqrt-weighted, a pick for every strong moment, never more than a moment holds, totals add up', () => {
  const r = rng(5);
  for (let k = 0; k < 400; k++) {
    const sizes = Array.from({ length: 1 + Math.floor(r() * 12) }, () => Math.floor(r() * 30));
    const strong = sizes.map(() => r() < 0.6);
    const n = Math.floor(r() * 45);
    const q = shares(sizes, strong, n);
    const room = sizes.reduce((a, b) => a + b, 0);
    assert.equal(q.reduce((a, b) => a + b, 0), Math.min(n, room), `${sizes} ${n} -> ${q}`);
    q.forEach((v, i) => assert.ok(v >= 0 && v <= sizes[i]));
    const strongCount = sizes.filter((s, i) => strong[i] && s > 0).length;
    if (n >= strongCount) sizes.forEach((s, i) => { if (strong[i] && s > 0) assert.ok(q[i] >= 1); });
  }
  assert.deepEqual(shares([100, 1], [true, true], 10), [9, 1], 'one busy hour cannot take the whole reel');
});

test('moments, busy days, trips and suggested reels', () => {
  const h = 3_600_000;
  const t0 = new Date(2026, 10, 1, 10).getTime();
  assert.deepEqual(moments([t0, t0 + 60_000, t0 + 5 * h, t0 + 5 * h + 1000]), [[0, 1], [2, 3]]);
  assert.deepEqual(moments([]), []);
  // Quiet days with 2 photos; 3 to 5 Nov busy (30 a day): one trip.
  const times: number[] = [];
  for (let d = 1; d <= 25; d++) {
    const n = d >= 3 && d <= 5 ? 30 : d === 20 ? 25 : 2;
    for (let k = 0; k < n; k++) times.push(new Date(2026, 10, d, 9, k * 10).getTime());
  }
  assert.equal(busyDays(times).length, 4);
  const [trip] = trips(times);
  assert.deepEqual([trip.fromMs, trip.toMs, trip.count], [new Date(2026, 10, 3).getTime(), new Date(2026, 10, 6).getTime(), 90]);
  const now = new Date(2026, 10, 25, 15);
  const chips = suggestReels(times, now);
  assert.ok(chips.length >= 2 && chips.length <= 4);
  assert.equal(chips[0].label, 'Trip, 3 Nov to 5 Nov · 90 photos');
  for (const c of chips) {
    const q = parseReelQuery(c.query, now);
    assert.ok(q.window, c.query);
    const inside = times.filter(t => t >= q.window!.fromMs && t < q.window!.toMs).length;
    assert.equal(inside, c.count, `${c.label}: the query finds the same photos`);
  }
});

test('P1-4: reel-prefs.json is read as untrusted input; the newest 200 look-alikes are kept', () => {
  for (const bad of ['', 'null', '[]', '{"version":2,"folders":["x"]}', '{"version":1,"folders":"x"}', '{', '{"version":"1"}']) {
    const p = parseReelPrefs(bad);
    assert.deepEqual(p, EMPTY_PREFS, bad);
  }
  const mixed = parseReelPrefs(JSON.stringify({ version: 1, folders: ['DCIM/Camera/', 7, '', 'a\u0000b', 'x'.repeat(300)], kinds: ['documents', 'cats', 'graphics'], like: ['!!', 'AAAA', vecToBase64(new Int8Array(512).fill(3))] }));
  assert.deepEqual(mixed.folders, ['DCIM/Camera', 'ab']);
  assert.deepEqual(mixed.kinds, ['documents', 'graphics']);
  assert.equal(mixed.like.length, 1);
  let p = EMPTY_PREFS;
  for (let i = 0; i < 230; i++) p = neverLike(p, new Int8Array(512).fill((i % 250) - 125));
  assert.equal(p.like.length, MAX_LIKE);
  assert.equal(vecFromBase64(p.like[0])![0], 30 - 125, 'the oldest 30 went first');
  const round = parseReelPrefs(prefsText(neverKind(neverFolder(p, 'WhatsApp/Media/WhatsApp Images/'), 'screenshots')));
  assert.deepEqual(round.folders, ['WhatsApp/Media/WhatsApp Images']);
  assert.deepEqual(round.kinds, ['screenshots']);
  assert.equal(rulesOf(round).like.length, MAX_LIKE);
  const long = JSON.stringify({ version: 1, folders: [], kinds: [], like: Array.from({ length: 260 }, (_, i) => vecToBase64(new Int8Array(512).fill(i % 100))) });
  assert.equal(parseReelPrefs(long).like.length, MAX_LIKE);
});

test('review W24-1: two forced photos from one repeat group are both in the reel; neither is left out as a repeat', () => {
  const g = { blurry: false, dark: false, group: 'g1', best: false };
  const cands = [1, 2, 3, 4].map(i => photo({ uri: `u${i}`, takenAt: i * 3_600_000, sharpness: 100 * i, verdict: { ...g, best: i === 4 } }));
  const r = pickReel(cands, { count: 6, forced: ['u3', 'u2'] });
  assert.ok(r.picks.includes('u2') && r.picks.includes('u3'), JSON.stringify(r.picks));
  assert.ok(!r.leftOut.some(l => l.uri === 'u2' || l.uri === 'u3'), JSON.stringify(r.leftOut));
  // The forced copies stand for their group: its other copies are repeats.
  assert.deepEqual(r.leftOut.filter(l => l.reason === 'repeat').map(l => l.uri), ['u1', 'u4']);
  // One forced copy in a group with no other forced copy works the same way.
  const one = pickReel(cands, { count: 6, forced: ['u2'] });
  assert.ok(one.picks.includes('u2'));
  assert.deepEqual(one.leftOut.map(l => l.uri), ['u1', 'u3', 'u4']);
});

test('review W24-7: folder words count only as whole words, so Scandinavia and Documentary photos stay in', () => {
  assert.equal(hardExclude(photo({ folder: 'Pictures/Scandinavia 2024/' })), null);
  assert.equal(hardExclude(photo({ folder: 'DCIM/Documentary shoot/' })), null);
  assert.equal(hardExclude(photo({ folder: 'Pictures/Stickerbook party/' })), null);
  assert.equal(hardExclude(photo({ folder: 'Pictures/My Scans/' })), 'document');
  assert.equal(hardExclude(photo({ folder: 'Pictures/Invoices 2024/' })), 'document');
  assert.equal(hardExclude(photo({ folder: 'Pictures/old-receipt/' })), 'document');
  assert.equal(hardExclude(photo({ folder: 'Pictures/Stickers/' })), 'document');
});

test('review W24-5: chips count every photo per day, so a 30-photo weekend among thousands is offered with its count', async () => {
  const { suggestReelsFromDays, dayCountsFrom } = await import('../reel-moments.ts');
  const now = new Date(2026, 10, 25, 12); // a Wednesday
  const days = [];
  for (let d = 1; d <= 80; d++) days.push({ day: new Date(2026, 10, 25 - d).getTime(), count: 40 });
  // Last weekend (Sat 21, Sun 22 Nov, as parseReelQuery reads it) holds 30 photos.
  for (const d of days) if (d.day === new Date(2026, 10, 21).getTime() || d.day === new Date(2026, 10, 22).getTime()) d.count = 15;
  const chips = suggestReelsFromDays(dayCountsFrom(days), now);
  const weekend = chips.find(c => c.query === 'last weekend');
  assert.equal(weekend?.count, 30);
  assert.equal(chips.find(c => c.query === 'this month')?.count, 24 * 40 - 50);
  assert.deepEqual(dayCountsFrom([{ day: Number.NaN, count: 2 }, { day: 5, count: -1 }, { day: 0, count: 1.5 }, 'x']), []);
});
