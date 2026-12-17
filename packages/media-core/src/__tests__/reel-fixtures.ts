// Synthetic reel candidates: what the phone measures for receipts, screenshots, memes, people, places and plain photos.
import { rng } from '../reel-pick.ts';
import type { KindScores, ReelCandidate } from '../reel-score.ts';

export type Kind = 'receipt' | 'document' | 'screenshot' | 'meme' | 'people' | 'place' | 'event' | 'plain';
export const BAD_KINDS: Kind[] = ['receipt', 'document', 'screenshot', 'meme'];

const KINDS: Record<Kind, KindScores> = {
  receipt: { document: 0.78, screen: 0.04, graphic: 0.03, people: 0.02, place: 0.05, event: 0.08 },
  document: { document: 0.7, screen: 0.08, graphic: 0.08, people: 0.02, place: 0.06, event: 0.06 },
  screenshot: { document: 0.12, screen: 0.66, graphic: 0.1, people: 0.04, place: 0.04, event: 0.04 },
  meme: { document: 0.08, screen: 0.12, graphic: 0.62, people: 0.1, place: 0.04, event: 0.04 },
  people: { document: 0.03, screen: 0.02, graphic: 0.03, people: 0.62, place: 0.12, event: 0.18 },
  place: { document: 0.02, screen: 0.02, graphic: 0.02, people: 0.06, place: 0.78, event: 0.1 },
  event: { document: 0.05, screen: 0.03, graphic: 0.04, people: 0.28, place: 0.1, event: 0.5 },
  plain: { document: 0.12, screen: 0.08, graphic: 0.1, people: 0.2, place: 0.3, event: 0.2 },
};

export function vec(r: () => number, near?: Int8Array, spread = 1): Int8Array {
  return Int8Array.from({ length: 512 }, (_, i) => Math.max(-127, Math.min(127, Math.round(near ? near[i] + (r() - 0.5) * 60 * spread : (r() - 0.5) * 220))));
}

export interface FixtureOptions { seed: number; clip?: boolean; start?: number }

// count photos over a few days in bursts; each kind gets its typical size, folder, pixels and CLIP kinds.
export function makeCandidates(count: number, o: FixtureOptions): (ReelCandidate & { kind: Kind })[] {
  const r = rng(o.seed);
  const start = o.start ?? new Date(2026, 10, 1, 9).getTime();
  const out: (ReelCandidate & { kind: Kind })[] = [];
  let t = start;
  let burstVec: Int8Array | null = null;
  for (let i = 0; i < count; i++) {
    const newBurst = r() < 0.15;
    t += newBurst ? (2 + r() * 20) * 3_600_000 : (10 + r() * 400) * 1000;
    if (newBurst || !burstVec) burstVec = vec(r);
    const roll = r();
    const kind: Kind = roll < 0.12 ? 'receipt' : roll < 0.18 ? 'document' : roll < 0.3 ? 'screenshot' : roll < 0.38 ? 'meme' : roll < 0.6 ? 'people' : roll < 0.75 ? 'place' : roll < 0.85 ? 'event' : 'plain';
    const bad = BAD_KINDS.includes(kind);
    // Half of the screenshots sit in the camera roll with no folder hint (forwarded or saved elsewhere).
    const folder = kind === 'screenshot' && r() < 0.5 ? 'Pictures/Screenshots/' : kind === 'meme' && r() < 0.5 ? 'WhatsApp/Media/WhatsApp Images/' : bad && r() < 0.3 ? 'Download/' : 'DCIM/Camera/';
    const camera = !bad && folder === 'DCIM/Camera/' ? r() < 0.95 : kind === 'receipt' || kind === 'document' ? r() < 0.8 : false;
    const portrait = r() < 0.6;
    const [w, h] = kind === 'screenshot' ? [1080, 2400] : kind === 'meme' ? [1080, 1080] : portrait ? [3000, 4000] : [4000, 3000];
    const faces = kind === 'people' || kind === 'event' ? Array.from({ length: 1 + Math.floor(r() * 4) }, () => ({ x: 0.15 + r() * 0.5, y: 0.15 + r() * 0.3, w: 0.08 + r() * 0.08, h: 0.08 + r() * 0.08 })) : [];
    const own = bad ? vec(r) : vec(r, burstVec, r() < 0.2 ? 0.2 : 1.5);
    out.push({
      kind,
      uri: `content://media/external/images/media/${1000 + i}`,
      takenAt: Math.round(t),
      width: w, height: h,
      mime: kind === 'screenshot' ? 'image/png' : 'image/jpeg',
      folder, camera,
      screenSized: kind === 'screenshot',
      sharpness: 150 + r() * 600,
      pixels: kind === 'receipt' || kind === 'document'
        ? { paper: 0.5 + r() * 0.4, colour: r() * 12, edges: 0.2 + r() * 0.2, rhythm: 0.55 + r() * 0.4, flat: 0.3 + r() * 0.3 }
        : kind === 'meme' || kind === 'screenshot'
          ? { paper: r() * 0.4, colour: 10 + r() * 40, edges: 0.1 + r() * 0.2, rhythm: r() * 0.6, flat: 0.72 + r() * 0.25 }
          : { paper: r() * 0.1, colour: 25 + r() * 50, edges: 0.05 + r() * 0.15, rhythm: r() * 0.3, flat: r() * 0.4 },
      kinds: o.clip === false ? null : KINDS[kind],
      relevance: null,
      verdict: { blurry: r() < 0.05, dark: r() < 0.03, group: null, best: false },
      vec: o.clip === false ? null : own,
      faces,
    });
  }
  return out;
}
