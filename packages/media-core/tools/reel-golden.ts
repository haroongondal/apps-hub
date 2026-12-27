// Writes fixtures/reel-golden.json: reel plans from planReel with the pan and zoom rectangles, the looks and the music gain
// sampled at fixed times. The Kotlin side (ReelMotion, ReelLooks, the plan decoder) is tested against this file, and
// reel-golden.test.ts fails when the file no longer matches what the TypeScript produces.
//   node packages/media-core/tools/reel-golden.ts            (rewrite)
import { writeFileSync } from 'node:fs';
import { LOOKS, musicGainAt, planReel, rectAt, reelFrameAt, reelProblem, shotStarts, type ReelPhoto, type ReelPreset } from '../src/index.ts';
import type { ComposePlan } from '../src/types.ts';
import { beatGrid, samplePhotos } from './reel-frames.ts';

const r6 = (v: number) => Math.round(v * 1e6) / 1e6;

export function golden() {
  const photos: ReelPhoto[] = samplePhotos();
  const cases = (['calm', 'upbeat', 'cinematic'] as ReelPreset[]).map(preset => {
    const r = planReel(photos, {
      preset, length: 30, title: { text: 'Lahore trip', sub: 'November' }, seed: 7,
      // Calm's song is shorter than its reel, so it starts again twice.
      song: { uri: 'content://song', name: 'Song', durationS: preset === 'calm' ? 12.5 : 120, volume: preset === 'calm' ? 0.8 : 1, grid: preset === 'calm' ? null : beatGrid(preset === 'upbeat' ? 128 : 92, 120) },
    });
    if (!r.ok) throw new Error(r.reason);
    const plan: ComposePlan = r.plan;
    const starts = shotStarts(plan);
    const total = starts.at(-1)! + plan.clips.at(-1)!.outS;
    const rects = plan.clips.flatMap((c, i) => [0, 0.25, 0.5, 0.75, 1].map(a => {
      const q = rectAt(plan, i, a * c.outS);
      return { shot: i, localS: r6(a * c.outS), rect: [q.x, q.y, q.w, q.h].map(r6) };
    }));
    // Even samples over the whole reel, then three inside every transition (so every kind, the whip included, is checked).
    const times = [...Array.from({ length: 41 }, (_, k) => (k / 40) * total),
      ...plan.reel!.transitions.flatMap((tr, i) => (tr.durS > 0 ? [0.1, 0.5, 0.9].map(u => starts[i + 1] - tr.durS + u * tr.durS) : []))];
    const frames = times.map(tt => {
      const t = r6(tt);
      const f = reelFrameAt(plan, t);
      return { t, shot: f.base.shot, over: f.over ? { shot: f.over.shot, alpha: r6(f.over.alpha), dx: r6(f.over.dx), scale: r6(f.over.scale), blur: f.over.blur } : null,
        baseScale: r6(f.base.scale), tint: f.tint ? { color: f.tint.color, amount: r6(f.tint.amount) } : null,
        title: f.title ? { alpha: r6(f.title.alpha), rise: r6(f.title.rise) } : null };
    });
    const gains = Array.from({ length: 21 }, (_, k) => { const t = r6((k / 20) * total); return { t, gain: r6(musicGainAt(plan, t)) }; });
    return { name: preset, plan, starts: starts.map(r6), problem: reelProblem(plan), rects, frames, gains };
  });
  return { note: 'Written by packages/media-core/tools/reel-golden.ts; do not edit by hand.', looks: LOOKS, cases };
}

export const goldenText = () => JSON.stringify(golden(), null, 1) + '\n';

if (process.argv[1]?.endsWith('reel-golden.ts')) writeFileSync(new URL('../fixtures/reel-golden.json', import.meta.url), goldenText());
