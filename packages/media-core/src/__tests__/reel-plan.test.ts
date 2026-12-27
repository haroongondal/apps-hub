// The reel's timeline (reel-redesign.md P1-5, P2-1, P2-2, P3-3): sizes, crops, pan and zoom limits, transitions, beats, fades.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rng } from '../reel-pick.ts';
import {
  BEAT_CONFIDENCE, coverSize, ease, FACE_MARGIN, facesKept, lerpRect, MIN_SHOT_S, musicGainAt, OVERLAY_KINDS, planReel, PRESETS,
  rectAt, reelFrameAt, reelPhotoCount, reelProblem, rectOf, shotMotion, shotStarts, SIZES,
  type BeatGrid, type ReelPhoto, type ReelPreset, type Rect,
} from '../reel-plan.ts';
import type { ComposePlan } from '../types.ts';

const landscape = (i: number, faces: ReelPhoto['faces'] = []): ReelPhoto => ({ uri: `content://p/${i}`, width: 4000, height: 3000, faces });
const portrait = (i: number): ReelPhoto => ({ uri: `content://p/${i}`, width: 3000, height: 4000, faces: [] });
const photos = (n: number) => Array.from({ length: n }, (_, i) => (i % 2 ? portrait(i) : landscape(i, i % 3 === 0 ? [{ x: 0.7, y: 0.3, w: 0.1, h: 0.12 }] : [])));
const plan = (p: ReelPhoto[], o: Parameters<typeof planReel>[1]): ComposePlan => {
  const r = planReel(p, o);
  if (!r.ok) throw new Error(r.reason);
  return r.plan;
};
const inside = (r: Rect) => r.x >= -1e-4 && r.y >= -1e-4 && r.x + r.w <= 1 + 1e-4 && r.y + r.h <= 1 + 1e-4;

test('P1-5: 1080x1920 at the preset rate; a landscape photo is cropped to fill the frame around its face, never letterboxed', () => {
  const p = plan(photos(8), { preset: 'calm', length: 30 });
  assert.deepEqual([p.width, p.height, p.fps], [1080, 1920, 30]);
  assert.equal(plan(photos(8), { preset: 'upbeat', length: 30 }).fps, 60, 'Upbeat defaults to 60 fps (owner decision)');
  assert.equal(p.videoBps, Math.round(1080 * 1920 * 30 * 0.1));
  const size = coverSize(4000, 3000, 1080, 1920);
  assert.ok(Math.abs(size.w * 4000 / (size.h * 3000) - 1080 / 1920) < 1e-9, 'the crop has the frame\'s shape');
  const face = { x: 0.72, y: 0.3, w: 0.1, h: 0.12 };
  for (let seed = 1; seed <= 30; seed++) {
    const m = shotMotion(landscape(0, [face]), 1080, 1920, 3, PRESETS.calm, null, rng(seed));
    for (const r of [m.from, m.to]) {
      assert.ok(inside(r));
      assert.ok(Math.abs(r.w * 4000 / (r.h * 3000) - 1080 / 1920) < 1e-6);
      assert.ok(face.x >= r.x && face.x + face.w <= r.x + r.w, `seed ${seed}: the face is in the frame`);
    }
  }
  for (const size of Object.keys(SIZES) as (keyof typeof SIZES)[]) {
    const q = plan(photos(6), { preset: 'cinematic', length: 15, size });
    assert.deepEqual([q.width, q.height], [SIZES[size].width, SIZES[size].height]);
    assert.equal(reelProblem(q), null);
  }
});

// P2-1: 500 random photo sizes and face boxes; every frame's rectangle stays in the photo, and faces in view at the start stay
// FACE_MARGIN away from the edges at every frame; Calm never moves faster than its limit.
test('P2-1: the pan and zoom stays in the photo and keeps faces clear of the edges at every frame', () => {
  const r = rng(2026);
  for (let k = 0; k < 500; k++) {
    const w = 400 + Math.floor(r() * 5000), h = 400 + Math.floor(r() * 5000);
    const faces = Array.from({ length: Math.floor(r() * 4) }, () => {
      const fw = 0.04 + r() * 0.3, fh = 0.04 + r() * 0.3;
      return { x: r() * (1 - fw), y: r() * (1 - fh), w: fw, h: fh };
    });
    const preset = (['calm', 'upbeat', 'cinematic'] as ReelPreset[])[k % 3];
    const size = (['reel', 'post', 'square', 'wide'] as const)[k % 4];
    const dur = 0.6 + r() * 5;
    const m = shotMotion({ uri: 'x', width: w, height: h, faces }, SIZES[size].width, SIZES[size].height, dur, PRESETS[preset], null, r);
    const inView = faces.filter(f => f.x >= m.from.x && f.y >= m.from.y && f.x + f.w <= m.from.x + m.from.w && f.y + f.h <= m.from.y + m.from.h);
    const startOk = facesKept(m.from, inView);
    const frames = Math.round(dur * 30);
    for (let i = 0; i <= frames; i++) {
      const rect = lerpRect(m.from, m.to, ease(PRESETS[preset].ease, i / frames));
      assert.ok(inside(rect), `case ${k} frame ${i}: ${JSON.stringify(rect)}`);
      if (startOk) assert.ok(facesKept(rect, inView), `case ${k} frame ${i}: a face came within ${FACE_MARGIN} of the edge`);
    }
    if (preset === 'calm') {
      const c = (q: Rect) => [q.x + q.w / 2, q.y + q.h / 2];
      const [a, b] = [c(m.from), c(m.to)];
      const travel = (Math.hypot(a[0] - b[0], a[1] - b[1]) + Math.abs(m.from.w - m.to.w) / 2) / Math.min(m.from.w, m.to.w);
      assert.ok(travel <= PRESETS.calm.maxSpeed * dur + 1e-9, `case ${k}: too fast`);
    }
  }
});

test('P2-2: transitions never repeat back to back, at most three kinds, and every plan passes its own check', () => {
  const r = rng(77);
  for (let k = 0; k < 300; k++) {
    const preset = (['calm', 'upbeat', 'cinematic'] as ReelPreset[])[k % 3];
    const n = 1 + Math.floor(r() * 40);
    const length = ([15, 30, 60, 'fit'] as const)[k % 4];
    const title = k % 2 ? { text: 'Beach trip', sub: '3 to 6 Nov 2026' } : null;
    const q = plan(photos(n), { preset, length, title, seed: k + 1 });
    const kinds = q.reel!.transitions.map(t => t.kind);
    for (let i = 1; i < kinds.length; i++) assert.notEqual(kinds[i], kinds[i - 1], `case ${k}: ${kinds}`);
    assert.ok(new Set(kinds).size <= 3);
    assert.equal(reelProblem(q), null, `case ${k}`);
    for (const c of q.clips) assert.ok(c.outS - c.inS >= MIN_SHOT_S - 1e-9);
    const total = shotStarts(q).at(-1)! + q.clips.at(-1)!.outS;
    if (length !== 'fit' && n >= reelPhotoCount(preset, length, 40)) assert.ok(Math.abs(total - length) < 1.5, `case ${k}: ${total} for ${length}`);
    // Every cut lands on a frame.
    for (const s of shotStarts(q)) assert.ok(Math.abs(s * q.fps - Math.round(s * q.fps)) < 1e-6);
  }
});

test('the plan check refuses what the phone would refuse', () => {
  const good = plan(photos(5), { preset: 'calm', length: 15, title: { text: 'Hi', sub: '' } });
  const bad: [string, (p: ComposePlan) => void][] = [
    ['rect outside', p => { p.reel!.shots[1].to = [0.5, 0, 0.6, 1]; }],
    ['rect', p => { p.reel!.shots[1].from = [0, 0, Number.NaN, 1]; }],
    ['lengths', p => { p.reel!.shots.pop(); }],
    ['lengths', p => { p.reel!.transitions.push({ kind: 'cut', durS: 0 }); }],
    ['shot too short', p => { p.clips[2].outS = 0.3; }],
    ['transition too long', p => { p.reel!.transitions[1].durS = 9; }],
    ['title', p => { p.reel!.title!.text = 'x'.repeat(41); }],
    ['fades', p => { p.reel!.fadeOutS = 999; }],
    ['version', p => { (p.reel as { version: number }).version = 2; }],
  ];
  for (const [want, spoil] of bad) {
    const p = structuredClone(good);
    spoil(p);
    assert.equal(reelProblem(p), want);
  }
});

test('title card, ending and what is on screen at each moment', () => {
  const q = plan(photos(6), { preset: 'cinematic', length: 30, title: { text: 'Beach trip', sub: '3 to 6 Nov 2026' } });
  assert.equal(q.clips[0].uri, q.clips[1].uri, 'the title card sits on the hero photo');
  assert.equal(q.reel!.shots[0].title, true);
  assert.deepEqual(q.reel!.title, { text: 'Beach trip', sub: '3 to 6 Nov 2026', font: 'playfair', durS: q.clips[0].outS });
  const f0 = reelFrameAt(q, 0.05);
  assert.ok(f0.title && f0.title.alpha < 0.5, 'the title fades in');
  assert.ok(reelFrameAt(q, 1)!.title!.alpha === 1);
  const total = shotStarts(q).at(-1)! + q.clips.at(-1)!.outS;
  const end = reelFrameAt(q, total - 0.01);
  assert.ok(end.tint && end.tint.color === 'black' && end.tint.amount > 0.95, 'the ending dips to black');
  // Inside a crossfade or zoom the next shot comes in over the current one.
  const starts = shotStarts(q);
  q.reel!.transitions.forEach((t, i) => {
    if (!t.durS) return;
    const mid = starts[i + 1] - t.durS / 2;
    const f = reelFrameAt(q, mid);
    if (t.kind === 'crossfade') assert.ok(f.over && f.over.shot === i + 1 && f.over.alpha > 0.3 && f.over.alpha < 0.7);
    // The cut is seamless: the overlay's last frame is the next shot's first.
    if (OVERLAY_KINDS.includes(t.kind)) assert.deepEqual(reelFrameAt(q, starts[i + 1] - 1e-6).over!.rect, rectOf(q.reel!.shots[i + 1].from));
  });
});

// The review of 2026-12-27 measured frames that were fully white (Calm) between photos.
test('no style goes white or black between photos, and every ending fades to black', () => {
  for (const preset of ['calm', 'upbeat', 'cinematic'] as ReelPreset[]) for (let seed = 1; seed <= 20; seed++) {
    const q = plan(photos(12), { preset, length: 30, seed });
    const total = shotStarts(q).at(-1)! + q.clips.at(-1)!.outS;
    for (let t = 0; t < total - q.reel!.outro!.durS; t += 1 / q.fps) {
      const { tint } = reelFrameAt(q, t);
      assert.ok(!tint || tint.amount <= 0.25, `${preset} ${seed} at ${t}: ${tint?.color} ${tint?.amount}`);
    }
    assert.equal(q.reel!.outro!.color, 'black');
  }
});

test('a plan saved when styles still had fades through white or black shows a plain cut there', () => {
  const q = plan(photos(4), { preset: 'cinematic', length: 15 });
  for (const kind of ['dip-white', 'dip-black'] as const) {
    q.reel!.transitions = q.reel!.transitions.map(() => ({ kind, durS: 0.5 }));
    assert.equal(reelProblem(q), null);
    for (const s of shotStarts(q).slice(1)) for (const t of [s - 0.25, s - 0.01, s + 0.01]) assert.equal(reelFrameAt(q, t).tint, null);
  }
});

// The owner's tap (review of 2026-12-27): random pans and rises took the chosen point off the screen in a quarter of the reels.
test('a point chosen by a tap stays on screen for the whole of every shot, in every shape and style', () => {
  const sizes = Object.keys(SIZES) as (keyof typeof SIZES)[];
  const points = [{ x: 0.9, y: 0.5 }, { x: 0.02, y: 0.97 }, { x: 0.5, y: 0.1 }, { x: 1, y: 0 }];
  let shots = 0;
  const lost: string[] = [];
  for (const size of sizes) for (const preset of ['calm', 'upbeat', 'cinematic'] as ReelPreset[]) for (const [width, height] of [[4000, 3000], [3000, 4000], [1280, 591]]) for (let seed = 1; seed <= 60; seed++) {
    const salient = points[seed % points.length];
    const area = seed % 3 ? null : { x: 0, y: 0, w: 1, h: 1 };
    const q = plan(Array.from({ length: 5 }, (_, i) => ({ uri: `p${i}`, width, height, faces: [], salient, area })), { preset, size, length: 15, seed, title: { text: 'Trip', sub: '' } });
    q.clips.forEach((c, i) => {
      shots++;
      for (let k = 0; k <= 40; k++) {
        const r = rectAt(q, i, (k / 40) * c.outS);
        if (salient.x < r.x - 1e-3 || salient.x > r.x + r.w + 1e-3 || salient.y < r.y - 1e-3 || salient.y > r.y + r.h + 1e-3) { lost.push(`${size} ${preset} ${width}x${height} seed ${seed} shot ${i}`); break; }
      }
    });
  }
  assert.equal(lost.length, 0, `${lost.length} of ${shots} shots lose the point, first ${lost[0]}`);
});

// A steady 120 BPM grid with a little timing noise, the loudest part at 32 s.
function grid(bpm: number, seconds: number, noise = 0.005, seed = 1): BeatGrid {
  const r = rng(seed);
  const beat = 60 / bpm;
  const beats = Array.from({ length: Math.floor(seconds / beat) }, (_, i) => 0.31 + i * beat + (r() - 0.5) * 2 * noise);
  return { bpm, beats, downbeat: 2, confidence: 0.8, bestStartS: 32 };
}

test('P3-3: on the beat every cut or transition midpoint lands on a beat, the end on a bar, every shot at least 0.6 s', () => {
  for (const bpm of [70, 100, 128, 174]) for (const preset of ['calm', 'upbeat', 'cinematic'] as ReelPreset[]) for (const fps of [30, 60] as const) {
    const g = grid(bpm, 200, 0.004, bpm);
    const r = planReel(photos(30), { preset, length: 30, fps, title: { text: 'Party', sub: '' }, song: { uri: 'content://song', name: 'Song', durationS: 200, grid: g } });
    assert.ok(r.ok && r.onBeat, `${bpm} ${preset}`);
    const q = r.plan;
    const s0 = q.music[0].inS;
    const starts = shotStarts(q);
    const beatsInReel = g.beats.map(b => b - s0);
    const near = (t: number) => Math.min(...beatsInReel.map(b => Math.abs(b - t)));
    q.reel!.transitions.forEach((t, i) => {
      const mid = OVERLAY_KINDS.includes(t.kind) ? starts[i + 1] - t.durS / 2 : starts[i + 1];
      assert.ok(near(mid) <= 1 / fps + 1e-6, `${bpm} ${preset} ${fps}: cut ${i} (${t.kind}) is ${near(mid)} s off the beat`);
    });
    const total = starts.at(-1)! + q.clips.at(-1)!.outS;
    const barStarts = g.beats.filter((_, i) => (i - g.downbeat) % 4 === 0 && i >= g.downbeat).map(b => b - s0);
    assert.ok(Math.min(...barStarts.map(b => Math.abs(b - total))) <= 1 / fps + 1e-6, `${bpm} ${preset}: the reel ends off the bar`);
    assert.ok(barStarts.some(b => Math.abs(b) < 1e-3), 'the song starts on a bar');
    for (const c of q.clips) assert.ok(c.outS >= MIN_SHOT_S - 1e-6, `${bpm} ${preset}: ${c.outS}`);
    assert.ok(Math.abs(s0 - 32) < 4 * 60 / bpm + 1e-6 && s0 <= 32 + 1e-6, 'the song starts at the bar before its loudest part');
    assert.equal(reelProblem(q), null);
  }
  // No steady beat: even shots, and the plan says so.
  const weak = planReel(photos(10), { preset: 'upbeat', length: 15, song: { uri: 's', name: 'S', durationS: 60, grid: { ...grid(120, 60), confidence: BEAT_CONFIDENCE - 0.01 } } });
  assert.ok(weak.ok && !weak.onBeat);
});

test('music: starts at the best part unless asked, fades in and out, never longer than the reel', () => {
  const g = grid(120, 120);
  const q = plan(photos(8), { preset: 'calm', length: 30, song: { uri: 's', name: 'S', durationS: 120, grid: g } });
  const m = q.music[0];
  const total = shotStarts(q).at(-1)! + q.clips.at(-1)!.outS;
  assert.ok(Math.abs((m.outS - m.inS) - total) < 1e-3);
  assert.equal(musicGainAt(q, 0), 0);
  assert.equal(musicGainAt(q, 0.2), 0.5);
  assert.equal(musicGainAt(q, 5), 1);
  assert.ok(Math.abs(musicGainAt(q, total - 0.75) - 0.5) < 1e-6);
  const fromStart = plan(photos(8), { preset: 'calm', length: 30, song: { uri: 's', name: 'S', durationS: 120, grid: g, fromStart: true } });
  assert.ok(fromStart.music[0].inS < 2.5);
  const short = plan(photos(8), { preset: 'calm', length: 30, song: { uri: 's', name: 'S', durationS: 10 } });
  assert.ok(short.music[0].outS <= 10 && short.reel!.fadeOutS <= 10 / 3 + 1e-9);
  assert.deepEqual(plan(photos(3), { preset: 'calm', length: 15 }).music, []);
});

// Before, a reel longer than its song went silent when the song ended, and on the beat it was cut to the song's length.
test('a song shorter than the reel starts again, with no gap, no second fade and the reel at its full length', () => {
  const songs = { evenPace: null, onTheBeat: { ...grid(120, 49.5, 0), bestStartS: 20 } };
  for (const [name, g] of Object.entries(songs)) for (const length of [30, 60] as const) {
    const q = plan(photos(20), { preset: 'calm', length, song: { uri: 's', name: 'S', durationS: 49.5, grid: g } });
    const total = shotStarts(q).at(-1)! + q.clips.at(-1)!.outS;
    assert.ok(Math.abs(total - length) < 2.5, `${name}: ${total} for ${length}`);
    let at = 0;
    for (const [i, m] of q.music.entries()) {
      assert.equal(Math.round(m.startS * 1000), at, `${name}: piece ${i} starts where the one before ends`);
      assert.ok(m.inS >= 0 && m.outS <= 49.5 && (i === 0 || m.inS === 0) && (i === q.music.length - 1 || m.outS === 49.5), `${name} ${i}`);
      at += Math.round(m.outS * 1000) - Math.round(m.inS * 1000);
    }
    assert.ok(Math.abs(at / 1000 - total) < 0.51, `${name}: ${at / 1000} s of music in ${total} s`);
    if (q.music.length > 1) assert.equal(musicGainAt(q, q.music[1].startS), 1, 'full sound where it starts again');
    assert.ok(musicGainAt(q, at / 1000 - 0.1) < 0.1, 'one fade out, at the end');
    assert.equal(reelProblem(q), null);
  }
  assert.ok(plan(photos(20), { preset: 'calm', length: 60, song: { uri: 's', name: 'S', durationS: 49.5 } }).music.length > 1);
});

test('a song that is long enough is not started again: it starts early enough to last', () => {
  const q = plan(photos(20), { preset: 'calm', length: 60, song: { uri: 's', name: 'S', durationS: 70, grid: { ...grid(100, 70), bestStartS: 38 } } });
  assert.equal(q.music.length, 1);
  const total = shotStarts(q).at(-1)! + q.clips.at(-1)!.outS;
  assert.ok(Math.abs(total - 60) < 2.5, `a reel of ${total} s where 60 was asked for`);
  assert.ok(Math.abs(q.music[0].outS - q.music[0].inS - total) < 0.01, `${q.music[0].outS - q.music[0].inS} s of music in ${total} s`);
});

test('the song\'s own volume goes into the plan, and a sound of a moment does not make hundreds of pieces', () => {
  assert.equal(plan(photos(8), { preset: 'calm', length: 30, song: { uri: 's', name: 'S', durationS: 120, volume: 0.5 } }).music[0].volume, 0.5);
  assert.ok(plan(photos(40), { preset: 'calm', length: 'fit', song: { uri: 's', name: 'S', durationS: 1 } }).music.length <= 20);
});

test('photo counts per preset and length', () => {
  assert.equal(reelPhotoCount('calm', 30, 100), 8);
  assert.equal(reelPhotoCount('upbeat', 30, 100), 29);
  assert.equal(reelPhotoCount('cinematic', 60, 100), 23);
  assert.equal(reelPhotoCount('upbeat', 60, 100), 40);
  assert.equal(reelPhotoCount('calm', 'fit', 17), 17);
  assert.equal(reelPhotoCount('upbeat', 30, 4), 4);
  assert.equal(planReel([], { preset: 'calm', length: 15 }).ok, false);
});

test('the title card keeps the hero photo\'s faces in the frame', () => {
  const hero = landscape(0, [{ x: 0.62, y: 0.3, w: 0.09, h: 0.13 }, { x: 0.76, y: 0.34, w: 0.08, h: 0.12 }]);
  const q = plan([hero, ...photos(5)], { preset: 'calm', length: 30, title: { text: 'Lahore trip', sub: '' } });
  const s = q.reel!.shots[0];
  assert.equal(s.title, true);
  for (const r of [rectOf(s.from), rectOf(s.to)]) assert.ok(facesKept(r, hero.faces!), JSON.stringify(r));
});

test('on the beat with few photos, shots hold more beats so the reel still fills most of its length', () => {
  const g = grid(120, 120);
  const r = planReel(photos(8), { preset: 'upbeat', length: 30, song: { uri: 's', name: 'S', durationS: 120, grid: g } });
  assert.ok(r.ok && r.onBeat);
  assert.ok(r.lengthS >= 22 && r.lengthS <= 32, `${r.lengthS}`);
  assert.equal(reelProblem(r.plan), null);
});

test('Wave 25: a fixed-length reel on the beat ends on the bar nearest its length, or a phrase start within 2 s', () => {
  for (const bpm of [70, 100, 128, 174]) for (const length of [15, 30, 60] as const) for (const preset of ['calm', 'upbeat', 'cinematic'] as ReelPreset[]) {
    const g = grid(bpm, 200, 0.004, bpm + length);
    const r = planReel(photos(40), { preset, length, fps: 30, title: { text: 'Party', sub: '' }, song: { uri: 's', name: 'S', durationS: 200, grid: g } });
    assert.ok(r.ok && r.onBeat, `${bpm} ${length} ${preset}`);
    const barS = 4 * 60 / bpm;
    const off = Math.abs(r.lengthS - length);
    assert.ok(off <= Math.max(barS / 2, Math.min(barS, 2)) + 2 / 30, `${bpm} ${length} ${preset}: ${r.lengthS.toFixed(2)} s`);
    assert.ok(r.lengthS <= length + barS, 'never more than a bar over');
    for (const c of r.plan.clips) assert.ok(c.outS >= MIN_SHOT_S - 1e-6);
    assert.equal(reelProblem(r.plan), null);
  }
});

test('Wave 25: Upbeat whips only on the beat; a whip slides the blurred next photo in and lifts the light at its middle', () => {
  const g = grid(128, 200, 0.003, 5);
  const on = plan(photos(30), { preset: 'upbeat', length: 30, seed: 3, song: { uri: 's', name: 'S', durationS: 200, grid: g } });
  const off = plan(photos(30), { preset: 'upbeat', length: 30, seed: 3 });
  const kinds = on.reel!.transitions.map(t => t.kind);
  assert.ok(kinds.includes('whip'), kinds.join());
  assert.ok(!kinds.includes('slide'));
  assert.ok(!off.reel!.transitions.some(t => t.kind === 'whip'));
  const i = kinds.indexOf('whip');
  const t = on.reel!.transitions[i];
  assert.ok(t.durS > 0 && t.durS <= 0.2 + 1e-9);
  const end = shotStarts(on)[i + 1];
  const at = (u: number) => reelFrameAt(on, end - t.durS + u * t.durS);
  assert.equal(at(0.05).over?.blur, 0);
  assert.equal(at(0.5).over?.blur, 1);
  assert.ok(Math.abs(at(0.5).over!.dx - 0.5) < 0.1);
  assert.deepEqual(reelFrameAt(on, end - t.durS / 2).tint, { color: 'white', amount: 0.25 });
  assert.equal(at(0.05).tint, null);
  assert.ok(at(0.97).over!.dx < 0.05);
});
