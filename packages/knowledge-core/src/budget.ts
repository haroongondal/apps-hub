/**
 * How many characters one Ask may send: the sources, the question, the earlier turns and what the owner wrote about themselves. Inflow's Ask had to stay under about 12,000 characters
 * for Groq to accept the request (HTTP 413 above it), and AI hub may send this chat to Groq.
 */
export const ASK_SOURCE_CHARS = 12_000;
/** However long the question is, the sources keep this much room. */
export const MIN_SOURCE_CHARS = 4_000;
/** A CV is cut down to this many characters before any of the owner's own items is left out. */
export const CV_FLOOR = 1_500;

/** 'memory' is never left out: memory.ts keeps it small. Left out first to last: earlier turns of the chat, oldest first, then graph ideas, then messages read from other apps, then the CVs are cut, then the owner's own items, then whole CVs. */
export type SourceTier = 'memory' | 'turn' | 'atom' | 'message' | 'cv' | 'own';

export interface Budgeted {
  line: string;
  tier: SourceTier;
  /** Higher is a better match; within a tier the lowest goes first, and on a tie the later one. */
  score: number;
}

export interface Fitted {
  /** Position in the list given. */
  index: number;
  /** The line to send; a CV's line may be cut short. */
  line: string;
}

// Never leave half of a surrogate pair at the end of a cut line.
export const cut = (s: string, n: number) => {
  const out = s.slice(0, Math.max(0, n));
  const last = out.charCodeAt(out.length - 1);
  return last >= 0xd800 && last <= 0xdbff ? out.slice(0, -1) : out;
};

/** Keeps the sources in their order and trims the weakest until their lines fit `budget` characters. */
export function fitSources(list: readonly Budgeted[], budget: number = ASK_SOURCE_CHARS): Fitted[] {
  const lines = list.map((s) => s.line as string | null);
  let total = list.reduce((n, s) => n + s.line.length, 0);
  const over = () => total > budget;
  const weakestFirst = (tier: SourceTier) =>
    list
      .map((s, index) => ({ s, index }))
      .filter(({ s }) => s.tier === tier)
      .sort((a, b) => a.s.score - b.s.score || b.index - a.index)
      .map(({ index }) => index);
  const drop = (tier: SourceTier) => {
    for (const i of weakestFirst(tier)) {
      if (!over()) return;
      total -= (lines[i] as string).length;
      lines[i] = null;
    }
  };
  const cvs = list.map((s, i) => (s.tier === 'cv' ? i : -1)).filter((i) => i >= 0).reverse();

  drop('turn');
  drop('atom');
  drop('message');
  for (const i of cvs) {
    if (!over()) break;
    const line = lines[i] as string;
    const shorter = cut(line, Math.max(CV_FLOOR, line.length - (total - budget)));
    total -= line.length - shorter.length;
    lines[i] = shorter;
  }
  drop('own');
  for (const i of cvs) {
    if (!over()) break;
    total -= (lines[i] as string).length;
    lines[i] = null;
  }
  return lines.flatMap((line, index) => (line === null ? [] : [{ index, line }]));
}
