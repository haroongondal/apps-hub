import { englishDateWords } from './date-words.ts';
import { eidWindow, ramadanWindow } from './islamic-dates.ts';
import { englishQuery } from './query-words.ts';
import { addClip, addMusic, emptyProject, MAX_STILLS, type AudioSource, type Project, type Source } from './project.ts';

export const REEL_SECONDS = [2, 3, 5] as const;
export const MAX_REEL_PHOTOS = MAX_STILLS;
export const REEL_WIDTH = 720;
export const REEL_HEIGHT = 1280;

export interface DateWindow { fromMs: number; toMs: number }
// hint is only there when a word in Urdu or Arabic script was not understood and nothing else was left to search for.
export interface ReelQuery { words: string; window: DateWindow | null; hint?: string }
export interface TakenPhoto { uri: string; takenAt: number }

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH_WORD = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';
const FILLER = new Set(['from', 'in', 'on', 'during', 'of', 'at', 'taken', 'photos', 'photo', 'pictures', 'picture', 'pics', 'my', 'the', 'for', 'between']);
const DAY_RANGE = /\b(\d{4})-(\d{1,2})-(\d{1,2})\s*(?:to|until|till|through|-|–)\s*(\d{4})-(\d{1,2})-(\d{1,2})\b/;

const at = (y: number, m: number, d: number) => new Date(y, m, d).getTime();
const days = (y: number, m: number, d: number, n: number): DateWindow => ({ fromMs: at(y, m, d), toMs: at(y, m, d + n) });

function realDay(y: number, m: number, d: number): boolean {
  const t = new Date(y, m, d);
  return t.getFullYear() === y && t.getMonth() === m && t.getDate() === d;
}

type Rule = { re: RegExp; window: (m: RegExpExecArray, now: Date) => DateWindow | null };

const RULES: Rule[] = [
  {
    re: DAY_RANGE,
    window: m => {
      const [a, b] = [[+m[1], +m[2] - 1, +m[3]], [+m[4], +m[5] - 1, +m[6]]] as const;
      if (!realDay(...a) || !realDay(...b)) return null;
      const [first, last] = at(...a) <= at(...b) ? [a, b] : [b, a];
      return { fromMs: at(...first), toMs: at(last[0], last[1], last[2] + 1) };
    },
  },
  { re: /\b(\d{4})-(\d{1,2})-(\d{1,2})\b/, window: m => (realDay(+m[1], +m[2] - 1, +m[3]) ? days(+m[1], +m[2] - 1, +m[3], 1) : null) },
  { re: /\btoday\b/, window: (_, n) => days(n.getFullYear(), n.getMonth(), n.getDate(), 1) },
  { re: /\byesterday\b/, window: (_, n) => days(n.getFullYear(), n.getMonth(), n.getDate() - 1, 1) },
  {
    // On a Saturday or Sunday "this weekend" is the one under way; on a weekday it is the coming one, and "last weekend" the one just gone.
    re: /\b(this|last) weekend\b/,
    window: (m, n) => {
      const dow = n.getDay();
      const sinceSat = dow === 6 ? 0 : dow === 0 ? 1 : null;
      const sat = sinceSat !== null ? n.getDate() - sinceSat : n.getDate() + (6 - dow);
      return days(n.getFullYear(), n.getMonth(), m[1] === 'last' ? sat - 7 : sat, 2);
    },
  },
  // The Eid and Ramadan dates come from a table made ahead (islamic-dates.ts), widened by a day for moon sighting.
  { re: /\beid ul (fitr|adha)(?:\s+(\d{4}))?\b/, window: (m, n) => eidWindow(m[1] as 'fitr' | 'adha', n, m[2] ? +m[2] : null) },
  // "Eid milad" is a birthday or the Prophet's birthday, neither of the two Eids in the table.
  { re: /\beid(?! ul| milad)(?:\s+(\d{4}))?\b/, window: (m, n) => eidWindow('any', n, m[1] ? +m[1] : null) },
  { re: /\bramadan(?:\s+(\d{4}))?\b/, window: (m, n) => ramadanWindow(n, m[1] ? +m[1] : null) },
  {
    // A weekday alone is the latest one, today included; "last friday" is the one before today.
    re: new RegExp(`\\b(last )?(${WEEKDAYS.join('|')})\\b`),
    window: (m, n) => {
      const back = (n.getDay() - WEEKDAYS.indexOf(m[2]) + 7) % 7 || (m[1] ? 7 : 0);
      return days(n.getFullYear(), n.getMonth(), n.getDate() - back, 1);
    },
  },
  {
    re: /\b(this|last) (week|month|year)\b/,
    window: (m, n) => {
      const back = m[1] === 'last' ? 1 : 0;
      if (m[2] === 'year') return { fromMs: at(n.getFullYear() - back, 0, 1), toMs: at(n.getFullYear() - back + 1, 0, 1) };
      if (m[2] === 'month') return { fromMs: at(n.getFullYear(), n.getMonth() - back, 1), toMs: at(n.getFullYear(), n.getMonth() - back + 1, 1) };
      const monday = n.getDate() - ((n.getDay() + 6) % 7) - 7 * back;
      return days(n.getFullYear(), n.getMonth(), monday, 7);
    },
  },
  {
    re: /\b(?:last|past) (\d{1,3}) days\b/,
    window: (m, n) => {
      const count = +m[1];
      if (count < 1 || count > 366) return null;
      return { fromMs: at(n.getFullYear(), n.getMonth(), n.getDate() - (count - 1)), toMs: at(n.getFullYear(), n.getMonth(), n.getDate() + 1) };
    },
  },
  {
    // A month without a year is the latest one that has begun: in November, "march" is this March and "december" last December.
    re: new RegExp(`\\b(${MONTH_WORD})(?:\\s+(\\d{4}))?\\b`),
    window: (m, n) => {
      // "ami jan", "dada jan": a bare "jan" with no year right after a word that is not a filler is the Urdu honorific.
      const before = m.input.slice(0, m.index).trim().split(' ').pop();
      if (m[1] === 'jan' && !m[2] && before && !FILLER.has(before)) return null;
      const month = MONTHS.indexOf(m[1].slice(0, 3));
      const year = m[2] ? +m[2] : month > n.getMonth() ? n.getFullYear() - 1 : n.getFullYear();
      return { fromMs: at(year, month, 1), toMs: at(year, month + 1, 1) };
    },
  },
];

function trimFiller(text: string): string {
  const words = text.split(' ').filter(Boolean);
  while (words.length && FILLER.has(words[0])) words.shift();
  while (words.length && FILLER.has(words[words.length - 1])) words.pop();
  return words.join(' ');
}

// The rest of the query, worded in English for the photo model (see query-words.ts).
function searchWords(rest: string, hasWindow: boolean): { words: string; hint?: string } {
  const mapped = englishQuery(rest);
  const words = trimFiller(mapped.text);
  return !words && !hasWindow && mapped.hint ? { words, hint: mapped.hint } : { words };
}

export function parseReelQuery(text: string, now: Date): ReelQuery {
  const clean = englishDateWords(text.toLowerCase().replace(/\s+/g, ' ').trim());
  for (const rule of RULES) {
    const m = rule.re.exec(clean);
    const window = m && rule.window(m, now);
    if (!m || !window) continue;
    return { ...searchWords(`${clean.slice(0, m.index)} ${clean.slice(m.index + m[0].length)}`, true), window };
  }
  return { ...searchWords(clean, false), window: null };
}

const dayText = (ms: number) => {
  const d = new Date(ms);
  const month = MONTHS[d.getMonth()];
  return `${d.getDate()} ${month[0].toUpperCase()}${month.slice(1)} ${d.getFullYear()}`;
};

export function windowText(w: DateWindow): string {
  const first = dayText(w.fromMs);
  const last = dayText(w.toMs - 1);
  return first === last ? first : `${first} to ${last}`;
}

// What Clean up knows about one photo (apps/design-editor-mobile core/ReelQuality.kt, from photo-index.bin and the
// Clean up thresholds): blurry or dark or blown out, and the copy or look-alike group it is in (best: the one Clean up keeps).
export interface ReelQuality { uri: string; blurry: boolean; dark: boolean; group: string | null; best: boolean }
// A reel with fewer photos than this is not worth making, so the filter backs off when it would leave fewer.
export const MIN_REEL_PHOTOS = 8;

/**
 * Drops blurry and dark photos and keeps one photo from each group of copies or look-alikes. Photos Clean up has
 * not scored stay. When fewer than MIN_REEL_PHOTOS (or fewer than all, if there are fewer) would be left, nothing is dropped.
 * `order` is the order that decides which of a group is kept when its best one is not among the candidates.
 */
export function dropWeakShots(photos: TakenPhoto[], quality: ReelQuality[] | null, order: TakenPhoto[] = photos): TakenPhoto[] {
  if (!quality?.length) return photos;
  const by = new Map(quality.map(q => [q.uri, q]));
  const sharp = new Set(photos.filter(p => { const q = by.get(p.uri); return !q || !(q.blurry || q.dark); }).map(p => p.uri));
  const keeper = new Map<string, string>();
  for (const p of order) {
    const q = by.get(p.uri);
    if (!q?.group || !sharp.has(p.uri)) continue;
    const held = keeper.get(q.group);
    if (held === undefined || (q.best && !by.get(held)?.best)) keeper.set(q.group, p.uri);
  }
  const kept = photos.filter(p => {
    const q = by.get(p.uri);
    return sharp.has(p.uri) && (!q?.group || keeper.get(q.group) === p.uri);
  });
  return kept.length >= Math.min(photos.length, MIN_REEL_PHOTOS) ? kept : photos;
}

export function pickReelPhotos(found: TakenPhoto[], ranked: string[] | null, quality: ReelQuality[] | null = null): { photos: TakenPhoto[]; more: number; skipped: number } {
  const seen = new Set<string>();
  const unique = found.filter(p => !seen.has(p.uri) && !!seen.add(p.uri));
  const byTime = (a: TakenPhoto, b: TakenPhoto) => a.takenAt - b.takenAt;
  const place = ranked ? new Map(ranked.map((u, i) => [u, i])) : null;
  const inOrder = place
    ? unique.filter(p => place.has(p.uri)).sort((a, b) => place.get(a.uri)! - place.get(b.uri)!)
    : [...unique].sort(byTime);
  const pool = dropWeakShots(inOrder, quality);
  const kept = place || pool.length <= MAX_REEL_PHOTOS ? pool.slice(0, MAX_REEL_PHOTOS)
    : Array.from({ length: MAX_REEL_PHOTOS }, (_, i) => pool[Math.floor((i * pool.length) / MAX_REEL_PHOTOS)]);
  const skipped = inOrder.length - pool.length;
  return { photos: [...kept].sort(byTime), more: unique.length - skipped - kept.length, skipped };
}

export function stillSource(uri: string, name: string, secondsEach: number): Source {
  return { uri, name, durationS: secondsEach, width: REEL_WIDTH, height: REEL_HEIGHT, fps: 30, hasAudio: false, still: true };
}

export function reelProject(uris: string[], secondsEach: number, name: string, song?: AudioSource): Project {
  const photos = uris.reduce((p, uri, i) => addClip(p, stillSource(uri, `Photo ${i + 1}`, secondsEach), `p${i}`), emptyProject(name));
  return song ? addMusic(photos, song, 'song', 0) : photos;
}
