// The glue between the phone's measures and the reel screen (apps/design-editor-mobile/app/reel.tsx): candidates from
// the native module, the default title, which photos still need faces, and the photos and options the planner gets.
import { windowText, type ReelQuery } from './reel.ts';
import { pickReel, type LeftOut, type Picked } from './reel-pick.ts';
import { BEAT_CONFIDENCE, coverSize, FACE_MARGIN, inArea, PRESETS, reelPhotoCount, SIZES, TITLE_MAX, unionBox, type BeatGrid, type ReelLength, type ReelPhoto, type ReelPreset } from './reel-plan.ts';
import { hardExclude, vecFromBase64, type Box, type NeverRules, type ReelCandidate } from './reel-score.ts';

// What design-media's reelCandidates returns (RawReelCandidate in modules/design-media/src/index.ts).
export interface RawCandidate {
  uri: string; takenAt: number; width: number; height: number; mime: string; folder: string; camera: boolean; screenSized: boolean;
  sharpness: number | null;
  pixels: ReelCandidate['pixels'];
  kinds: ReelCandidate['kinds'];
  relevance: number | null;
  verdict: ReelCandidate['verdict'];
  vec: string | null;
  faces: number[][] | null;
  area: number[] | null; // the picture without black bars around it
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

// A face array from the phone; anything that is not four numbers inside the photo is dropped.
export function boxesOf(raw: unknown): Box[] | null {
  if (!Array.isArray(raw)) return null;
  return raw.flatMap(b => {
    if (!Array.isArray(b) || b.length !== 4 || !b.every(finite)) return [];
    const [x, y, w, h] = b as number[];
    return w > 0 && h > 0 && x >= 0 && y >= 0 && x + w <= 1.0001 && y + h <= 1.0001 ? [{ x, y, w, h }] : [];
  });
}

export function fromRaw(r: RawCandidate): ReelCandidate {
  return {
    uri: r.uri, takenAt: r.takenAt, width: r.width, height: r.height, mime: r.mime ?? '', folder: r.folder ?? '',
    camera: !!r.camera, screenSized: !!r.screenSized,
    sharpness: finite(r.sharpness) ? r.sharpness : null,
    pixels: r.pixels ?? null, kinds: r.kinds ?? null, relevance: finite(r.relevance) ? r.relevance : null, verdict: r.verdict ?? null,
    vec: r.vec ? vecFromBase64(r.vec) : null,
    faces: boxesOf(r.faces),
    area: boxesOf([r.area])?.[0] ?? null,
  };
}

// The words, or the dates, as a title: "Beach trip", "Last weekend", "1 Nov to 15 Nov".
export function defaultTitle(text: string, q: ReelQuery): string {
  const said = text.replace(/\s+/g, ' ').trim();
  // Words the owner typed stay ("last weekend"); machine dates (a trip chip's "2026-11-01 to 2026-11-04") become words.
  const machine = !q.words && /\d{4}-\d{1,2}-\d{1,2}/.test(said);
  const base = (machine ? '' : said) || (q.window ? windowText(q.window) : '');
  const t = base.charAt(0).toUpperCase() + base.slice(1);
  return t.slice(0, TITLE_MAX);
}

// How many left-out photos are looked at in one go, so the reel's own photos are never kept waiting long.
const DOUBTED_AT_ONCE = 40;

// Which photos have not been looked at for faces yet: the picked ones (the phone looks at these before planning), then those
// left out for looking like a document that a face would bring back as a portrait.
export const needFaces = (cands: ReelCandidate[], uris: string[], leftOut: LeftOut[] = []): string[] => {
  const by = new Map(cands.map(c => [c.uri, c]));
  const unseen = (u: string) => !!by.get(u) && by.get(u)!.faces == null;
  const why = (u: string, faces: Box[] | null) => hardExclude({ ...by.get(u)!, faces });
  const doubted = leftOut.map(l => l.uri).filter(u => unseen(u) && why(u, null) === 'document' && why(u, [{ x: 0, y: 0, w: 1, h: 1 }]) !== 'document');
  return [...uris.filter(unseen), ...doubted.slice(0, DOUBTED_AT_ONCE)];
};

// Faces the phone found, put on the candidates.
export function withFaces(cands: ReelCandidate[], found: { uri: string; faces: number[][] }[]): ReelCandidate[] {
  const by = new Map(found.map(f => [f.uri, boxesOf(f.faces) ?? []]));
  return cands.map(c => (by.has(c.uri) ? { ...c, faces: by.get(c.uri)! } : c));
}

// What the owner did to a photo in its sheet. focus: the point to keep in view, in shares of the photo as it is stored.
export type Turn = 0 | 90 | 180 | 270; // clockwise
export interface PhotoEdit { turn?: Turn; focus?: { x: number; y: number } }
export type PhotoEdits = Record<string, PhotoEdit>;
interface Frame { width: number; height: number }

// A copy the phone makes (design-media reelCopy): the picture without its bars, turned, and for `fit` whole inside the frame
// over a blurred copy of itself. copies holds what came back by key, null when it could not be made.
export interface CopyAsk { key: string; uri: string; turn: Turn; area: number[] | null; fit: Frame | null }
export type PhotoCopies = Record<string, { uri: string; width: number; height: number } | null>;

const WHOLE: Box = { x: 0, y: 0, w: 1, h: 1 };
const turnBox = (b: Box, turn: Turn): Box =>
  turn === 90 ? { x: 1 - b.y - b.h, y: b.x, w: b.h, h: b.w } : turn === 180 ? { x: 1 - b.x - b.w, y: 1 - b.y - b.h, w: b.w, h: b.h }
    : turn === 270 ? { x: b.y, y: 1 - b.x - b.w, w: b.h, h: b.w } : b;
const turnedSize = (w: number, h: number, turn: Turn) => (turn % 180 ? { width: h, height: w } : { width: w, height: h });
// Where a picture shown whole sits in a frame.
const containBox = (p: Frame, f: Frame): Box => {
  const k = Math.min(f.width / p.width, f.height / p.height), w = (p.width * k) / f.width, h = (p.height * k) / f.height;
  return { x: (1 - w) / 2, y: (1 - h) / 2, w, h };
};

function copyAsk(c: ReelCandidate, e: PhotoEdit, frame: Frame): CopyAsk | null {
  const turn = e.turn ?? 0, a = c.area ?? WHOLE;
  const p = turnedSize(c.width * a.w, c.height * a.h, turn);
  const faces = (c.faces ?? []).map(f => turnBox(inArea(f, a), turn)), group = unionBox(faces), cover = coverSize(p.width, p.height, frame.width, frame.height);
  // Several people who do not fit in the frame's crop are shown whole, unless the owner chose what to keep in view.
  const cut = !e.focus && faces.length > 1 && (group!.w > cover.w * (1 - 2 * FACE_MARGIN) || group!.h > cover.h * (1 - 2 * FACE_MARGIN));
  if (!turn && !cut) return null;
  const fit = cut ? { width: frame.width, height: frame.height } : null;
  return { key: [c.uri, turn, fit ? `${fit.width}x${fit.height}` : ''].join('|'), uri: c.uri, turn, area: c.area ? [a.x, a.y, a.w, a.h] : null, fit };
}

const pickedOf = (cands: ReelCandidate[], picks: string[]) => { const by = new Map(cands.map(c => [c.uri, c])); return picks.flatMap(u => by.get(u) ?? []); };

export const copiesNeeded = (cands: ReelCandidate[], picks: string[], frame: Frame, edits: PhotoEdits): CopyAsk[] =>
  pickedOf(cands, picks).flatMap(c => copyAsk(c, edits[c.uri] ?? {}, frame) ?? []);

export const reelPhotos = (cands: ReelCandidate[], picks: string[], frame: Frame = SIZES.reel, edits: PhotoEdits = {}, copies: PhotoCopies = {}): ReelPhoto[] =>
  pickedOf(cands, picks).map(c => {
    const e = edits[c.uri] ?? {}, ask = copyAsk(c, e, frame), copy = ask && copies[ask.key];
    const faces = e.focus ? [] : c.faces ?? [], focus = e.focus ? { ...e.focus, w: 0, h: 0 } : null;
    if (!ask || !copy) return { uri: c.uri, width: c.width, height: c.height, faces, salient: focus, area: c.area };
    const a = c.area ?? WHOLE, at = ask.fit ? containBox(turnedSize(c.width * a.w, c.height * a.h, ask.turn), ask.fit) : WHOLE;
    const onCopy = (b: Box): Box => { const t = turnBox(inArea(b, a), ask.turn); return { x: at.x + t.x * at.w, y: at.y + t.y * at.h, w: t.w * at.w, h: t.h * at.h }; };
    return { uri: copy.uri, width: copy.width, height: copy.height, faces: faces.map(onCopy), salient: focus && onCopy(focus) };
  });

// The sheet shows the photo whole in a square of `side`, turned: a tap there as a point of the photo, and back.
const unturn = (t: Turn) => ((360 - t) % 360) as Turn;
export function focusAt(tapX: number, tapY: number, side: number, c: ReelCandidate, turn: Turn): { x: number; y: number } {
  const at = containBox(turnedSize(c.width, c.height, turn), { width: side, height: side });
  const share = (v: number, from: number, size: number) => Math.min(1, Math.max(0, (v / side - from) / size));
  const { x, y } = turnBox({ x: share(tapX, at.x, at.w), y: share(tapY, at.y, at.h), w: 0, h: 0 }, unturn(turn));
  return { x, y };
}
export function markAt(focus: { x: number; y: number }, side: number, c: ReelCandidate, turn: Turn): { x: number; y: number } {
  const at = containBox(turnedSize(c.width, c.height, turn), { width: side, height: side }), t = turnBox({ ...focus, w: 0, h: 0 }, turn);
  return { x: (at.x + t.x * at.w) * side, y: (at.y + t.y * at.h) * side };
}

// The picks for a preset and length: as many as the reel wants, at least 6 when there are 6.
export function pickFor(cands: ReelCandidate[], preset: ReelPreset, length: ReelLength, o: { rules?: NeverRules; removed?: string[]; forced?: string[]; seed?: number }): Picked {
  const count = reelPhotoCount(preset, length, cands.length);
  return pickReel(cands, { count, rules: o.rules, removed: o.removed, forced: o.forced, seed: o.seed ?? 0 });
}

// The fps the owner sees first: the preset's own (Upbeat 60).
export const presetFps = (p: ReelPreset) => PRESETS[p].fps;

// The owner's own order (after Move or Swap) laid over the picker's current picks: picks that left drop out, new ones
// join at the end, and the rest keep the owner's places.
export function mergeOrder(order: string[] | null, picks: string[]): string[] {
  if (!order) return picks;
  const now = new Set(picks);
  const kept = order.filter(u => now.has(u));
  return [...kept, ...picks.filter(u => !kept.includes(u))];
}

// Clean up's groups that match what the reel left out, so the owner can clear them from the gallery too. Clean up finds
// its own photos (Photos > Clean up > that group), so the count here is only what this reel met; nothing is deleted
// from this screen. Biggest first; reasons Clean up has no group for (receipts, memes, small, the owner's own) are not
// listed.
export type ReelCleanupKind = 'screenshots' | 'blurry' | 'dark' | 'lookalikes';
export interface CleanupLink { kind: ReelCleanupKind; count: number; title: string; subtitle: string }

const CLEANUP_OF: Partial<Record<LeftOut['reason'], ReelCleanupKind>> = { screenshot: 'screenshots', blurry: 'blurry', dark: 'dark', repeat: 'lookalikes' };
const CLEANUP_WORDS: Record<ReelCleanupKind, [string, string]> = {
  screenshots: ['screenshot', 'screenshots'], blurry: ['blurry photo', 'blurry photos'], dark: ['too dark or bright photo', 'too dark or bright photos'],
  lookalikes: ['repeat photo', 'repeat photos'],
};

export function cleanupLinks(left: LeftOut[]): CleanupLink[] {
  const counts = new Map<ReelCleanupKind, number>();
  for (const l of left) { const k = CLEANUP_OF[l.reason]; if (k) counts.set(k, (counts.get(k) ?? 0) + 1); }
  return [...counts].sort((a, b) => b[1] - a[1]).map(([kind, count]) => ({
    kind, count, title: `${count} ${CLEANUP_WORDS[kind][count === 1 ? 0 : 1]}`, subtitle: 'Clean them up in Photos',
  }));
}

// The beat grid from design-media's reelBeats, checked before the planner uses it: finite numbers, beats rising and inside
// the song, at most 600 of them, a downbeat 0..3 and a confidence 0..1. Anything else reads as no grid (an even pace).
export function beatGridFrom(raw: unknown, songS: number): BeatGrid | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const num = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : null);
  const bpm = num(r.bpm, 30, 300), confidence = num(r.confidence, 0, 1), bestStartS = num(r.bestStartS, 0, Math.max(0, songS));
  const downbeat = num(r.downbeat, 0, 3);
  if (bpm === null || confidence === null || bestStartS === null || downbeat === null || !Number.isInteger(downbeat)) return null;
  if (!Array.isArray(r.beats) || r.beats.length > 600) return null;
  const beats: number[] = [];
  for (const b of r.beats) {
    if (typeof b !== 'number' || !Number.isFinite(b) || b < 0 || b > songS + 0.5 || (beats.length && b <= beats[beats.length - 1])) return null;
    beats.push(b);
  }
  return { bpm, beats, downbeat, confidence, bestStartS };
}

export type BeatState = { state: 'finding' } | { state: 'found'; grid: BeatGrid } | { state: 'none' };

// The line under the song on the reel screen. `onBeat` is what the plan did (`planned.ok && planned.onBeat`): a steady grid
// can still give an even pace when the beat does not fit the photos and the length (beatTiming returns null), and the line
// must not promise cuts on the beat then (W25 review 3).
export function beatLine(b: BeatState | null, onBeat: boolean): string | null {
  if (!b) return null;
  if (b.state === 'finding') return 'Finding the beat…';
  if (b.state === 'found' && b.grid.confidence >= BEAT_CONFIDENCE && b.grid.beats.length >= 16) {
    const bpm = Math.round(b.grid.bpm);
    if (onBeat) return `On the beat: ${bpm} beats a minute. Photos change on the beat.`;
    return `${bpm} beats a minute, but the beat does not fit these photos and this length, so photos change at an even pace.`;
  }
  return 'This song has no steady beat, so photos change at an even pace.';
}
