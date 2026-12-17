// Picks a reel's photos from the candidates: hard excludes, scores, a fair share for every moment, and no two picks too alike
// (reel-redesign.md, section 4.6). Pure and seeded, so "Shuffle picks" is repeatable and the tests are exact.
import { moments } from './reel-moments.ts';
import {
  cosine, hardExclude, NO_RULES, peopleScore, scoreContext, scorePhoto,
  type LeftOutReason, type NeverRules, type ReelCandidate,
} from './reel-score.ts';

export const MIN_PICKS = 6;
export const MAX_PICKS = 40;
export const MMR_SCORE = 0.7;
export const MMR_SIMILAR = 0.3;
export const NEAR_MS = 90_000;
export const NEAR_COSINE = 0.85;
export const SWAP_CHOICES = 6;
export const SHUFFLE_NOISE = 0.3;

export interface LeftOut { uri: string; reason: LeftOutReason }

export interface PickOptions {
  count: number;
  rules?: NeverRules;
  seed?: number; // 0: no shuffle
  removed?: string[]; // the owner took these out of this reel
  forced?: string[]; // the owner said "Use it anyway" or swapped these in: always picked, never excluded
}

export interface Picked {
  picks: string[]; // in reel order: the hero, then time order, then the closer
  leftOut: LeftOut[]; // hard excludes, in time order
  scores: Map<string, number>;
  momentOf: Map<string, number>; // moment index per usable photo
  short: boolean; // fewer good photos than the reel wanted
}

// mulberry32
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 0..1 how alike two photos are: CLIP cosine when both have vectors, else the same Clean up group, else nothing.
export function similarity(a: ReelCandidate, b: ReelCandidate): number {
  if (a.vec && b.vec) return Math.max(0, cosine(a.vec, b.vec));
  if (a.verdict?.group && a.verdict.group === b.verdict?.group) return 1;
  return Math.abs(a.takenAt - b.takenAt) <= NEAR_MS ? NEAR_COSINE : 0;
}

function tooClose(c: ReelCandidate, picked: ReelCandidate[]): boolean {
  return picked.some(p => Math.abs(p.takenAt - c.takenAt) <= NEAR_MS && similarity(p, c) >= NEAR_COSINE)
    || picked.some(p => !!c.verdict?.group && p.verdict?.group === c.verdict.group);
}

function mmrValue(c: ReelCandidate, score: number, picked: ReelCandidate[]): number {
  const sim = picked.length ? Math.max(...picked.map(p => similarity(p, c))) : 0;
  return MMR_SCORE * score - MMR_SIMILAR * sim;
}

// Splits n picks across moments in proportion to sqrt(size), with at least one for every moment holding a photo scoring above
// the median, never more than a moment holds (largest remainder).
export function shares(sizes: number[], strong: boolean[], n: number): number[] {
  const out = sizes.map(() => 0);
  const must = sizes.map((s, i) => (strong[i] && s > 0 ? 1 : 0));
  let left = n;
  // When even the musts do not fit, the biggest moments get them.
  const mustOrder = sizes.map((s, i) => i).filter(i => must[i]).sort((a, b) => sizes[b] - sizes[a] || a - b);
  for (const i of mustOrder) if (left > 0) { out[i] = 1; left--; }
  for (let round = 0; left > 0 && round < 64; round++) {
    const room = sizes.map((s, i) => s - out[i]);
    const weights = sizes.map((s, i) => (room[i] > 0 ? Math.sqrt(s) : 0));
    const total = weights.reduce((a, b) => a + b, 0);
    if (!total) break;
    const want = weights.map(w => (w / total) * left);
    const add = want.map((w, i) => Math.min(room[i], Math.floor(w)));
    let given = add.reduce((a, b) => a + b, 0);
    const byRest = want.map((w, i) => i).sort((a, b) => (want[b] - Math.floor(want[b])) - (want[a] - Math.floor(want[a])) || a - b);
    for (const i of byRest) if (given < left && room[i] - add[i] > 0) { add[i]++; given++; }
    add.forEach((a, i) => { out[i] += a; });
    left -= given;
    if (!given) break;
  }
  return out;
}

const groupPhoto = (c: ReelCandidate) => (c.faces?.length ?? 0) >= 3 || (c.kinds ? c.kinds.people >= 0.25 : false);

export function pickReel(cands: ReelCandidate[], opts: PickOptions): Picked {
  const rules = opts.rules ?? NO_RULES;
  const removed = new Set(opts.removed ?? []);
  const forced = new Set(opts.forced ?? []);
  const seen = new Set<string>();
  const unique = cands.filter(c => !seen.has(c.uri) && !!seen.add(c.uri)).sort((a, b) => a.takenAt - b.takenAt || (a.uri < b.uri ? -1 : 1));
  const leftOut: LeftOut[] = [];
  const usable: ReelCandidate[] = [];
  for (const c of unique) {
    if (removed.has(c.uri)) continue;
    const reason = forced.has(c.uri) ? null : hardExclude(c, rules);
    if (reason) leftOut.push({ uri: c.uri, reason }); else usable.push(c);
  }
  // A repeat of a photo already in: the copy Clean up keeps wins, else the sharper one. Photos the owner forced in are
  // never folded into a group: each one stays, and the group keeps one other copy only when none of it was forced.
  const keeper = new Map<string, ReelCandidate>();
  const forcedGroups = new Set(usable.filter(c => forced.has(c.uri) && c.verdict?.group).map(c => c.verdict!.group!));
  for (const c of usable) {
    const g = c.verdict?.group;
    if (!g || forced.has(c.uri) || forcedGroups.has(g)) continue;
    const held = keeper.get(g);
    if (!held || (c.verdict!.best && !held.verdict?.best) || (c.verdict!.best === !!held.verdict?.best && (c.sharpness ?? 0) > (held.sharpness ?? 0))) keeper.set(g, c);
  }
  const pool = usable.filter(c => {
    const g = c.verdict?.group;
    if (!g || forced.has(c.uri) || keeper.get(g) === c) return true;
    leftOut.push({ uri: c.uri, reason: 'repeat' });
    return false;
  });
  leftOut.sort((a, b) => (unique.findIndex(c => c.uri === a.uri)) - (unique.findIndex(c => c.uri === b.uri)));

  const ctx = scoreContext(pool);
  const noise = opts.seed ? rng(opts.seed) : null;
  const scores = new Map(pool.map(c => [c.uri, scorePhoto(c, ctx) + (noise ? (noise() - 0.5) * SHUFFLE_NOISE : 0)]));
  const groups = moments(pool.map(c => c.takenAt)).map(ix => ix.map(i => pool[i]));
  const momentOf = new Map<string, number>();
  groups.forEach((g, m) => g.forEach(c => momentOf.set(c.uri, m)));

  const n = Math.min(Math.max(0, Math.round(opts.count)), MAX_PICKS, pool.length);
  const sorted = [...scores.values()].sort((a, b) => a - b);
  const med = sorted.length ? sorted[sorted.length >> 1] : 0;
  const strong = groups.map(g => g.some(c => scores.get(c.uri)! > med || forced.has(c.uri)));
  const quota = shares(groups.map(g => g.length), strong, n);
  // Forced photos come first and count toward their moment's share.
  const picked: ReelCandidate[] = [];
  groups.forEach((g, m) => {
    const mine: ReelCandidate[] = g.filter(c => forced.has(c.uri));
    picked.push(...mine);
    const rest = g.filter(c => !forced.has(c.uri));
    while (mine.length < quota[m] && rest.length) {
      const already = [...picked];
      const ok = rest.filter(c => !tooClose(c, already));
      const from = ok.length ? ok : [];
      if (!from.length) break;
      let best = from[0], bestV = -Infinity;
      for (const c of from) { const v = mmrValue(c, scores.get(c.uri)!, already); if (v > bestV) { bestV = v; best = c; } }
      mine.push(best); picked.push(best);
      rest.splice(rest.indexOf(best), 1);
    }
  });
  // Moments that ran out of distinct photos leave room: fill it from the best of what is left anywhere.
  const rest = pool.filter(c => !picked.includes(c));
  while (picked.length < n && rest.length) {
    const ok = rest.filter(c => !tooClose(c, picked));
    if (!ok.length) break;
    let best = ok[0], bestV = -Infinity;
    for (const c of ok) { const v = mmrValue(c, scores.get(c.uri)!, picked); if (v > bestV) { bestV = v; best = c; } }
    picked.push(best);
    rest.splice(rest.indexOf(best), 1);
  }
  return { picks: reelOrder(picked, scores).map(c => c.uri), leftOut, scores, momentOf, short: picked.length < Math.min(opts.count, MAX_PICKS) };
}

// The hero (the best people photo, else the best photo) opens; a group photo closes when there is one; the rest run in time order.
export function reelOrder(picked: ReelCandidate[], scores: Map<string, number>): ReelCandidate[] {
  if (picked.length < 3) return [...picked].sort((a, b) => a.takenAt - b.takenAt);
  const by = (a: ReelCandidate, b: ReelCandidate) => (scores.get(b.uri) ?? 0) - (scores.get(a.uri) ?? 0) || a.takenAt - b.takenAt;
  const people = picked.filter(c => peopleScore(c) >= 0.3).sort(by);
  const hero = people[0] ?? [...picked].sort(by)[0];
  const closer = picked.filter(c => c !== hero && groupPhoto(c)).sort(by)[0];
  const middle = picked.filter(c => c !== hero && c !== closer).sort((a, b) => a.takenAt - b.takenAt);
  return closer ? [hero, ...middle, closer] : [hero, ...middle];
}

// The next best photos from the same moment as `uri` that are not in the reel or left out, for Swap. Photos much like one
// the owner took out of this reel earlier in the session (the same Clean up group, or a CLIP cosine of NEAR_COSINE or more)
// go last: the owner already said no to that picture.
export function swapChoices(cands: ReelCandidate[], result: Picked, uri: string, limit = SWAP_CHOICES, removed: string[] = []): string[] {
  const m = result.momentOf.get(uri);
  const inReel = new Set(result.picks);
  const by = new Map(cands.map(c => [c.uri, c]));
  const base = by.get(uri);
  const gone = removed.filter(u => u !== uri).map(u => by.get(u)).filter((c): c is ReelCandidate => !!c);
  const turnedDown = (u: string): boolean => {
    const c = by.get(u);
    return !!c && gone.some(r => (c.vec && r.vec ? cosine(c.vec, r.vec) >= NEAR_COSINE : !!c.verdict?.group && c.verdict.group === r.verdict?.group));
  };
  const others = [...result.momentOf.entries()].filter(([u, mm]) => !inReel.has(u) && (m === undefined || mm === m)).map(([u]) => u);
  const fresh = others.filter(u => !turnedDown(u));
  // Too few in the moment: the nearest in time from anywhere.
  const pool = fresh.length >= limit || m === undefined ? others
    : [...others, ...[...result.momentOf.keys()].filter(u => !inReel.has(u) && !others.includes(u))
      .sort((a, b) => Math.abs(by.get(a)!.takenAt - (base?.takenAt ?? 0)) - Math.abs(by.get(b)!.takenAt - (base?.takenAt ?? 0)))];
  const down = new Set(pool.filter(turnedDown));
  const mine = new Set(others);
  return pool.sort((a, b) => (down.has(a) ? 1 : 0) - (down.has(b) ? 1 : 0)
    || (mine.has(b) ? 1 : 0) - (mine.has(a) ? 1 : 0)
    || (result.scores.get(b) ?? 0) - (result.scores.get(a) ?? 0)).slice(0, limit);
}

// Moves a pick one place earlier (-1) or later (+1) in the reel order; the ends stay put when there is nowhere to go.
export function movePick(picks: string[], uri: string, by: -1 | 1): string[] {
  const i = picks.indexOf(uri);
  const j = i + by;
  if (i < 0 || j < 0 || j >= picks.length) return picks;
  const out = [...picks];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

// Puts `incoming` where `outgoing` was.
export function swapPick(picks: string[], outgoing: string, incoming: string): string[] {
  return picks.includes(incoming) ? picks : picks.map(u => (u === outgoing ? incoming : u));
}

export interface LeftOutSummary { documents: number; weak: number; yours: number }

export function leftOutSummary(left: LeftOut[]): LeftOutSummary {
  const out = { documents: 0, weak: 0, yours: 0 };
  for (const l of left) {
    if (l.reason === 'screenshot' || l.reason === 'document' || l.reason === 'graphic' || l.reason === 'own') out.documents++;
    else if (l.reason === 'never-folder' || l.reason === 'never-kind' || l.reason === 'like-this') out.yours++;
    else out.weak++;
  }
  return out;
}

// "Left out 12 receipts, screenshots and documents, 9 blurry or repeat photos and 3 you never pick." or null when none.
export function leftOutText(s: LeftOutSummary): string | null {
  const parts = [
    s.documents ? `${s.documents} ${s.documents === 1 ? 'receipt, screenshot or document' : 'receipts, screenshots and documents'}` : '',
    s.weak ? `${s.weak} blurry, small or repeat ${s.weak === 1 ? 'photo' : 'photos'}` : '',
    s.yours ? `${s.yours} you never pick` : '',
  ].filter(Boolean);
  if (!parts.length) return null;
  const list = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
  return `Left out ${list}.`;
}
