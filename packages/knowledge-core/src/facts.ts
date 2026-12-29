import { words } from './ask-search.ts';
import { oneLine } from './fence.ts';
import { looksLikeOneTimeCode } from './sources.ts';

/** A personal fact an item states, as the AI read it. `who` is a name, or "writer" for "I". A relation with no value names somebody without saying who they are. */
export interface Fact {
  who: string;
  kind: string;
  value: string;
  segment: number;
}

interface Kind {
  /** The memory, in the owner's own voice, so it reads like one they wrote. */
  say(value: string, who: string): string;
  /** There is one at a time: a newer item replaces what an older one said. */
  one?: true;
  /** It never changes, so two answers are a contradiction. */
  fixed?: true;
  health?: true;
  /** The word that finds what the owner wrote about the same thing. */
  hint?: string;
}

// A closed list, so a deleted fact is known again however the AI words it. Numbers of cards, accounts, phones and IDs are left out on purpose.
export const FACT_KINDS: Readonly<Record<string, Kind>> = {
  birth: { say: (v) => `I was born on ${v}`, one: true, fixed: true, hint: 'born' },
  nationality: { say: (v) => `My nationality is ${v}`, one: true, fixed: true, hint: 'nationality' },
  blood_group: { say: (v) => `My blood group is ${v}`, one: true, fixed: true, health: true, hint: 'blood' },
  home: { say: (v) => `I live in ${v}`, one: true, hint: 'live' },
  job: { say: (v) => `My job is ${v}`, one: true, hint: 'job' },
  employer: { say: (v) => `I work at ${v}`, one: true, hint: 'employer' },
  school: { say: (v) => `I studied at ${v}` },
  degree: { say: (v) => `My degree is ${v}` },
  condition: { say: (v) => `My health condition: ${v}`, health: true },
  medicine: { say: (v) => `I take ${v}`, health: true },
  allergy: { say: (v) => `I am allergic to ${v}`, health: true },
  interest: { say: (v) => `I like ${v}` },
  relation: { say: (v, who) => `My ${v} is ${who}` },
};

const MAX_VALUE = 120;
const digits = (s: string) => s.match(/\p{Nd}/gu)?.length ?? 0;

/** The AI's list is untrusted: only known kinds, short values, no long number and no address. */
export function cleanFacts(raw: unknown, segmentCount: number): Fact[] {
  return (Array.isArray(raw) ? raw.slice(0, 100) : []).flatMap((x): Fact[] => {
    const f = (x ?? {}) as Partial<Record<keyof Fact, unknown>>;
    if (typeof f.who !== 'string' || typeof f.kind !== 'string' || typeof f.value !== 'string' || !Object.keys(FACT_KINDS).includes(f.kind)) return [];
    const [who, value] = [f.who, f.value].map((s) => oneLine(s).replace(/\s+/g, ' ').trim().slice(0, MAX_VALUE).trim());
    if (!words(who).length || (!words(value).length && f.kind !== 'relation') || /:\/\/|www\./i.test(`${who} ${value}`)) return [];
    if (digits(who) > 5 || digits(value) > (f.kind === 'birth' ? 8 : 5)) return [];
    const segment = Number.isInteger(f.segment) && (f.segment as number) >= 0 && (f.segment as number) < segmentCount ? (f.segment as number) : 0;
    return [{ who, kind: f.kind, value, segment }];
  });
}

export const factKey = (f: Pick<Fact, 'who' | 'kind' | 'value'>): string => `${f.kind}|${words(f.who).join(' ')}|${words(f.value).join(' ')}`;

const TITLES = new Set(['mr', 'mrs', 'ms', 'miss', 'dr', 'prof', 'sir', 'madam']);
const WRITER = new Set(['writer', 'author', 'me', 'i', 'myself', 'user', 'owner']);
/** The document says "I": that is the owner only in a note of their own. */
export const isWriter = (who: string): boolean => {
  const w = words(who).filter((x) => x !== 'the');
  return w.length === 1 && WRITER.has(w[0]);
};

/** Whether a name in a document is the owner's: every word of one is in the other, or only a part or initials of it ("maybe"). */
export function isOwner(who: string, names: readonly string[]): 'yes' | 'maybe' | 'no' {
  const his = words(who).filter((w) => !TITLES.has(w));
  let best: 'maybe' | 'no' = 'no';
  for (const name of names) {
    const mine = words(name);
    if (!his.length || !mine.length) continue;
    const [short, long] = his.length <= mine.length ? [his, mine] : [mine, his];
    const inside = short.every((w) => long.includes(w));
    if (inside && (short.length > 1 || long.length === 1)) return 'yes';
    const rest = mine.filter((w) => !his.includes(w));
    const known = his.filter((w) => mine.includes(w));
    if (known.length && his.every((w) => known.includes(w) || (w.length === 1 && rest.some((r) => r.startsWith(w))))) best = 'maybe';
  }
  return best;
}

const BLOOD = /(?<!\p{L})(ab|a|b|o|0)\s*(?:rh)?\s*(\+|-|\u2212|\u2013|pos|neg)/iu;
const blood = (text: string): string | null => {
  const m = BLOOD.exec(text);
  return m && `${m[1].toLowerCase().replace('0', 'o')}${/\+|pos/i.test(m[2]) ? '+' : '-'}`;
};
// A company is the same with or without these.
const FORM = new Set(['ltd', 'limited', 'pvt', 'private', 'inc', 'llc', 'llp', 'co', 'company', 'corp', 'corporation', 'the']);

/** The words of a value that count when two are compared. "B+" and "B-" differ. */
export function valueWords(kind: string, value: string): string[] {
  if (kind === 'blood_group') return [blood(value) ?? words(value).join('')];
  const all = words(value);
  const some = all.filter((w) => !FORM.has(w));
  return some.length ? some : all;
}
export const sameValue = (a: readonly string[], b: readonly string[]): boolean => a.every((w) => b.includes(w)) || b.every((w) => a.includes(w));

/** True when the owner's own line already says the fact. */
export function alreadySaid(text: string, f: Fact): boolean {
  if (f.kind === 'blood_group') return blood(text) !== null && blood(text) === blood(f.value);
  const has = words(text);
  return [...valueWords(f.kind, f.value), ...(f.kind === 'relation' ? words(f.who) : [])].every((w) => has.includes(w));
}

/** What a fact is about: one slot holds one answer, or for some kinds several. */
export const slotOf = (f: Pick<Fact, 'kind' | 'who'>): string => (f.kind === 'relation' ? `relation ${words(f.who).join(' ')}` : f.kind);

const SECRET = /(?<![\p{L}\p{N}])(?:passwords?|passcodes?|passwd|pin|pin code|cvv|cvc|otp|secret key|api key|private key|seed phrase|recovery (?:code|phrase|key))(?![\p{L}\p{N}])|\u067E\u0627\u0633\s*\u0648\u0631\u0688|\u067E\u0646 \u06A9\u0648\u0688/iu;
/** A short note with a password or a code in it is not read for facts. */
export const holdsSecret = (text: string): boolean => SECRET.test(text) || looksLikeOneTimeCode(text);
