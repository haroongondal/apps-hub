// Renders a reel plan's frames to PNG contact sheets with the same maths the phone uses (reelFrameAt, LOOKS), over made-up
// photos, so pan and zoom, transitions, the title and the ending can be looked at without a phone.
//   node packages/media-core/tools/reel-frames.ts <out dir>
// Nothing here runs on the phone or in the app; it is a check for people.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import {
  lookRgb, planReel, reelFrameAt, shotStarts,
  type BeatGrid, type ReelPhoto, type ReelPreset,
} from '../src/index.ts';
import type { ComposePlan } from '../src/types.ts';

interface Img { w: number; h: number; px: Float32Array } // linear-ish 0..1 RGB

// --- PNG -------------------------------------------------------------------------------------------------------------
const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (b: Uint8Array) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  out.set(new TextEncoder().encode(type), 4);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}
export function png(img: Img): Uint8Array {
  const raw = new Uint8Array((img.w * 3 + 1) * img.h);
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) for (let c = 0; c < 3; c++) {
    raw[y * (img.w * 3 + 1) + 1 + x * 3 + c] = Math.round(Math.max(0, Math.min(1, img.px[(y * img.w + x) * 3 + c])) * 255);
  }
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, img.w); dv.setUint32(4, img.h); ihdr[8] = 8; ihdr[9] = 2;
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', new Uint8Array())];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

// --- Made-up photos: sky, hills, a grid of posts and faces where the photo says faces are ---------------------------
function photoImage(i: number, p: ReelPhoto): Img {
  const w = Math.round(p.width / 10), h = Math.round(p.height / 10);
  const px = new Float32Array(w * h * 3);
  const hue = (i * 0.17) % 1;
  const sky = [0.35 + 0.4 * Math.sin(6.28 * hue), 0.55 + 0.2 * Math.cos(6.28 * hue), 0.85];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = x / w, v = y / h;
    const hill = 0.62 + 0.08 * Math.sin(u * 9 + i) + 0.04 * Math.sin(u * 23 + 2 * i);
    let c = v < hill ? sky.map((s, k) => s * (0.75 + 0.35 * v) + (k === 0 ? 0.1 * v : 0)) : [0.25 + 0.2 * hue, 0.45 - 0.1 * v, 0.2];
    if (Math.abs((u * 8) % 1 - 0.5) < 0.012 && v > hill - 0.1) c = [0.15, 0.12, 0.1]; // posts, to see the camera move
    const sunD = Math.hypot(u - (0.2 + 0.6 * hue), v - 0.2);
    if (sunD < 0.06) c = [1, 0.92, 0.6];
    for (const f of p.faces ?? []) {
      const cx = f.x + f.w / 2, cy = f.y + f.h / 2;
      const d = Math.hypot((u - cx) / (f.w / 2), (v - cy) / (f.h / 2));
      if (d < 1) {
        c = [0.86, 0.66, 0.52];
        const eye = Math.min(Math.hypot((u - (cx - f.w * 0.18)) / f.w, (v - (cy - f.h * 0.1)) / f.h), Math.hypot((u - (cx + f.w * 0.18)) / f.w, (v - (cy - f.h * 0.1)) / f.h));
        if (eye < 0.07) c = [0.1, 0.08, 0.08];
        if (Math.abs((v - (cy + f.h * 0.22)) / f.h) < 0.03 && Math.abs((u - cx) / f.w) < 0.2) c = [0.55, 0.2, 0.2];
      } else if (d < 1.12) c = [0.2, 0.15, 0.1];
    }
    px.set(c, (y * w + x) * 3);
  }
  return { w, h, px };
}

function sample(img: Img, sx: number, sy: number): [number, number, number] {
  const fx = Math.max(0, Math.min(img.w - 1.001, sx * img.w - 0.5)), fy = Math.max(0, Math.min(img.h - 1.001, sy * img.h - 0.5));
  const x0 = Math.floor(fx), y0 = Math.floor(fy), ax = fx - x0, ay = fy - y0;
  const at = (x: number, y: number, c: number) => img.px[(y * img.w + x) * 3 + c];
  return [0, 1, 2].map(c => (at(x0, y0, c) * (1 - ax) + at(x0 + 1, y0, c) * ax) * (1 - ay) + (at(x0, y0 + 1, c) * (1 - ax) + at(x0 + 1, y0 + 1, c) * ax) * ay) as [number, number, number];
}

// A box blur (three passes look like the phone's title card; one wide horizontal pass like a whip's motion blur).
export function blurImg(img: Img, rx: number, ry: number, passes: number): Img {
  let cur = Float32Array.from(img.px);
  const pass = (src: Float32Array, r: number, horizontal: boolean) => {
    const out = new Float32Array(src.length);
    const len = horizontal ? img.w : img.h, count = horizontal ? img.h : img.w;
    for (let k = 0; k < count; k++) for (let i = 0; i < len; i++) for (let c = 0; c < 3; c++) {
      let sum = 0;
      for (let d = -r; d <= r; d++) {
        const j = Math.min(len - 1, Math.max(0, i + d));
        sum += src[((horizontal ? k * img.w + j : j * img.w + k) * 3) + c];
      }
      out[((horizontal ? k * img.w + i : i * img.w + k) * 3) + c] = sum / (2 * r + 1);
    }
    return out;
  };
  for (let p = 0; p < passes; p++) { if (rx) cur = pass(cur, rx, true); if (ry) cur = pass(cur, ry, false); }
  return { w: img.w, h: img.h, px: cur };
}

export const TITLE_DARKEN = 0.6; // core/Reel.kt TITLE_DARKEN: the title card is blurred and darkened on the phone (TitleCard.kt)

// One frame of the plan at time t, at w x h. `soft` and `streak` are the blurred copies of each photo (title card, whip).
export function renderFrame(plan: ComposePlan, images: Img[], t: number, w: number, h: number, soft?: Img[], streak?: Img[]): Img {
  const photoIx = (uri: string) => Number(uri.slice(1)); // the sample photos are p0..p7
  const f = reelFrameAt(plan, t);
  const reel = plan.reel!;
  const px = new Float32Array(w * h * 3);
  const titleOn = !!(reel.title && f.title);
  const layerAt = (l: NonNullable<typeof f.over>, u: number, v: number): [number, number, number] | null => {
    const lu = 0.5 + (u - l.dx - 0.5) / l.scale, lv = 0.5 + (v - 0.5) / l.scale;
    if (lu < 0 || lu > 1 || lv < 0 || lv > 1) return null;
    const ix = photoIx(plan.clips[l.shot].uri);
    const titleCard = !!reel.title && l.shot === 0;
    const src = titleCard && soft ? soft[ix] : l.blur > 0 && streak ? streak[ix] : images[ix];
    let c = sample(src, l.rect.x + lu * l.rect.w, l.rect.y + lv * l.rect.h);
    if (titleCard) c = c.map(x => x * TITLE_DARKEN) as typeof c;
    return lookRgb(reel.look, c);
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = (x + 0.5) / w, v = (y + 0.5) / h;
    let c = layerAt(f.base, u, v) ?? [0, 0, 0];
    if (f.over) {
      const o = layerAt(f.over, u, v);
      if (o) c = c.map((b, k) => b * (1 - f.over!.alpha) + o[k] * f.over!.alpha) as typeof c;
    }
    if (f.title) {
      // The title: a block of white standing in for the words, rising into place.
      const ty = 0.46 + 0.04 * f.title.rise;
      if (v > ty && v < ty + 0.05 && u > 0.18 && u < 0.82 && (Math.floor(u * 40) % 3 !== 2)) c = c.map(b => b * (1 - f.title!.alpha) + f.title!.alpha) as typeof c;
    }
    if (f.tint) {
      const to = f.tint.color === 'white' ? 1 : 0;
      c = c.map(b => b * (1 - f.tint!.amount) + to * f.tint!.amount) as typeof c;
    }
    px.set(c, (y * w + x) * 3);
  }
  return { w, h, px };
}

function sheet(frames: Img[], cols: number, gap = 6): Img {
  const rows = Math.ceil(frames.length / cols);
  const fw = frames[0].w, fh = frames[0].h;
  const W = cols * fw + (cols + 1) * gap, H = rows * fh + (rows + 1) * gap;
  const px = new Float32Array(W * H * 3).fill(0.93);
  frames.forEach((f, i) => {
    const ox = gap + (i % cols) * (fw + gap), oy = gap + Math.floor(i / cols) * (fh + gap);
    for (let y = 0; y < fh; y++) px.set(f.px.subarray(y * fw * 3, (y + 1) * fw * 3), ((oy + y) * W + ox) * 3);
  });
  return { w: W, h: H, px };
}

// --- The sample reels ------------------------------------------------------------------------------------------------
export function samplePhotos(): ReelPhoto[] {
  return [
    { uri: 'p0', width: 4000, height: 3000, faces: [{ x: 0.62, y: 0.3, w: 0.09, h: 0.13 }, { x: 0.76, y: 0.34, w: 0.08, h: 0.12 }] },
    { uri: 'p1', width: 3000, height: 4000, faces: [] },
    { uri: 'p2', width: 4000, height: 3000, faces: [{ x: 0.08, y: 0.35, w: 0.1, h: 0.14 }] },
    { uri: 'p3', width: 4000, height: 3000, faces: [] },
    { uri: 'p4', width: 3000, height: 4000, faces: [{ x: 0.4, y: 0.25, w: 0.2, h: 0.15 }] },
    { uri: 'p5', width: 6000, height: 2000, faces: [] },
    { uri: 'p6', width: 4000, height: 3000, faces: [{ x: 0.3, y: 0.4, w: 0.07, h: 0.1 }, { x: 0.45, y: 0.38, w: 0.07, h: 0.1 }, { x: 0.6, y: 0.41, w: 0.07, h: 0.1 }] },
    { uri: 'p7', width: 3000, height: 3000, faces: [] },
  ];
}
export function beatGrid(bpm: number, songS: number): BeatGrid {
  const beats = Array.from({ length: Math.floor(songS * bpm / 60) }, (_, i) => +(0.25 + i * 60 / bpm).toFixed(4));
  return { bpm, beats, downbeat: 0, confidence: 0.8, bestStartS: 20 };
}

function main(out: string) {
  mkdirSync(out, { recursive: true });
  const photos = samplePhotos();
  const images = photos.map((p, i) => photoImage(i, p));
  const soft = images.map(im => blurImg(im, Math.max(2, Math.round(im.w / 40)), Math.max(2, Math.round(im.w / 40)), 3));
  const streak = images.map(im => blurImg(im, Math.max(2, Math.round(im.w / 25)), 0, 2));
  const draw = (plan: ComposePlan, t: number, W: number, H: number) => renderFrame(plan, images, t, W, H, soft, streak);
  const written: string[] = [];
  for (const preset of ['calm', 'upbeat', 'cinematic'] as ReelPreset[]) {
    const r = planReel(photos, {
      preset, length: 30, title: { text: 'Lahore trip', sub: 'November' }, seed: 7,
      song: preset === 'upbeat' ? { uri: 'song', name: 'Song', durationS: 120, grid: beatGrid(120, 120) } : undefined,
    });
    if (!r.ok) throw new Error(r.reason);
    const plan = r.plan;
    const starts = shotStarts(plan);
    const total = starts.at(-1)! + plan.clips.at(-1)!.outS;
    const W = 216, H = 384;
    // Each shot at its start, middle and end: the pan and zoom.
    const motion = plan.clips.flatMap((c, i) => [0.02, 0.5, 0.98].map(a => draw(plan, starts[i] + a * c.outS * (i < plan.clips.length - 1 ? 0.7 : 0.5), W, H)));
    const a = join(out, `${preset}-motion.png`);
    writeFileSync(a, png(sheet(motion, 9)));
    // The first transition of each kind, in six steps, and the ending.
    const strips: Img[] = [];
    const seen = new Set<string>();
    plan.reel!.transitions.forEach((t, i) => {
      if (t.durS <= 0 || seen.has(t.kind)) return;
      seen.add(t.kind);
      const end = starts[i + 1];
      for (let k = 0; k < 6; k++) strips.push(draw(plan, end - t.durS + (k + 0.5) * t.durS / 6, W, H));
    });
    for (let k = 0; k < 6; k++) strips.push(draw(plan, total - plan.reel!.outro!.durS + (k + 0.5) * plan.reel!.outro!.durS / 6, W, H));
    const b = join(out, `${preset}-transitions.png`);
    writeFileSync(b, png(sheet(strips, 6)));
    written.push(`${a} (${plan.clips.length} shots, ${total.toFixed(2)} s, ${plan.fps} fps, ${r.onBeat ? 'on the beat' : 'even'}: ${plan.reel!.transitions.map(t => t.kind).join(', ')})`, b);
  }
  console.log(written.join('\n'));
}

if (process.argv[1]?.endsWith('reel-frames.ts')) main(process.argv[2] ?? 'reel-frames');
