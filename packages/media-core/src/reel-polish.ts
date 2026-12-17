// The reel screen's finishing touches (reel-redesign.md Phase 4): another version with the same photos, a storyboard to
// read when the preview cannot play, and a plain reason on each photo tile for screen readers. Pure, so node --test covers
// them; nothing here leaves the phone.
import type { ComposePlan, ReelTransitionKind } from './types.ts';
import type { ReelPreset } from './reel-plan.ts';
import { peopleScore, percentile, type ReelCandidate, type ScoreContext } from './reel-score.ts';

// "Make another version": the next style, the same photos in the same order.
export const NEXT_PRESET: Record<ReelPreset, ReelPreset> = { calm: 'upbeat', upbeat: 'cinematic', cinematic: 'calm' };

export function anotherVersion(preset: ReelPreset, picks: string[]): { preset: ReelPreset; keep: string[] } {
  return { preset: NEXT_PRESET[preset], keep: [...picks] };
}

// The kept photos that are still among the search's photos (one deleted meanwhile drops out), each once, in order.
export function keptPicks(keep: string[], cands: ReelCandidate[]): string[] {
  const have = new Set(cands.map(c => c.uri));
  return keep.filter((u, i) => have.has(u) && keep.indexOf(u) === i);
}

// ---- storyboard ----

export const TRANSITION_WORDS: Record<ReelTransitionKind, string> = {
  cut: 'a cut', 'dip-black': 'a fade through black', 'dip-white': 'a fade through white', crossfade: 'a crossfade',
  slide: 'a slide', zoom: 'a zoom', whip: 'a whip pan',
};

export interface StoryCard { uri: string; startS: number; durS: number; title: boolean; label: string; then: string | null }

const secs = (s: number) => `${(Math.round(s * 10) / 10).toFixed(1)} s`;

// What the reel will show, shot by shot, when the preview cannot play: the photo, when it starts and ends, and how it
// hands over to the next. The title card counts as its own card.
export function storyboard(plan: ComposePlan): StoryCard[] {
  const reel = plan.reel;
  const out: StoryCard[] = [];
  let at = 0;
  let photo = 0;
  plan.clips.forEach((c, i) => {
    const durS = Math.max(0, c.outS - c.inS);
    const title = !!reel?.shots[i]?.title;
    if (!title) photo++;
    const t = reel?.transitions[i];
    const then = t ? TRANSITION_WORDS[t.kind] ?? null : null;
    const name = title ? 'Title card' : `Photo ${photo}`;
    out.push({
      uri: c.uri, startS: at, durS, title,
      label: `${name}, ${secs(at)} to ${secs(at + durS)}${then ? `, then ${then}` : reel?.outro ? ', then the end' : ''}`,
      then,
    });
    at += durS;
  });
  return out;
}

// ---- why a photo was picked ----

// The strongest one or two reasons, in plain words, from the same signals the score uses.
export function whyPicked(c: ReelCandidate, ctx: ScoreContext, forced = false): string {
  if (forced) return 'You chose it.';
  const reasons: [number, string][] = [];
  if (c.relevance != null && ctx.bestRelevance > 0 && c.relevance / ctx.bestRelevance >= 0.8) reasons.push([1.0, 'it matches your words']);
  const people = peopleScore(c);
  if (people >= 0.3) reasons.push([0.8 * people + 0.2, 'it has people in it']);
  if (typeof c.sharpness === 'number' && ctx.sharpness.length >= 2 && percentile(ctx.sharpness, c.sharpness) >= 0.6) reasons.push([0.5, 'it is sharp']);
  const k = c.kinds;
  if (k && Math.max(k.place, k.event) >= 0.25) reasons.push([0.45, k.event >= k.place ? 'it shows an occasion' : 'it shows the place']);
  if (c.pixels && ctx.colour.length >= 2 && percentile(ctx.colour, c.pixels.colour) >= 0.7) reasons.push([0.3, 'it has good colour']);
  if (c.camera && reasons.length < 2) reasons.push([0.2, 'it was taken with the camera']);
  const top = reasons.sort((a, b) => b[0] - a[0]).slice(0, 2).map(r => r[1]);
  if (!top.length) return 'One of the best photos from its time.';
  return `Picked because ${top.join(' and ')}.`;
}

// The label a screen reader reads for a photo tile in the reel.
export function tileLabel(i: number, n: number, why: string): string {
  return `Photo ${i + 1} of ${n}. ${why}`;
}
