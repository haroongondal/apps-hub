import { normalizeForSearch, searchTokens, type SqlValue } from '@apps-hub/library-core';

import type { AskFilters } from './ask-filters.ts';

/**
 * The k best seen so far, best first, kept while rows stream past. Equal scores keep the order they came in,
 * so the result is the same as a stable sort of every row followed by the first k.
 */
export class Best<T> {
  readonly k: number;
  private readonly list: { item: T; score: number }[] = [];
  constructor(k: number) {
    this.k = k;
  }
  push(item: T, score: number): void {
    if (this.k <= 0) return;
    const list = this.list;
    if (list.length === this.k && !(score > list[list.length - 1].score)) return;
    // first place whose score is below this one: after every equal score that came earlier
    let lo = 0;
    let hi = list.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (list[mid].score >= score) lo = mid + 1;
      else hi = mid;
    }
    list.splice(lo, 0, { item, score });
    if (list.length > this.k) list.pop();
  }
  items(): { item: T; score: number }[] {
    return this.list.slice();
  }
}

/**
 * The rows Ask may use, as SQL over `i` (items) and `s` (item_sources, left joined): never an item kept out of Nexus,
 * then only the scopes and dates the question named. Both searches use this, so neither reaches an item the other can't.
 */
export function eligibleSql(f: Pick<AskFilters, 'scopes' | 'since' | 'until'>): { where: string; params: SqlValue[] } {
  const parts = ['NOT EXISTS (SELECT 1 FROM kn_excluded x WHERE x.item_id = i.id)'];
  const params: SqlValue[] = [];
  if (f.scopes) {
    const apps = f.scopes.filter((s) => s !== 'own');
    const any = [...(f.scopes.includes('own') ? ['s.app IS NULL'] : []), ...(apps.length ? [`s.app IN (${apps.map(() => '?').join(', ')})`] : [])];
    parts.push(`(${any.join(' OR ')})`);
    params.push(...apps);
  }
  if (f.since !== null) {
    parts.push('COALESCE(s.source_at, i.created_at) >= ?');
    params.push(f.since);
  }
  if (f.until !== null) {
    parts.push('COALESCE(s.source_at, i.created_at) < ?');
    params.push(f.until);
  }
  return { where: parts.join(' AND '), params };
}

// Question words that would match nearly every item. English, Roman Urdu and Urdu; small on purpose.
const STOP = new Set(
  [
    'a am an and any are about as at be by can did do does for from give had has have how i if in is it its me much many my of on or show so tell that the there this to was were what when where which who whom why will with you your',
    'aur bhi hai hain ho ka ke ki kia kis kitna kitne kitni ko kya kab kahan kaun koi kuch mein main mera mere meri meray ne nahi par pe se tha thi tum wala wali ya batao bataen',
    'اور بھی ہے ہیں کا کے کی کیا کب کہاں کون کو کتنا کتنی کتنے میں میرا میری میرے نے نہیں پر سے تھا تھی یا',
  ]
    .join(' ')
    .split(' ')
    .map((w) => normalizeForSearch(w).toLowerCase()),
);
export const MAX_TERMS = 8;

/** The words of the question worth looking up, folded like the Library index; at most MAX_TERMS. */
export const askTerms = (question: string): string[] => searchTokens(question).filter(counts).slice(0, MAX_TERMS);
const counts = (t: string) => !STOP.has(t) && [...t].length >= 2;
/** All of them, in the form `words` gives. */
export const contentWords = (question: string): string[] => searchTokens(question).filter(counts).flatMap(words);

// For matching inside one chunk: the index's fold, then accents and Arabic marks off, so both sides compare the same way.
const fold = (s: string) => normalizeForSearch(s).toLowerCase().normalize('NFD').replace(/\p{M}+/gu, '');
export const words = (text: string): string[] => fold(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** How many of the terms start a word in the text (the index matches each term as a prefix). */
export function termHits(terms: readonly string[], text: string): number {
  const has = words(text);
  let n = 0;
  for (const t of terms) {
    const f = fold(t);
    if (f && has.some((w) => w.startsWith(f))) n++;
  }
  return n;
}

export const RRF_K = 60;

/**
 * Reciprocal rank fusion: each list adds 1 / (RRF_K + rank). Best first; on a tie the better single rank, then the first list.
 * With an empty second list the order is the first list's.
 */
export function fuse<T>(lists: readonly (readonly T[])[], keyOf: (t: T) => string, k: number): { item: T; score: number }[] {
  const byKey = new Map<string, { item: T; score: number; best: number; list: number }>();
  lists.forEach((list, li) =>
    list.forEach((item, rank) => {
      const key = keyOf(item);
      const got = byKey.get(key);
      const add = 1 / (RRF_K + rank + 1);
      if (got) {
        got.score += add;
        got.best = Math.min(got.best, rank);
      } else byKey.set(key, { item, score: add, best: rank, list: li });
    }),
  );
  return [...byKey.values()]
    .sort((a, b) => b.score - a.score || a.best - b.best || a.list - b.list)
    .slice(0, k)
    .map(({ item, score }) => ({ item, score }));
}
