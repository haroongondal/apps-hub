import { normalizeForSearch } from './normalize.ts';

const MAX_TOKENS = 8;

/**
 * "Invo café" → '"Invo"* "café"*'. Null for blank input (list mode). Quoting makes FTS5
 * operators literal; tokens are ANDed. Normalised like the indexed text (SPEC §4.3).
 */
export function ftsQuery(input: string): string | null {
  const tokens = normalizeForSearch(input)
    .split(/\s+/)
    .filter(Boolean) // also drops a token that normalised to nothing, e.g. a lone tatweel
    .slice(0, MAX_TOKENS)
    .map((token) => `"${token.replace(/"/g, '""')}"*`);
  return tokens.length ? tokens.join(' ') : null;
}

/**
 * The words of `input` as the index splits them: normalised (SPEC §4.3), lower case, split at anything that is not a letter,
 * mark or digit ("INV-2231" gives "inv" and "2231"), each once, in order.
 */
export function searchTokens(input: string): string[] {
  const out: string[] = [];
  for (const token of normalizeForSearch(input).toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u)) {
    if (token && !out.includes(token)) out.push(token);
  }
  return out;
}

/** Any of the tokens, each prefix-matched: '"inv"* OR "2231"*'. Null when there are none. Tokens from `searchTokens` hold no quotes. */
export function ftsAnyQuery(tokens: readonly string[]): string | null {
  const kept = tokens.filter(Boolean).slice(0, MAX_TOKENS);
  return kept.length ? kept.map((t) => `"${t.replace(/"/g, '""')}"*`).join(' OR ') : null;
}
