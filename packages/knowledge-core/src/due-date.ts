/**
 * Dates people say or write ("Friday at 11", "the ninth of January at three in the afternoon"), read by plain rules on the
 * phone, never by the AI. Local time zone. English only: other languages give nothing, and the app asks.
 * shortcut: the phone's time zone now stands for the one a recording was made in; keep the zone with the item if the owner travels.
 */

export interface DueReading {
  /** One date and no doubt about it. Otherwise the app asks, with `choices` as its suggestions. */
  sure: boolean;
  /** Times in ms, soonest first; a day without a time is its last moment (see isAllDay). */
  choices: number[];
}

export interface DueOptions {
  /** False when the day the words were said or written is not known (shared, imported): "tomorrow" and a date without a year are then only suggestions. */
  dayKnown?: boolean;
}

const NEAR = 60; // characters before a date in which its time or its "by" can stand
const dayStart = (ms: number, plus = 0) => {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + plus).getTime();
};
const allDay = (start: number) => dayStart(start, 1) - 1;
export const isAllDay = (ms: number): boolean => dayStart(ms, 1) - 1 === ms;

const ONES = 'one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const ONES_TH = 'first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth thirteenth fourteenth fifteenth sixteenth seventeenth eighteenth nineteenth'.split(' ');
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, twentieth: 20, thirtieth: 30 };
const ANY_ONE = [...ONES_TH, ...ONES].join('|');
const NUMBER_WORD = new RegExp(`\\b(?:(twenty|thirty|forty|fifty)(?:[\\s-]+(${[...ONES_TH.slice(0, 9), ...ONES.slice(0, 9)].join('|')})\\b)?|(twentieth|thirtieth)|(${ANY_ONE}))\\b`, 'g');

/** Number words as digits, marked as words: "thirtieth" is 30xth and "three" is 3w, so that "no one may enter" is not the 1st of May. */
function digits(text: string): string {
  const one = (w: string) => (ONES.includes(w) ? { n: ONES.indexOf(w) + 1, end: 'w' } : { n: ONES_TH.indexOf(w) + 1, end: 'xth' });
  return text
    .replace(/[٠-٩۰-۹]/g, (d) => String((d.charCodeAt(0) & 0xf) % 10))
    // The capital is lost below, and it tells the month from the verb: "20 May in Lahore", "5 may fail".
    .replace(/\bMay\b/g, 'mai')
    .replace(/\bMarch\b/g, 'marz')
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(NUMBER_WORD, (_, tens?: string, unit?: string, tenth?: string, single?: string) => {
      if (tenth) return `${TENS[tenth]}xth`;
      if (tens && !unit) return `${TENS[tens]}w`;
      const { n, end } = one((unit ?? single) as string);
      return `${(tens ? TENS[tens] : 0) + n}${end}`;
    });
}

const WEEKDAY = 'mon(?:day)?|tue(?:s|sday)?|wed(?:nesday)?|thu(?:r|rs|rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?';
const MONTH = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch|z)?|apr(?:il)?|ma[iy]|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';
const weekdayOf = (w: string) => ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].indexOf(w.slice(0, 3));
const monthOf = (w: string) => ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(w === 'mai' ? 'may' : w.slice(0, 3));

const FREE = '(?<![\\d/:.-])';
const END = 'st|nd|rd|xth|th|w';
const YEAR = '(?:,?\\s+(?<y>(?:19|20)\\d{2})(?!\\d))?';
const JOIN = '\\s*(?:\\bor\\b|\\bto\\b|\\band\\b|&|-|\u2013)\\s*(?:the\\s+)?';
const NO_CLOCK = '(?![\\d:/.]\\d|\\d|\\s*[ap]\\.?m\\b)';
// "5 or 6 January" and "January 5 to 9" are two days, so they come before the plain forms.
const DAYS_MONTH = new RegExp(`${FREE}(?<d>\\d{1,2})(?:${END})?${JOIN}(?<d2>\\d{1,2})(?<end>${END})?\\s+(?<of>of\\s+)?(?<mon>${MONTH})\\b\\.?${YEAR}`, 'g');
const MONTH_DAYS = new RegExp(`\\b(?<mon>${MONTH})\\.?\\s+(?:the\\s+)?(?<d>\\d{1,2})(?<end>${END})?${JOIN}(?<d2>\\d{1,2})(?:${END})?${NO_CLOCK}${YEAR}`, 'g');
const DAY_MONTH = new RegExp(`(?:\\b(?<wd>${WEEKDAY}),?\\s+(?:the\\s+)?)?${FREE}(?<d>\\d{1,2})(?<end>${END})?[\\s-]+(?<of>of\\s+)?(?<mon>${MONTH})\\b\\.?${YEAR}`, 'g');
const MONTH_DAY = new RegExp(`(?:\\b(?<wd>${WEEKDAY}),?\\s+)?\\b(?<mon>${MONTH})\\.?\\s+(?:the\\s+)?(?<d>\\d{1,2})(?<end>${END})?${NO_CLOCK}${YEAR}`, 'g');
const NUMERIC = new RegExp(`${FREE}(?:(?<y>\\d{4})-(?<m>\\d{1,2})-(?<d>\\d{1,2})|(?<a>\\d{1,2})(?<sep>[/.-])(?<b>\\d{1,2})\\k<sep>(?<y2>\\d{4}))(?![\\d/-])`, 'g');
// "until Friday" is how long something lasts, not when it is due.
const DEADLINE = '(?:on or before|no later than|not later than|before|by|due(?::|\\s+(?:on|by))?|deadline(?:\\s+is|\\s+on|:)?)';
// "by the 30th" and "Wednesday the 30th", but not "on the 3rd floor".
const DAY_ONLY = new RegExp(`(?:\\b(?<wd>${WEEKDAY}),?\\s+|\\b(?:(?<on>on)|${DEADLINE})\\s+)the\\s+(?<d>\\d{1,2})(?:st|nd|rd|xth|th)(?=\\s*(?:$|[.,;!?)\\n]|(?:at|by)\\b))`, 'g');
const COUNTED = /\b(?:(?<word>(?:the\s+)?day after tomorrow|tomorrow|today|tonight|this (?:morning|afternoon|evening))\b(?!')|(?:in|within)\s+(?:the\s+next\s+)?(?<n>\d{1,2}w?|a)\s+(?<unit>day|week)s?\b)/g;
const ON_WEEKDAY = new RegExp(`\\b(?:(?<which>next|this|coming|last|past|every|each|good|black)\\s+)?(?<wd>${WEEKDAY})\\b(?!')`, 'g');
const AFTER_ON = new RegExp(`\\b(?:on|until|till|after|since|from|${DEADLINE})\\s+$`);
// Words that touch a date and change it: "after Friday", "Friday or so", "moved to Friday". The date is then only a suggestion.
const CHANGED_BEFORE =
  /\b(?:(?:after|since|from|except|or|to|than|past|around|about|between|maybe|instead of|week of|not(?:\s+(?:on|before|by))?)\s+(?:on\s+)?|(?:was|were)\s+due\s+(?:on\s+|by\s+)?)(?:the\s+)?$/;
const CHANGED_AFTER = /^\s*,?\s*(?:or|except|onwards?|every|each)\b/;
// "Monday to Wednesday": between two dates it is a range. Before anything else "to" says what the day is for.
const RANGE = /^\s*,?\s*(?:to|till|until|-|\u2013)\s*(?:the\s+|on\s+)?$/;
const AFTER_NEXT = /^\s+after next\b/;
// "a week from Friday", "two days before 5 January": counted for the suggestion, and still a question.
const SHIFT = /\b(?:(?:(?<n>an?|the|\d{1,2}w?)\s+)?(?<unit>day|week|month|year)s?\s+(?<way>before|after|from)|a week on)\s+(?:the\s+)?$/;
// What makes a date the name of something else: "5 January Street", "January first week", "Sunday Bazaar".
const NAME_AFTER = /^\s+(?:street|st|road|rd|avenue|ave|lane|block|sector|phase|floor|storey|building|tower|plaza|colony|chowk|town|park|school|college|hospital|hall|bazaar|bazar|week|half|quarter)\b/;
const PLAIN_END = /^\s*(?:$|[.;!?)\n]|(?:at|and|or|to)\b)/;

const TIME =
  '(?:(?<noon>noon|midday)|(?<past>half past|quarter past|quarter to)\\s+(?<ph>\\d{1,2})w?|(?<h>\\d{1,2})w?(?:(?<sep>[:.])(?<m>\\d{2})|\\s(?<mw>\\d{2})w)?(?![\\d%]|[:/-]\\d))' +
  "(?:\\s*o'?clock)?(?:\\s*(?<ap>[ap])\\.?m\\b\\.?)?(?:\\s+(?:in the\\s+|at\\s+)?(?<part>morning|afternoon|evening|night|tonight)\\b)?";
const TIME_AFTER = new RegExp(`^\\s*,?\\s*(?:(?<early>morning|afternoon|evening|night)\\b\\s*,?\\s*)?(?:(?<at>at|by)\\s+|@\\s*)?${TIME}`);
const TIME_BEFORE = new RegExp(`(?:\\b(?<at>at|by|before)\\s+)?(?<![\\d:/.-])${TIME}\\s*,?\\s*(?:on\\s+)?(?:the\\s+)?$`);

type Groups = Record<string, string | undefined>;

/** Minutes of the day; two when the words fit the morning and the evening. */
function clockOf(g: Groups, partOfDay?: string): number[] | null {
  if (g.noon) return [12 * 60];
  const part = g.part ?? g.early ?? partOfDay;
  if (!(g.at || g.ap || g.past || part || g.sep === ':')) return null; // "Friday 11 people come"
  let h = Number(g.h ?? g.ph);
  const m = g.past ? { 'half past': 30, 'quarter past': 15, 'quarter to': -15 }[g.past]! : Number(g.m ?? g.mw ?? 0);
  if (h > 23 || m > 59) return null;
  if (g.ap) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (g.ap === 'p' ? 12 : 0);
  } else if (h >= 1 && h <= 12 && !g.h?.startsWith('0')) {
    if (part && part !== 'morning') {
      if (/night/.test(part) && (h === 12 || h < 6)) return null; // "2 at night" belongs to the next day
      if (h < 12) h += 12;
    } else if (!part) {
      if (h >= 7 && h <= 11) return [h * 60 + m, (h + 12) * 60 + m]; // breakfast or dinner: only the person knows
      if (h < 7) h += 12; // "at 3" is the afternoon
    }
  }
  return [h * 60 + m];
}

interface Reading {
  /** Local midnights; more than one when the words fit several days, none when they name a day that is not a due date. */
  days: number[];
  /** Depends on the day it was said: "tomorrow", "Friday", and a day and month without a year. */
  counted: boolean;
  /** Never sure: the words disagree ("Friday 9 January" when the 9th is a Saturday) or leave room ("on the third"). */
  doubt?: boolean;
  part?: string;
}
interface Mention extends Reading {
  start: number;
  end: number;
}

/** Local midnight of a real day, or null for one like 31 February. */
function realDay(y: number, m: number, d: number): number | null {
  const at = new Date(y, m, d);
  return at.getFullYear() === y && at.getMonth() === m && at.getDate() === d ? at.getTime() : null;
}

/** A day and month without a year: the first one that has not passed, so one that has is next year's. */
function comingDay(today: number, m: number, d: number): number | null {
  const y = new Date(today).getFullYear();
  for (let i = 0; i <= 8; i++) {
    const at = realDay(y + i, m, d);
    if (at !== null && at >= today) return at;
  }
  return null;
}

/** "the 30th": this month's or the next one's, on the weekday when one was said. */
function comingDayOfMonth(today: number, d: number, wd?: string): number[] {
  const now = new Date(today);
  for (let i = 0; i < 3; i++) {
    const first = new Date(now.getFullYear(), now.getMonth() + i, 1);
    const at = realDay(first.getFullYear(), first.getMonth(), d);
    if (at !== null && at >= today && (!wd || new Date(at).getDay() === weekdayOf(wd))) return [at];
  }
  return [];
}

const weekdayFrom = (day: number, wd: number) => dayStart(day, (wd - new Date(day).getDay() + 7) % 7);

function mentionsIn(t: string, said: number): Mention[] {
  const today = dayStart(said);
  const out: Mention[] = [];
  const each = (re: RegExp, read: (g: Groups, before: string, after: string) => Reading | null) => {
    // exec, not matchAll: on the phone (Hermes) a matchAll match has no named groups. No pattern here can match nothing.
    re.lastIndex = 0;
    for (let m = re.exec(t); m; m = re.exec(t)) {
      const start = m.index;
      const end = start + m[0].length;
      if (out.some((o) => start < o.end && o.start < end)) continue;
      const found = read(m.groups as Groups, t.slice(0, start), t.slice(end));
      if (found) out.push({ start, end, ...found });
    }
  };
  const dated = (g: Groups, at: number | null, counted: boolean): Reading => {
    if (at === null) return { days: [], counted };
    const doubt = g.wd !== undefined && new Date(at).getDay() !== weekdayOf(g.wd);
    return { days: doubt ? [at, weekdayFrom(today, weekdayOf(g.wd!))] : [at], counted, doubt };
  };
  const dayOf = (g: Groups, d: string) => (g.y ? realDay(Number(g.y), monthOf(g.mon!), Number(d)) : comingDay(today, monthOf(g.mon!), Number(d)));
  const named = (g: Groups) => dated(g, dayOf(g, g.d!), !g.y);
  const either = (g: Groups): Reading => ({ days: [dayOf(g, g.d!), dayOf(g, g.d2!)].filter((d) => d !== null), counted: !g.y, doubt: true });
  // "may" is a verb, "march" in front of a number too, and a number in words is often no day: "the second may be cheaper",
  // "they march 3 miles", "the two March meetings". With a capital they are months, but for a sentence that starts with them.
  const noDay = (g: Groups, before: string, after: string, monthFirst = false) => {
    const starts = /(?:^|[.!?\n])\s*$/.test(before);
    const verb = g.mon === 'may' || (monthFirst && (g.mon === 'march' || (starts && /^ma(?:i|rz)$/.test(g.mon!))));
    if (g.y || g.of || g.wd || AFTER_ON.test(before) || !(verb || g.end === 'w' || g.end === 'xth')) return false;
    return !PLAIN_END.test(verb ? after : after.replace(/^\s*,/, '.'));
  };

  each(NUMERIC, (g) => {
    if (g.y) return dated(g, realDay(Number(g.y), Number(g.m) - 1, Number(g.d)), false);
    const [a, b, y] = [Number(g.a), Number(g.b), Number(g.y2)];
    // Day first, as Pakistan writes it; only when the second number can't be a month is it read month first.
    return dated(g, b > 12 && a <= 12 ? realDay(y, a - 1, b) : realDay(y, b - 1, a), false);
  });
  each(DAYS_MONTH, (g, before, after) => (noDay(g, before, after) ? null : either(g)));
  each(MONTH_DAYS, (g, before, after) => (noDay(g, before, after, true) ? null : either(g)));
  each(DAY_MONTH, (g, before, after) => (noDay(g, before, after) ? null : named(g)));
  each(MONTH_DAY, (g, before, after) => (noDay(g, before, after, true) ? null : named(g)));
  each(DAY_ONLY, (g) => ({ days: comingDayOfMonth(today, Number(g.d), g.wd), counted: true, doubt: g.on !== undefined }));
  each(COUNTED, (g) => {
    if (g.unit) return { days: [dayStart(today, (g.n === 'a' ? 1 : parseInt(g.n!, 10)) * (g.unit === 'week' ? 7 : 1))], counted: true };
    const word = g.word!;
    const part = word === 'tonight' ? 'night' : word.startsWith('this ') ? word.slice(5) : undefined;
    return { days: [dayStart(today, word.endsWith('after tomorrow') ? 2 : word === 'tomorrow' ? 1 : 0)], counted: true, part };
  });
  each(ON_WEEKDAY, (g, before) => {
    // Kept as a mention without a day, so "last Friday" is not read again as something else.
    if (g.which && !/^(?:next|this|coming)$/.test(g.which)) return { days: [], counted: true };
    if (!g.which && !g.wd!.endsWith('day') && !AFTER_ON.test(before)) return null; // "sat", "sun" and "wed" are words too
    const wd = weekdayOf(g.wd!);
    if (g.which === 'next') {
      // The next one to come, or the one in the week that starts on Monday: a question unless both are the same day.
      const monday = weekdayFrom(dayStart(today, 1), 1);
      return { days: [...new Set([weekdayFrom(dayStart(today, 1), wd), weekdayFrom(monday, wd)])], counted: true };
    }
    const next = weekdayFrom(today, wd);
    return { days: next === today ? [today, dayStart(today, 7)] : [next], counted: true };
  });
  return out.filter((o) => !NAME_AFTER.test(t.slice(o.end))).sort((a, b) => a.start - b.start);
}

interface Found {
  sure: boolean;
  choices: number[];
  deadline: boolean;
}

const MARKER_BEFORE = new RegExp(`\\b(${DEADLINE})\\s*(?:the\\s+)?$`);
const MARKER_INSIDE = new RegExp(`^(${DEADLINE})\\b`);

const UNIT_DAYS: Record<string, number> = { day: 1, week: 7 };

/** Days to move a date by for "a week from", "a week on" or "two days before" in front of it; null for months and years, which are not counted. */
function shiftOf(g: Groups): number | null {
  if (!g.unit) return 7;
  const unit = UNIT_DAYS[g.unit];
  if (!unit) return null;
  return (/^\d/.test(g.n ?? '') ? parseInt(g.n!, 10) : 1) * unit * (g.way === 'before' ? -1 : 1);
}

function read(text: string, said: number, o: DueOptions): Found[] {
  const t = digits(text);
  const today = dayStart(said);
  const found: Found[] = [];
  let from = 0;
  const mentions = mentionsIn(t, said);
  for (const [i, m] of mentions.entries()) {
    const near = t.slice(Math.max(from, m.start - NEAR), m.start);
    const after = TIME_AFTER.exec(t.slice(m.end));
    const late = after && clockOf(after.groups as Groups, m.part);
    const before = late ? null : TIME_BEFORE.exec(near);
    const early = before && clockOf(before.groups as Groups, m.part);
    const clock = late ?? early;
    from = m.end + (late ? after![0].length : 0);
    const lead = early ? near.slice(0, before!.index) : near;
    const prep = early ? before!.groups!.at : undefined;
    const marker = prep === 'by' || prep === 'before' ? prep : (MARKER_BEFORE.exec(lead)?.[1] ?? MARKER_INSIDE.exec(t.slice(m.start, m.end))?.[1]);
    const shift = SHIFT.exec(lead);
    const limit = marker === 'no later than' || marker === 'not later than';
    const afterNext = AFTER_NEXT.test(t.slice(m.end));
    const range = i + 1 < mentions.length && RANGE.test(t.slice(from, mentions[i + 1].start));
    const changed = !!shift || afterNext || range || (!limit && CHANGED_BEFORE.test(lead)) || CHANGED_AFTER.test(t.slice(from)) || (!!early && /\b(?:and|between)\s+$/.test(lead));

    let days = m.days;
    if (afterNext) {
      days = days.map((d) => dayStart(d, 7));
    } else if (shift) {
      const by = shiftOf(shift.groups as Groups);
      days = by === null ? [] : days.map((d) => dayStart(d, by));
    } else if (marker === 'before' && !clock && !changed) {
      days = days.map((d) => dayStart(d, -1)); // "before 5 January" leaves the 4th as the last day; with a time, the time is the limit
    }
    const at = days.flatMap((d) => {
      if (!clock) return [allDay(d)];
      const day = new Date(d);
      return clock.map((minute) => new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, minute).getTime());
    });
    const choices = at.filter((ms) => (clock ? ms > said : ms >= today));
    if (choices.length) {
      const doubt = changed || m.doubt || (clock !== null && clock.length > 1) || (m.counted && o.dayKnown === false);
      found.push({ choices, deadline: marker !== undefined, sure: choices.length === 1 && !doubt });
    }
  }
  return found;
}

const distinct = (found: Found[]) => [...new Set(found.flatMap((f) => f.choices))].sort((a, b) => a - b);

/** The date in a few words ("by Friday"), counted from the moment they were said. No choices: they hold no date that can be read. */
export function readDue(text: string, said: number, o: DueOptions = {}): DueReading {
  const found = read(text, said, o);
  const choices = distinct(found);
  return { sure: choices.length === 1 && found.every((f) => f.sure), choices };
}

/** Everything a text gives as a deadline, sure or not: the same list before and after an edit means the edit left the deadline alone. */
export const deadlinesIn = (text: string, said: number): number[] => distinct(read(text, said, {}).filter((f) => f.deadline));

/** The one date a text gives as a deadline ("by Friday", "before 5 January", "due 9 January"); null when there is none, or more than one. */
export function deadlineIn(text: string, said: number, o: DueOptions = {}): number | null {
  const found = read(text, said, o).filter((f) => f.deadline);
  const choices = distinct(found);
  return choices.length === 1 && found.every((f) => f.sure) ? choices[0] : null;
}
