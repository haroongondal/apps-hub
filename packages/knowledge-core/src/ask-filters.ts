import { SOURCE_APPS, type SourceApp } from '@apps-hub/library-core';

/** 'own' is everything the owner added to Nexus; the others are items read from that app. */
export type AskScope = 'own' | SourceApp;

export interface AskFilters {
  /** Null searches everything Ask may search; otherwise only these. */
  scopes: AskScope[] | null;
  /** [since, until) in ms; a message counts by when it happened in its app, the owner's own item by when it was added. */
  since: number | null;
  until: number | null;
  /** The question without the filter words, for the search itself. The model still gets the whole question. */
  rest: string;
}

// Small on purpose: English and Roman Urdu, the few ways the owner says it. Anything else just searches everything.
const NOUNS: Record<AskScope, string> = {
  inflow: '(?:messages|message|texts|sms|emails|inbox|inflow)',
  own: '(?:notes|documents|docs|files|scans)',
  clipboard: '(?:pinned clips|clips|clipboard)',
  deputy: '(?:deputy runs|runs|deputy)',
};
const scopeWords = (noun: string) =>
  new RegExp(
    [
      `\\b(?:from|in|among|across) (?:my |the )?${noun}\\b`,
      `\\b(?:mere|meray|meri|apne|apni) ${noun}(?: (?:mein|main|me|se))?\\b`,
      `\\b${noun} (?:mein|main|se)\\b`,
    ].join('|'),
    'gi',
  );
const SCOPES = (['own', ...SOURCE_APPS] as AskScope[]).map((scope) => ({ scope, words: scopeWords(NOUNS[scope]) }));

const LAST_WEEK = /\b(?:(?:last|past|previous) week|pich+l[aey]+ hafte?)\b/gi;
const LAST_MONTH = /\b(?:(?:last|past|previous) month|pich+l[aey]+ mahine?)\b/gi;
const YEAR = /\b(?:(?:in|during|from|of|for) ((?:19|20)\d\d)|((?:19|20)\d\d) (?:mein|main|me)|saal ((?:19|20)\d\d))\b/gi;

export function parseAskFilters(question: string, now: number): AskFilters {
  let rest = question;
  let took = false;
  const take = (re: RegExp): RegExpExecArray[] => {
    const found = [...rest.matchAll(re)];
    if (found.length) {
      rest = rest.replace(re, ' ');
      took = true;
    }
    return found;
  };

  const scopes = SCOPES.filter(({ words }) => take(words).length > 0).map((s) => s.scope);
  let since: number | null = null;
  let until: number | null = null;
  // Windows start at the previous calendar week (Monday) or month and run to now, so "last week" never misses an item from it.
  if (take(LAST_MONTH).length) {
    const d = new Date(now);
    since = new Date(d.getFullYear(), d.getMonth() - 1, 1).getTime();
  } else if (take(LAST_WEEK).length) {
    const d = new Date(now);
    const sinceMonday = (d.getDay() + 6) % 7;
    since = new Date(d.getFullYear(), d.getMonth(), d.getDate() - sinceMonday - 7).getTime();
  }
  const years = take(YEAR);
  if (since === null && years.length) {
    const year = Number(years[0][1] ?? years[0][2] ?? years[0][3]);
    since = new Date(year, 0, 1).getTime();
    until = new Date(year + 1, 0, 1).getTime();
  }
  rest = rest.replace(/\s+/g, ' ').trim();
  return { scopes: scopes.length ? scopes : null, since, until, rest: took && /[\p{L}\p{N}]/u.test(rest) ? rest : question.trim() };
}
