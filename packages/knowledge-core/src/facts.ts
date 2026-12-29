import { words } from './ask-search.ts';
import { oneLine } from './fence.ts';
import { asciiDigits, looksLikeOneTimeCode } from './sources.ts';

/** A personal fact an item states, as the AI read it. `who` is a name, or "writer" for "I". A relation with no value names somebody without saying who they are. */
export interface Fact {
  who: string;
  kind: string;
  value: string;
  segment: number;
  /** The AI that read it says it is about health; its kind or its words may say so as well. */
  health?: true;
}

interface Kind {
  /** The memory, in the owner's own voice, so it reads like one they wrote. */
  say(value: string, who: string): string;
  /** There is one at a time: a newer item replaces what an older one said. */
  one?: true;
  /** It never changes, so two answers are a contradiction. */
  fixed?: true;
  health?: true;
  /** The word that finds what the owner wrote about the same thing. A relation is found by the name. */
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
  school: { say: (v) => `I studied at ${v}`, hint: 'studied' },
  degree: { say: (v) => `My degree is ${v}`, hint: 'degree' },
  condition: { say: (v) => `My health condition: ${v}`, health: true, hint: 'condition' },
  medicine: { say: (v) => `I take ${v}`, health: true, hint: 'medicine' },
  allergy: { say: (v) => `I am allergic to ${v}`, health: true, hint: 'allergic' },
  interest: { say: (v) => `I like ${v}`, hint: 'like' },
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
    if (f.kind === 'birth' && !birthDate(value)) return [];
    if (f.kind !== 'birth' && holdsSecret(`${who}\n${value}`)) return [];
    if (digits(who) > 5 || digits(value) > (f.kind === 'birth' ? 8 : 5)) return [];
    const segment = Number.isInteger(f.segment) && (f.segment as number) >= 0 && (f.segment as number) < segmentCount ? (f.segment as number) : 0;
    return [{ who, kind: f.kind, value, segment, ...(f.health === true ? { health: true as const } : {}) }];
  });
}

/**
 * The health mark is only ever added, from any sign and at any time: `had` false is the owner's own "not about health", and stays. Used
 * wherever the same fact is seen again.
 */
export const raiseHealth = (had: boolean | null | undefined, sign: boolean | undefined): boolean | null => (had === false ? false : had || sign ? true : null);

export const factKey = (f: Pick<Fact, 'who' | 'kind' | 'value'>): string => `${f.kind}|${words(f.who).join(' ')}|${words(f.value).join(' ')}`;

const TITLES = new Set(['mr', 'dr', 'prof', 'sir']);
// "Mrs. Haroon Khan" is often Haroon Khan's wife. "Begum" is not here: it may be part of a name, so it counts as a word of one.
const HER_TITLES = new Set(words('mrs miss ms madam mst مسز محترمہ'));
const WRITER = new Set(['writer', 'author', 'me', 'i', 'myself', 'user', 'owner']);
/** The document says "I": that is the owner only in a note of their own. */
export const isWriter = (who: string): boolean => {
  const w = words(who).filter((x) => x !== 'the');
  return w.length === 1 && WRITER.has(w[0]);
};

// "Bilal S/O Haroon Khan" is Bilal: what stands after such a word says whose child or wife somebody is, so it never names them. Looked for
// in the same cleaned words the names are compared by, so "S.O.", "S-O" and "S O" are all the one letter and an o.
const KIN = new Set(words('so do wo bin bint ibn walad zauja dukhtar بن بنت ابن ولد زوجہ دختر'));
const KIN_OF = new Set(['son', 'daughter', 'child', 'wife', 'widow', 'husband', 'father', 'mother', 'brother', 'sister', 'baby']);
interface Name {
  all: string[];
  /** The words before such a word: the person. */
  own: string[];
  kin: boolean;
  her: boolean;
}
function readName(text: string): Name {
  const said = words(text);
  const all = said.filter((w) => !TITLES.has(w) && !HER_TITLES.has(w));
  const at = all.findIndex((w, i) => KIN.has(w) || (/^[sdwchfmb]$/.test(w) && all[i + 1] === 'o') || (KIN_OF.has(w) && all[i + 1] === 'of'));
  return { all, own: at < 0 ? all : all.slice(0, at), kin: at >= 0, her: said.some((w) => HER_TITLES.has(w)) };
}
const sameWords = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((w) => b.includes(w)) && b.every((w) => a.includes(w));

function compareNames(his: Name, mine: Name): 'yes' | 'maybe' | 'no' {
  if (his.all.length && his.all.join(' ') === mine.all.join(' ')) return 'yes';
  const [h, m] = [his.own, mine.own];
  if (!h.length || !m.length) return 'no';
  if (sameWords(h, m)) return his.kin && mine.kin ? 'maybe' : 'yes'; // the same name with another father may be another person
  const more = h.filter((w) => !m.includes(w));
  const less = m.filter((w) => !h.includes(w));
  if (!less.length) {
    const first = h.findIndex((w) => m.includes(w));
    const initials = m.length > 1 && h.length === m.length + more.length && more.every((w) => w.length === 1 && h.indexOf(w) > first);
    return initials ? 'yes' : 'maybe';
  }
  return more.length < h.length && more.every((w) => w.length === 1 && less.some((r) => r.startsWith(w))) ? 'maybe' : 'no';
}

/** Whether a name in a document is the owner's: the same words, or an initial more between or after them. Anything less sure, as with a woman's title the owner's own name does not have, is "maybe", which asks. */
export function isOwner(who: string, names: readonly string[]): 'yes' | 'maybe' | 'no' {
  const his = readName(who);
  const found = names.map((n) => {
    const mine = readName(n);
    const answer = compareNames(his, mine);
    return answer === 'yes' && his.her && !mine.her ? 'maybe' : answer;
  });
  return found.includes('yes') ? 'yes' : found.includes('maybe') ? 'maybe' : 'no';
}

const BLOOD = /(?<!\p{L})(ab|a|b|o|0)\s*(?:rh)?\s*(\+|-|\u2212|\u2013|pos|neg)/iu;
const blood = (text: string): string | null => {
  const m = BLOOD.exec(text);
  return m && `${m[1].toLowerCase().replace('0', 'o')}${/\+|pos/i.test(m[2]) ? '+' : '-'}`;
};
const MONTHS = [
  'jan january جنوری', 'feb february فروری', 'mar march مارچ', 'apr april اپریل', 'may مئی', 'jun june جون',
  'jul july جولائی', 'aug august اگست', 'sep sept september ستمبر', 'oct october اکتوبر', 'nov november نومبر', 'dec december دسمبر',
].map(words);
/** The date of birth a text holds, as 1990-05-12, or null. Numbers are read day first, as they are written here. */
export function birthDate(text: string): string | null {
  const t = asciiDigits(text);
  const iso = /(?<!\d)(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/.exec(t);
  const day = /(?<!\d)(\d{1,2})\s?[-/.]\s?(\d{1,2})\s?[-/.]\s?(\d{4})(?!\d)/.exec(t);
  let [y, m, d] = iso ? iso.slice(1).map(Number) : day ? [day[3], day[2], day[1]].map(Number) : [0, 0, 0];
  if (!y) {
    m = MONTHS.findIndex((names) => words(t).some((w) => names.includes(w))) + 1;
    d = Number(/(?<!\d)(\d{1,2})(?:st|nd|rd|th)?(?![\d\p{L}])/iu.exec(t)?.[1]);
    y = Number(/(?<!\d)(\d{4})(?!\d)/.exec(t)?.[1]);
  } else if (m > 12 && d <= 12) [m, d] = [d, m];
  const at = new Date(Date.UTC(y, m - 1, d));
  if (!(y >= 1900 && y <= 2100 && m >= 1) || at.getUTCMonth() !== m - 1 || at.getUTCDate() !== d) return null;
  return at.toISOString().slice(0, 10);
}
// A company is the same with or without these.
const FORM = new Set(['ltd', 'limited', 'pvt', 'private', 'inc', 'llc', 'llp', 'co', 'company', 'corp', 'corporation', 'the']);

/** The words of a value that count when two are compared: "B+" and "B-" differ, "12 May 1990" and "12/05/1990" do not. */
export function valueWords(kind: string, value: string): string[] {
  if (kind === 'blood_group') return [blood(value) ?? words(value).join('')];
  if (kind === 'birth') return [birthDate(value) ?? words(value).join(' ')];
  const all = words(value);
  const some = all.filter((w) => !FORM.has(w));
  return some.length ? some : all;
}
export const sameValue = (a: readonly string[], b: readonly string[]): boolean => a.every((w) => b.includes(w)) || b.every((w) => a.includes(w));

/** True when the owner's own line already says the fact. */
export function alreadySaid(text: string, f: Fact): boolean {
  if (f.kind === 'blood_group') return blood(text) !== null && blood(text) === blood(f.value);
  if (f.kind === 'birth') return birthDate(text) !== null && birthDate(text) === birthDate(f.value);
  const has = words(text);
  return [...valueWords(f.kind, f.value), ...(f.kind === 'relation' ? words(f.who) : [])].every((w) => has.includes(w));
}

/** What a fact is about: one slot holds one answer, or for some kinds several. */
export const slotOf = (f: Pick<Fact, 'kind' | 'who'>): string => (f.kind === 'relation' ? `relation ${words(f.who).join(' ')}` : f.kind);

const SECRET =
  /(?<![\p{L}\p{N}])(?:pass\s?(?:words?|codes?|phrases?)|passwd|pwd|wi-?\s?fi\s*(?:pass|key)|pin|cvv|cvc|otp|(?:secret|api|private|recovery) key|(?:seed|recovery) phrase|(?:recovery|login|log-?in|security|access|door|gate|lock) code|\u067E\u0646)(?![\p{L}\p{N}])|\u067E\u0627\u0633\s*\u0648\u0631\u0688/iu;
// "Facebook pass: Zx9!k". The word alone is too common ("boarding pass"), so what follows it has to look like the password itself; "boarding pass: gate 4" is kept back as well.
const LABELLED = /(?<![\p{L}\p{N}])(?:pass|pw|log-?in)\s*(?:[:=\-\u2013\u2014]|is(?![\p{L}\p{N}]))\s*\S/iu;
/** A note with a password or a code in it gives no facts, and no fact holds one. */
export const holdsSecret = (text: string): boolean => SECRET.test(text) || LABELLED.test(text) || looksLikeOneTimeCode(text);
