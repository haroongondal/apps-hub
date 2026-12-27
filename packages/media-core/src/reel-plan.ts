// A reel's timeline: shot lengths (even or on the song's beat), a face-aware pan or zoom per photo, transitions, the title card, the
// ending, the music's start and fades. It becomes a compose plan with a `reel` block (types.ts), which the phone's ComposeBuilder
// turns into the same Media3 composition for the preview and the export (reel-redesign.md, sections 5 and 6).
import { rng } from './reel-pick.ts';
import type { Box } from './reel-score.ts';
import type { ComposeClip, ComposeMusic, ComposePlan, ReelBlock, ReelEase, ReelLook, ReelTransitionKind } from './types.ts';

export type ReelPreset = 'calm' | 'upbeat' | 'cinematic';
export type ReelSize = 'reel' | 'post' | 'square' | 'wide';
export type ReelLength = 15 | 30 | 60 | 'fit';
export type ReelFont = 'atkinson' | 'atkinson-bold' | 'playfair';

export interface Rect { x: number; y: number; w: number; h: number }

export interface PresetSpec {
  label: string;
  shotS: number; // average shot when there is no beat
  pattern: number[]; // relative shot lengths, repeated (the hero shot is the first)
  beats: number[]; // shot lengths in beats, in turn
  heroBeats: number;
  zoom: number; // end scale of the pan and zoom
  ease: ReelEase;
  transitions: ReelTransitionKind[];
  beatTransitions?: ReelTransitionKind[]; // used instead when the cuts are on the beat
  transitionS: Partial<Record<ReelTransitionKind, number>>;
  look: ReelLook;
  fps: 30 | 60;
  font: ReelFont;
  titleS: number;
  outroColor: 'black' | 'white';
  maxSpeed: number; // most the frame's centre may travel per second, in frame widths
}

export const PRESETS: Record<ReelPreset, PresetSpec> = {
  calm: {
    label: 'Calm', shotS: 3.5, pattern: [1], beats: [8, 4], heroBeats: 8, zoom: 1.08, ease: 'inout',
    transitions: ['crossfade', 'zoom'], transitionS: { crossfade: 0.8, zoom: 0.8 },
    look: 'warm', fps: 30, font: 'atkinson', titleS: 2.5, outroColor: 'black', maxSpeed: 0.06,
  },
  upbeat: {
    label: 'Upbeat', shotS: 1, pattern: [2, 1, 0.75, 1.25, 1, 0.75, 1.25], beats: [2, 1, 1, 2], heroBeats: 4, zoom: 1.15, ease: 'out',
    transitions: ['cut', 'slide', 'zoom'], beatTransitions: ['cut', 'whip', 'zoom'], transitionS: { cut: 0, slide: 0.3, zoom: 0.35, whip: 0.2 },
    look: 'vivid', fps: 60, font: 'atkinson-bold', titleS: 1.5, outroColor: 'black', maxSpeed: 0.3,
  },
  cinematic: {
    label: 'Cinematic', shotS: 2.5, pattern: [1.4, 1], beats: [4], heroBeats: 8, zoom: 1.1, ease: 'inout',
    transitions: ['crossfade', 'zoom'], transitionS: { crossfade: 0.7, zoom: 0.5 },
    look: 'film', fps: 30, font: 'playfair', titleS: 2.5, outroColor: 'black', maxSpeed: 0.08,
  },
};

export const SIZES: Record<ReelSize, { label: string; width: number; height: number }> = {
  reel: { label: 'Reel 9:16', width: 1080, height: 1920 },
  post: { label: 'Post 4:5', width: 1080, height: 1350 },
  square: { label: 'Square', width: 1080, height: 1080 },
  wide: { label: 'Wide 16:9', width: 1920, height: 1080 },
};

export const REEL_BPP = 0.1;
export const REEL_AUDIO_BPS = 192_000;
export const MIN_SHOT_S = 0.6;
export const MAX_SHOT_S = 6;
export const MAX_REEL_S = 180;
export const MAX_REEL_SHOTS = 41; // 40 photos and the title card
export const OUTRO_S = 1.5;
export const FADE_IN_S = 0.4;
export const FADE_OUT_S = 1.5;
export const FACE_MARGIN = 0.04;
export const BEAT_CONFIDENCE = 0.35;
export const OVERLAY_KINDS: ReelTransitionKind[] = ['crossfade', 'slide', 'zoom', 'whip'];
export const WHIP_LIFT = 0.25; // the brightness lift on the frames around a whip's middle, which hides the seam
export const TITLE_MAX = 40;
export const SUB_MAX = 40;

// The song's beats, from the phone's beat finder (design-media core/Beats.kt). Times are seconds in the song file.
export interface BeatGrid { bpm: number; beats: number[]; downbeat: number; confidence: number; bestStartS: number }

// salient: the point the owner chose to keep in view. area: the picture without the black bars baked in around it. Everything is
// in shares of the whole photo.
export interface ReelPhoto { uri: string; width: number; height: number; faces?: Box[] | null; salient?: { x: number; y: number } | null; area?: Box | null }

export interface ReelSong { uri: string; name: string; durationS: number; grid?: BeatGrid | null; fromStart?: boolean; volume?: number }

export interface ReelOptions {
  preset: ReelPreset;
  length: ReelLength;
  size?: ReelSize;
  look?: ReelLook;
  fps?: 30 | 60;
  title?: { text: string; sub: string } | null;
  outro?: boolean;
  song?: ReelSong | null;
  seed?: number;
}

export type ReelPlanned = { ok: true; plan: ComposePlan; onBeat: boolean; lengthS: number } | { ok: false; reason: string };

// How many photos a reel of this preset and length wants (the title card takes its share of the time).
export function reelPhotoCount(preset: ReelPreset, length: ReelLength, available: number): number {
  const p = PRESETS[preset];
  const want = length === 'fit' ? available : Math.round((length - p.titleS) / p.shotS);
  return Math.max(Math.min(6, available), Math.min(40, available, want));
}

// ---- rectangles (shares of the photo's displayed width and height, top-left origin) ----

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round4 = (v: number) => Math.round(v * 1e4) / 1e4;

// The largest rectangle of the frame's shape inside the photo.
export function coverSize(w: number, h: number, frameW: number, frameH: number): { w: number; h: number } {
  const photo = w / h;
  const frame = frameW / frameH;
  return photo > frame ? { w: frame / photo, h: 1 } : { w: 1, h: photo / frame };
}

export function placeAt(size: { w: number; h: number }, cx: number, cy: number): Rect {
  return { x: clamp(cx - size.w / 2, 0, 1 - size.w), y: clamp(cy - size.h / 2, 0, 1 - size.h), w: size.w, h: size.h };
}

export function unionBox(boxes: Box[]): Box | null {
  if (!boxes.length) return null;
  const x0 = Math.min(...boxes.map(b => b.x)), y0 = Math.min(...boxes.map(b => b.y));
  const x1 = Math.max(...boxes.map(b => b.x + b.w)), y1 = Math.max(...boxes.map(b => b.y + b.h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

// Shrinks r by 1/z, keeping `about` (a point in the photo) at the same place in the frame, then keeps it inside r.
export function zoomAbout(r: Rect, z: number, about: { x: number; y: number }): Rect {
  const w = r.w / z, h = r.h / z;
  const fx = (about.x - r.x) / r.w, fy = (about.y - r.y) / r.h;
  return { x: clamp(about.x - fx * w, r.x, r.x + r.w - w), y: clamp(about.y - fy * h, r.y, r.y + r.h - h), w, h };
}

export const lerpRect = (a: Rect, b: Rect, u: number): Rect =>
  ({ x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, w: a.w + (b.w - a.w) * u, h: a.h + (b.h - a.h) * u });

export function ease(kind: ReelEase, t: number): number {
  const u = clamp(t, 0, 1);
  if (kind === 'linear') return u;
  if (kind === 'out') return (1 - Math.pow(2, -10 * u)) / (1 - Math.pow(2, -10)); // exponential, scaled to end exactly at 1
  return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
}

// Faces that sit inside the frame must stay FACE_MARGIN of the frame's size away from its edges.
export function facesKept(r: Rect, faces: Box[]): boolean {
  const mx = FACE_MARGIN * r.w, my = FACE_MARGIN * r.h;
  return faces.every(f => f.x >= r.x + mx && f.y >= r.y + my && f.x + f.w <= r.x + r.w - mx && f.y + f.h <= r.y + r.h - my);
}

// A photo with black bars is planned as its picture alone; onWhole puts the crop back on the whole photo.
export const inArea = <T extends { x: number; y: number; w?: number; h?: number }>(b: T, a: Box): T =>
  ({ ...b, x: (b.x - a.x) / a.w, y: (b.y - a.y) / a.h, ...(b.w === undefined ? {} : { w: b.w / a.w, h: b.h! / a.h }) });
const pictureOf = (p: ReelPhoto): ReelPhoto => {
  const a = p.area;
  return a ? { uri: p.uri, width: p.width * a.w, height: p.height * a.h, faces: p.faces?.map(f => inArea(f, a)), salient: p.salient && inArea(p.salient, a) } : p;
};
const onWhole = (r: Rect, a?: Box | null): Rect => (a ? { x: a.x + r.x * a.w, y: a.y + r.y * a.h, w: r.w * a.w, h: r.h * a.h } : r);

export type Motion = 'in' | 'out' | 'pan-right' | 'pan-left' | 'rise';

export interface ShotMotion { from: Rect; to: Rect; motion: Motion }

// The faces worth keeping in view: those inside the starting frame.
const facesIn = (r: Rect, faces: Box[]) => faces.filter(f => f.x >= r.x && f.y >= r.y && f.x + f.w <= r.x + r.w && f.y + f.h <= r.y + r.h);

/**
 * A slow pan or zoom for one photo. The base frame centres on the faces (on the upper third) or the salient point; the move
 * pushes in toward them, pulls back, or pans across a wide photo. It never leaves the photo, never takes a face that was in view
 * to within FACE_MARGIN of an edge, and never moves faster than the preset allows.
 */
// The still crop of a photo: the frame's shape, filled, with the faces on the upper third, or the busiest part centred.
export function restCrop(photo: ReelPhoto, frameW: number, frameH: number) {
  const size = coverSize(photo.width, photo.height, frameW, frameH);
  const faces = (photo.faces ?? []).filter(f => f.w > 0 && f.h > 0);
  const group = unionBox(faces);
  const focus = group ? { x: group.x + group.w / 2, y: group.y + group.h / 2 } : photo.salient ?? { x: 0.5, y: 0.45 };
  return { size, faces, group, focus, base: placeAt(size, focus.x, group ? focus.y + size.h / 6 : focus.y) };
}

export function shotMotion(photo: ReelPhoto, frameW: number, frameH: number, durS: number, spec: PresetSpec, prev: Motion | null, pick: () => number): ShotMotion {
  const { size, faces, group, focus, base } = restCrop(photo, frameW, frameH);
  const roomX = 1 - size.w, roomY = 1 - size.h;
  const options: Motion[] = [];
  // Pans and rises run between the photo's edges, away from a point the owner chose; zooming about it keeps it on screen.
  if (roomX > 0.15 && !photo.salient) options.push('pan-right', 'pan-left');
  if (roomY > 0.15 && !photo.salient) options.push('rise');
  options.push('in', 'out');
  const usable = options.filter(m => m !== prev);
  // A wide photo whose faces do not fit the frame pans across them in reading order.
  let motion: Motion = group && group.w > size.w * 0.9 && roomX > 0.15 && prev !== 'pan-right' ? 'pan-right' : usable[Math.floor(pick() * usable.length)];
  let from = base, to = base;
  const z = spec.zoom;
  if (motion === 'in' || motion === 'out') {
    const tight = zoomAbout(base, z, focus);
    [from, to] = motion === 'in' ? [base, tight] : [tight, base];
  } else if (motion === 'rise') {
    from = placeAt(size, 0.5, 1); to = placeAt(size, 0.5, 0);
    if (group) { from = placeAt(size, focus.x, focus.y + size.h * 0.3); to = placeAt(size, focus.x, focus.y - size.h * 0.05); }
  } else {
    const left = group ? placeAt(size, group.x + size.w / 2, base.y + size.h / 2) : placeAt(size, size.w / 2, base.y + size.h / 2);
    const right = group ? placeAt(size, group.x + group.w - size.w / 2, base.y + size.h / 2) : placeAt(size, 1 - size.w / 2, base.y + size.h / 2);
    [from, to] = motion === 'pan-right' ? [left, right] : [right, left];
    if (Math.abs(to.x - from.x) < 0.02) { motion = 'in'; from = base; to = zoomAbout(base, z, focus); }
  }
  // Speed: the frame's centre may move at most maxSpeed frame widths a second (scale changes count by how far the edges move).
  const travel = (a: Rect, b: Rect) => (Math.hypot((a.x + a.w / 2) - (b.x + b.w / 2), (a.y + a.h / 2) - (b.y + b.h / 2)) + Math.abs(a.w - b.w) / 2) / Math.min(a.w, b.w);
  const most = spec.maxSpeed * Math.max(durS, 0.1);
  const dist = travel(from, to);
  if (dist > most) to = lerpRect(from, to, most / dist);
  // Faces in view at the start stay clear of the edges the whole way; otherwise the move gets smaller until they do.
  const keep = facesIn(from, faces);
  for (let tries = 0; tries < 12 && keep.length; tries++) {
    let ok = true;
    for (let i = 0; i <= 20 && ok; i++) ok = facesKept(lerpRect(from, to, i / 20), keep);
    if (ok) break;
    to = lerpRect(from, to, 0.5);
    if (tries === 11) to = from;
  }
  return { from, to, motion };
}

// ---- the plan ----

const frameRound = (t: number, fps: number) => Math.round(t * fps) / fps;

// The phone's safe retry (core/Reel.kt Reel.safe) swaps overlays for cuts itself; the planner always plans the preset's own.
function pickTransitions(n: number, spec: PresetSpec, pick: () => number, first: ReelTransitionKind | null, onBeat: boolean): ReelTransitionKind[] {
  const pool = onBeat && spec.beatTransitions ? spec.beatTransitions : spec.transitions;
  const kinds = [...new Set(pool)].slice(0, 3);
  const out: ReelTransitionKind[] = first && n > 0 ? [first] : [];
  for (let i = out.length; i < n; i++) {
    const prev = out[i - 1];
    const options = kinds.filter(k => k !== prev);
    out.push(options.length ? options[Math.floor(pick() * options.length)] : kinds[0]);
  }
  return out;
}

// Shot ends in seconds from the reel's start, given the preset's pattern (no beat).
function evenEnds(count: number, titleS: number, total: number, spec: PresetSpec): number[] {
  const weights = Array.from({ length: count }, (_, i) => spec.pattern[i % spec.pattern.length]);
  const sum = weights.reduce((a, b) => a + b, 0);
  let at = titleS;
  return weights.map(w => (at += ((total - titleS) * w) / sum));
}

interface Timing { cuts: number[]; total: number; musicStartS: number; onBeat: boolean }

// Cut times on the song's beats: the title fills whole bars, each photo takes the preset's beats, the reel ends on a bar.
export function beatTiming(grid: BeatGrid, songS: number, photos: number, spec: PresetSpec, wantS: number | null, title: boolean, fromStart: boolean): Timing | null {
  if (!(grid.confidence >= BEAT_CONFIDENCE) || grid.beats.length < 16) return null;
  const beats = grid.beats.filter(b => b >= 0 && b <= songS).sort((a, b) => a - b);
  const bars = beats.map((b, i) => i).filter(i => (i - grid.downbeat) % 4 === 0 && i >= grid.downbeat);
  if (bars.length < 2) return null;
  // The start: the bar at or before the loudest part (or the first bar).
  const want = fromStart ? 0 : grid.bestStartS;
  const startIx = [...bars].reverse().find(i => beats[i] <= want + 1e-6) ?? bars[0];
  const s0 = beats[startIx];
  const barS = beats[Math.min(beats.length - 1, startIx + 4)] - s0;
  let ix = startIx;
  const cuts: number[] = [];
  if (title) {
    const titleBars = Math.max(1, Math.round(spec.titleS / Math.max(barS, 0.1)));
    ix += 4 * titleBars;
    if (ix >= beats.length) return null;
    cuts.push(beats[ix] - s0);
  }
  // The end of a fixed-length reel: the bar start nearest the chosen length, or a phrase start (every 4 bars from where the
  // music starts) when one is within a bar and 2 s of it, so the reel ends where the music turns a corner.
  let endIx: number | null = null;
  if (wantS !== null) {
    const after = bars.filter(i => i > ix && beats[i] - s0 <= MAX_REEL_S + 1e-6);
    if (after.length) {
      const off = (i: number) => Math.abs(beats[i] - s0 - wantS);
      const bar = after.reduce((a, b) => (off(b) < off(a) ? b : a));
      const phrases = after.filter(i => (i - startIx) % 16 === 0);
      const phrase = phrases.length ? phrases.reduce((a, b) => (off(b) < off(a) ? b : a)) : null;
      endIx = phrase !== null && off(phrase) <= Math.min(barS, 2) + 1e-6 ? phrase : bar;
    }
  }
  const limit = endIx !== null ? beats[endIx] - s0 : wantS ?? Infinity;
  // Too few photos for the length: every shot holds more beats (an even number), up to 4 times as many, so the reel still
  // fills its length on the beat.
  const beatS = barS / 4;
  const natural = Array.from({ length: photos }, (_, p) => (p === 0 ? spec.heroBeats : spec.beats[(p - 1) % spec.beats.length])).reduce((a, b) => a + b, 0) * beatS;
  const room = limit - (cuts[0] ?? 0);
  // A short length at a slow tempo that cannot hold even three photos: shots hold fewer beats (down to half, an even number
  // when they can). More photos than the length holds are simply left off the end.
  const beatsOf = (p: number) => (p === 0 ? spec.heroBeats : spec.beats[(p - 1) % spec.beats.length]);
  const firstThree = Array.from({ length: Math.min(3, photos) }, (_, p) => beatsOf(p)).reduce((a, b) => a + b, 0) * beatS;
  const stretch = wantS === null ? 1 : room >= natural ? clamp(room / Math.max(natural, 1e-3), 1, 4) : clamp(room / Math.max(firstThree, 1e-3), 0.5, 1);
  const beatsFor = (b: number) => (stretch >= 1.5 ? Math.max(b, 2 * Math.round((b * stretch) / 2))
    : stretch <= 0.75 ? Math.max(1, b >= 2 ? Math.max(2, 2 * Math.round((b * stretch) / 2)) : b) : b);
  for (let p = 0; p < photos; p++) {
    const isLast = p === photos - 1;
    let n = beatsFor(p === 0 ? spec.heroBeats : spec.beats[(p - 1) % spec.beats.length]);
    while (n < 16 && ix + n < beats.length && beats[ix + n] - beats[ix] < MIN_SHOT_S / 0.85) n++; // room for centring a transition on the beat
    if (ix + n >= beats.length) break;
    let next = ix + n;
    if (endIx !== null && (next >= endIx || (isLast && beats[endIx] - beats[ix] <= MAX_SHOT_S))) {
      // This shot reaches the end (or is the last and the end is near): it runs to the end. Too little left for a shot of
      // its own: the shot before runs to the end instead.
      if (beats[endIx] - beats[ix] < MIN_SHOT_S / 0.85 && cuts.length > (title ? 1 : 0)) { cuts[cuts.length - 1] = beats[endIx] - s0; break; }
      next = endIx;
    } else if (isLast) {
      // The last photo runs to a bar start.
      while ((next - grid.downbeat) % 4 !== 0 && next + 1 < beats.length) next++;
    }
    ix = next;
    cuts.push(beats[ix] - s0);
    if ((endIx !== null && ix >= endIx) || isLast) break;
  }
  const shots = cuts.length - (title ? 1 : 0);
  if (shots < Math.min(photos, 3)) return null;
  const total = cuts[cuts.length - 1];
  return { cuts, total, musicStartS: s0, onBeat: true };
}

// ---- music that fills the reel: a song that ends first starts again ----

const MAX_PIECES = 20;
const SEAM_ROOM_S = 2; // how far a reel on the beat may run past the length asked for

// The beats of a song played over and over. Beats next to the seam are left out where they would crowd it or shift the bars. A
// song whose beats stop well before its end (only the first 3 minutes are looked at) keeps the beats it has.
function repeatBeats(g: BeatGrid, songS: number): BeatGrid {
  const once = g.beats.filter(b => b >= 0 && b <= songS).sort((a, b) => a - b);
  if (once.length < 16 || songS - once[once.length - 1] > 4) return g;
  const beats = [...once];
  for (let at = songS; at < songS + MAX_REEL_S; at += songS) {
    if (at + once[0] - beats[beats.length - 1] < 30 / g.bpm) beats.pop();
    beats.push(...once.slice(beats.length % 4).map(b => b + at));
  }
  return { ...g, beats };
}

// The song from startS on, and from its beginning again as often as the reel needs. Whole milliseconds, so the phone finds no
// gap between two pieces.
function musicPieces(song: ReelSong, startS: number, totalS: number): ComposeMusic[] {
  const songMs = Math.floor(song.durationS * 1000 + 1e-6), pieces: ComposeMusic[] = [];
  let inMs = Math.round(Math.min(Math.max(0, startS), Math.max(0, song.durationS - 1)) * 1000), atMs = 0, left = Math.round(totalS * 1000);
  while (left >= 500 && songMs - inMs >= 500 && pieces.length < MAX_PIECES) {
    const ms = Math.min(left, songMs - inMs);
    pieces.push({ uri: song.uri, name: song.name, inS: inMs / 1000, outS: (inMs + ms) / 1000, startS: atMs / 1000, volume: song.volume ?? 1 });
    atMs += ms; left -= ms; inMs = 0;
  }
  return pieces;
}

const musicLength = (m: ComposeMusic[]) => (m.length ? m[m.length - 1].startS + m[m.length - 1].outS - m[m.length - 1].inS - m[0].startS : 0);

const cleanText = (s: string, max: number) => s.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

export function planReel(photos: ReelPhoto[], o: ReelOptions): ReelPlanned {
  if (!photos.length) return { ok: false, reason: 'Choose at least one photo for the reel.' };
  if (photos.length > 40) return { ok: false, reason: 'A reel holds up to 40 photos. Leave some out, then try again.' };
  const spec = PRESETS[o.preset];
  const { width, height } = SIZES[o.size ?? 'reel'];
  const fps = o.fps ?? spec.fps;
  const pick = rng(o.seed ?? 1);
  const titleText = o.title ? cleanText(o.title.text, TITLE_MAX) : '';
  const hasTitle = !!titleText;
  const titleS = hasTitle ? spec.titleS : 0;
  const wantS = o.length === 'fit' ? null : o.length;
  // More photos than the length holds: the first ones in reel order, at no less than half the preset's shot each.
  const n = wantS === null ? photos.length : Math.min(photos.length, Math.max(1, Math.floor((wantS - titleS) / Math.max(MIN_SHOT_S, spec.shotS / 2))));
  const song = o.song ?? null;

  // The best part starts the music, but early enough that a song long enough for the reel does not run out.
  const spare = (song?.durationS ?? 0) - (wantS ?? titleS + spec.shotS * n) - SEAM_ROOM_S;
  const grid = song?.grid ? { ...repeatBeats(song.grid, song.durationS), bestStartS: Math.min(song.grid.bestStartS, spare >= 0 ? spare : Infinity) } : null;
  let timing: Timing | null = grid ? beatTiming(grid, Infinity, n, spec, wantS, hasTitle, !!song!.fromStart) : null;
  if (!timing) {
    const perShot = clamp(wantS === null ? spec.shotS : (wantS - titleS) / n, MIN_SHOT_S, MAX_SHOT_S);
    const total = Math.min(MAX_REEL_S, titleS + perShot * n);
    const cuts = [...(hasTitle ? [titleS] : []), ...evenEnds(n, titleS, total, spec)];
    timing = { cuts, total, musicStartS: song?.fromStart ? 0 : grid?.bestStartS ?? 0, onBeat: false };
  }
  // Every cut on a frame; every shot at least MIN_SHOT_S.
  const ends = timing.cuts.map(t => frameRound(t, fps));
  for (let i = 0; i < ends.length; i++) ends[i] = Math.max(ends[i], (i ? ends[i - 1] : 0) + frameRound(MIN_SHOT_S, fps));
  const used = photos.slice(0, ends.length - (hasTitle ? 1 : 0));
  const kindsNeeded = ends.length - 1;
  const titleKind: ReelTransitionKind | null = !hasTitle ? null
    : spec.transitions.includes('zoom') ? 'zoom' : 'crossfade';
  const kinds = pickTransitions(kindsNeeded, spec, pick, titleKind, timing.onBeat);
  const durs = ends.map((e, i) => e - (i ? ends[i - 1] : 0));
  const transitions = kinds.map((kind, i) => {
    // On the beat the cuts move by half a transition, so a shot can lose up to 15% of its length: 0.3 keeps every transition
    // under half of both shots afterwards. Whole frames, rounded down.
    const d = Math.min(spec.transitionS[kind] ?? 0.5, (timing.onBeat ? 0.3 : 0.4) * Math.min(durs[i], durs[i + 1]));
    return { kind, durS: kind === 'cut' ? 0 : Math.floor(d * fps + 1e-9) / fps };
  });
  // On the beat, an overlay transition is centred on the beat: the cut moves later by half the transition.
  if (timing.onBeat) {
    transitions.forEach((t, i) => { if (OVERLAY_KINDS.includes(t.kind) && i < ends.length - 1) ends[i] = frameRound(ends[i] + t.durS / 2, fps); });
  }
  // Whole frames per shot, so every shot starts on a frame however many there are.
  const frames = ends.map(e => Math.round(e * fps));
  const shotsS = frames.map((f, i) => (f - (i ? frames[i - 1] : 0)) / fps);
  const total = frames[frames.length - 1] / fps;
  if (total > MAX_REEL_S + 1e-6) return { ok: false, reason: 'A reel can be up to 3 minutes long. Choose a shorter length.' };

  let prev: Motion | null = null;
  const shotList: { photo: ReelPhoto; durS: number; title: boolean }[] = [
    ...(hasTitle ? [{ photo: used[0], durS: shotsS[0], title: true }] : []),
    ...used.map((p, i) => ({ photo: p, durS: shotsS[i + (hasTitle ? 1 : 0)], title: false })),
  ];
  const shots = shotList.map(s => {
    if (s.title) {
      // The title card holds the hero photo almost still, faces in view, under the words.
      const { base: r, focus } = restCrop(pictureOf(s.photo), width, height);
      const m = zoomAbout(r, 1.04, focus);
      return { from: wire(onWhole(r, s.photo.area)), to: wire(onWhole(m, s.photo.area)), ease: 'linear' as ReelEase, title: true as const };
    }
    const m = shotMotion(pictureOf(s.photo), width, height, s.durS, spec, prev, pick);
    prev = m.motion;
    return { from: wire(onWhole(m.from, s.photo.area)), to: wire(onWhole(m.to, s.photo.area)), ease: spec.ease };
  });
  const clips: ComposeClip[] = shotList.map((s, i) => ({
    uri: s.photo.uri, name: s.title ? 'Title' : `Photo ${i + (hasTitle ? 0 : 1)}`, inS: 0, outS: s.durS, hasAudio: false, volume: 1, still: true,
  }));
  const music = song ? musicPieces(song, timing.musicStartS, total) : [];
  const fadeOutS = Math.min(FADE_OUT_S, musicLength(music) / 3);
  const outro = o.outro !== false ? { durS: frameRound(Math.min(OUTRO_S, 0.5 * shotsS[shotsS.length - 1]), fps), color: spec.outroColor } : undefined;
  const reel: ReelBlock = {
    version: 1,
    look: o.look ?? spec.look,
    shots,
    transitions,
    ...(hasTitle ? { title: { text: titleText, sub: cleanText(o.title!.sub, SUB_MAX), font: spec.font, durS: shotsS[0] } } : {}),
    ...(outro ? { outro } : {}),
    fadeInS: music.length ? FADE_IN_S : 0,
    fadeOutS: +fadeOutS.toFixed(3),
  };
  const videoBps = Math.round(width * height * fps * REEL_BPP);
  return {
    ok: true,
    onBeat: timing.onBeat,
    lengthS: total,
    plan: {
      tool: 'compose', clips, music, width, height, fps, videoBps,
      plannedBytes: Math.ceil(((videoBps + REEL_AUDIO_BPS) / 8) * total), ext: 'mp4', reel,
    },
  };
}

const wire = (r: Rect): [number, number, number, number] => [round4(r.x), round4(r.y), round4(r.w), round4(r.h)];
export const rectOf = (a: readonly number[]): Rect => ({ x: a[0], y: a[1], w: a[2], h: a[3] });

// The plan's own check, run by the planner's tests and mirrored by the phone's decoder (core/ReelBlock.kt): every rectangle inside
// the photo, every shot at least 0.4 s, at most 40 photos and 3 minutes, the arrays the same length as the clips.
export function reelProblem(plan: ComposePlan): string | null {
  const r = plan.reel;
  if (!r) return null;
  if (r.version !== 1) return 'version';
  if (r.shots.length !== plan.clips.length || r.transitions.length !== Math.max(0, plan.clips.length - 1)) return 'lengths';
  if (plan.clips.length > MAX_REEL_SHOTS) return 'too many shots';
  let total = 0;
  for (const c of plan.clips) { if (!c.still || c.outS - c.inS < 0.4 - 1e-9) return 'shot too short'; total += c.outS - c.inS; }
  if (total > MAX_REEL_S + 1e-6) return 'too long';
  for (const s of r.shots) for (const q of [s.from, s.to]) {
    if (q.length !== 4 || q.some(v => !Number.isFinite(v))) return 'rect';
    const [x, y, w, h] = q;
    if (w <= 0 || h <= 0 || x < -1e-4 || y < -1e-4 || x + w > 1 + 1e-4 || y + h > 1 + 1e-4) return 'rect outside';
  }
  for (let i = 0; i < r.transitions.length; i++) {
    const t = r.transitions[i];
    if (t.durS < 0 || t.durS > 0.5 * Math.min(plan.clips[i].outS, plan.clips[i + 1].outS) + 1e-6) return 'transition too long';
  }
  if (r.title && (!r.title.text || r.title.text.length > TITLE_MAX || r.title.sub.length > SUB_MAX || !r.shots[0].title)) return 'title';
  if (r.fadeInS < 0 || r.fadeOutS < 0 || r.fadeInS + r.fadeOutS > total + 1e-6) return 'fades';
  return null;
}

// ---- what is on screen at a moment (the same maths as core/ReelMotion.kt; the preview frames in tools/ draw from it) ----

export interface FrameLayer { shot: number; rect: Rect; alpha: number; dx: number; scale: number; blur: number } // blur: 1 shows the motion-blurred copy (a whip's middle)
export interface ReelFrame {
  base: FrameLayer; // the shot playing
  over: FrameLayer | null; // the next shot's first frame coming in (crossfade, slide, zoom)
  tint: { color: 'black' | 'white'; amount: number } | null; // a whip's lift or the ending
  title: { alpha: number; rise: number } | null;
  shotStartS: number;
}

export const shotStarts = (plan: ComposePlan): number[] => {
  let at = 0;
  return plan.clips.map(c => { const s = at; at += c.outS - c.inS; return s; });
};

export function rectAt(plan: ComposePlan, shot: number, localS: number): Rect {
  const s = plan.reel!.shots[shot];
  const dur = plan.clips[shot].outS - plan.clips[shot].inS;
  return lerpRect(rectOf(s.from), rectOf(s.to), ease(s.ease, localS / dur));
}

export function reelFrameAt(plan: ComposePlan, t: number): ReelFrame {
  const reel = plan.reel!;
  const starts = shotStarts(plan);
  const total = starts[starts.length - 1] + plan.clips[plan.clips.length - 1].outS;
  const time = clamp(t, 0, total - 1e-9);
  let i = starts.length - 1;
  while (i > 0 && starts[i] > time) i--;
  const local = time - starts[i];
  const dur = plan.clips[i].outS;
  const base: FrameLayer = { shot: i, rect: rectAt(plan, i, local), alpha: 1, dx: 0, scale: 1, blur: 0 };
  let over: FrameLayer | null = null;
  let tint: ReelFrame['tint'] = null;
  const out = reel.transitions[i];
  if (out && out.durS > 0 && local > dur - out.durS) {
    const u = (local - (dur - out.durS)) / out.durS; // 0..1 across the transition
    const next: FrameLayer = { shot: i + 1, rect: rectOf(reel.shots[i + 1].from), alpha: 1, dx: 0, scale: 1, blur: 0 };
    if (out.kind === 'crossfade') over = { ...next, alpha: ease('inout', u) };
    if (out.kind === 'slide') over = { ...next, dx: 1 - ease('out', u) };
    if (out.kind === 'zoom') { over = { ...next, alpha: ease('inout', u), scale: 1.3 - 0.3 * ease('out', u) }; base.scale = 1 + 0.25 * ease('inout', u); }
    if (out.kind === 'whip') {
      // A fast slide in of the next photo, motion-blurred in the middle, with a short lift of light where the two meet.
      over = { ...next, dx: 1 - ease('inout', u), blur: u > 0.15 && u < 0.85 ? 1 : 0 };
      if (Math.abs(local - (dur - out.durS / 2)) < 1 / plan.fps) tint = { color: 'white', amount: WHIP_LIFT };
    }
  }
  const outro = reel.outro;
  if (outro && i === plan.clips.length - 1 && local > dur - outro.durS) {
    const a = (local - (dur - outro.durS)) / outro.durS;
    if (!tint || a > tint.amount) tint = { color: outro.color, amount: ease('inout', a) };
  }
  let title: ReelFrame['title'] = null;
  if (reel.title && i === 0) {
    const fadeS = Math.min(0.4, dur / 4);
    const a = Math.min(1, local / fadeS, (dur - local) / fadeS);
    title = { alpha: clamp(a, 0, 1), rise: 1 - ease('out', Math.min(1, local / fadeS)) };
  }
  return { base, over, tint, title, shotStartS: starts[i] };
}

// The music's gain at a moment of the reel: a fade in at the start and a fade out that ends with the music. A song that starts
// again is one stretch of music: it does not fade there.
export function musicGainAt(plan: ComposePlan, t: number): number {
  const r = plan.reel;
  if (!plan.music.length || !r) return 1;
  const len = musicLength(plan.music);
  if (t < 0 || t > len) return 0;
  const fin = r.fadeInS > 0 ? Math.min(1, t / r.fadeInS) : 1;
  const fout = r.fadeOutS > 0 ? Math.min(1, (len - t) / r.fadeOutS) : 1;
  return Math.max(0, Math.min(fin, fout));
}

// The colour looks, as a 3x4 matrix on linear 0..1 RGB (row-major: r' = m0 r + m1 g + m2 b + m3, ...). Kotlin builds the same
// numbers into a Media3 RgbMatrix; reel-golden.json pins them so the two never drift.
const LUMA = [0.2126, 0.7152, 0.0722];
function saturate(s: number): number[] {
  const m: number[] = [];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) m.push(c === 3 ? 0 : (1 - s) * LUMA[c] + (r === c ? s : 0));
  return m;
}
// Contrast c about mid-grey, then a per-channel gain and lift.
function grade(m: number[], contrast: number, gain: [number, number, number], lift: [number, number, number]): number[] {
  return m.map((v, i) => {
    const r = Math.floor(i / 4);
    const c = i % 4;
    return c === 3 ? (v * contrast + 0.5 * (1 - contrast)) * gain[r] + lift[r] : v * contrast * gain[r];
  });
}
const round6 = (m: number[]) => m.map(v => Math.round(v * 1e6) / 1e6);
export const LOOKS: Record<ReelLook, number[]> = {
  natural: round6(saturate(1)),
  warm: round6(grade(saturate(1.05), 1.02, [1.06, 1.0, 0.9], [0.015, 0.005, 0])),
  vivid: round6(grade(saturate(1.3), 1.1, [1, 1, 1], [0, 0, 0])),
  film: round6(grade(saturate(0.82), 0.9, [1.03, 1.0, 0.96], [0.02, 0.02, 0.035])),
  mono: round6(grade(saturate(0), 1.08, [1, 1, 1], [0, 0, 0])),
};
export const lookRgb = (look: ReelLook, rgb: [number, number, number]): [number, number, number] => {
  const m = LOOKS[look];
  return [0, 1, 2].map(r => clamp(m[r * 4] * rgb[0] + m[r * 4 + 1] * rgb[1] + m[r * 4 + 2] * rgb[2] + m[r * 4 + 3], 0, 1)) as [number, number, number];
};
