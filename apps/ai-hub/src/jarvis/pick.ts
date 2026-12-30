// What Jarvis asks the AI and how it reads the answer. The AI only picks one tool from a fixed list and says which words mean a time.
// It gets the owner's sentence and today's date, never anything found on the phone; every time and title is checked here.

import { CATEGORIES, type Direction } from './inflow.ts';
import { nextDays, thisMonth, type MoneyAsk, type Period } from './private.ts';
import { dayStart } from './say.ts';

export const ADD_TODO = 'com.haroon.inflow.action.ADD_TODO';
export const PROPOSE_TASK = 'com.haroon.deputy.action.PROPOSE_TASK';
export const ASK_NEXUS = 'com.haroon.pdfeditor.action.ASK_NEXUS';
export const HANDOFFS = [ADD_TODO, PROPOSE_TASK, ASK_NEXUS] as const;
export type HandOff = (typeof HANDOFFS)[number];

/** What Deputy takes as a task (PROPOSE_TASK) and Nexus as a question (ASK_NEXUS); a longer sentence is refused before it is sent anywhere. */
export const MAX_SENTENCE = 300;
const MAX_TITLE = 200;
const MAX_DAYS = 731;
const MAX_SPAN = 366;
const MINUTE = 60_000;

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const two = (n: number) => String(n).padStart(2, '0');
const text = (description: string, values?: string[]) => ({ type: 'string', description, ...(values ? { enum: values } : null) });

const tool = (name: string, description: string, properties: Record<string, unknown>, required: string[] = []) => ({ name, description, parameters: { type: 'object', properties, required } });

const PERIOD = {
  from_date: text('First day, YYYY-MM-DD. Give both dates, or leave out both if no time is named'),
  to_date: text('Last day, YYYY-MM-DD. For a single day, the same date again. For "since", today'),
};

export const TOOLS = [
  tool('phone_now', 'A question about this phone itself: its next alarm, battery, free storage, or the time and date.', { about: text('What was asked', ['alarm', 'battery', 'storage', 'time', 'all']) }, ['about']),
  tool(
    'money_total',
    'How much money went out (spent, paid, sent) or came in, in total or in one category. Not for one person or shop, and not for one single payment.',
    {
      direction: text('out for spent, paid or sent; in for received or earned', ['out', 'in']),
      category: text('The category that is exactly what was asked; all when nothing narrower is named: sent, spent, paid or received alone is all; not_in_list only when what was named is narrower than every category', ['all', ...CATEGORIES.out, ...CATEGORIES.in, 'not_in_list']),
      ...PERIOD,
    },
    ['direction', 'category'],
  ),
  tool('coming_up', "What is due or planned: the owner's bills, meetings and to-dos.", PERIOD),
  tool('broker_account', "How the owner's own stocks, shares or broker account stand: what they are worth, profit or loss, or the cash there. Not for buying or selling, and not for one company's price.", {}),
  tool(
    'add_todo',
    'The owner wants to be reminded of something, or to note something they have to do.',
    {
      title: text("What to do, short, in the owner's own words and language, without the time"),
      when_words: text('The exact words of the sentence that say when. Leave out if it names no time'),
      date: text('The day those words mean, as YYYY-MM-DD'),
      time: text('The time of day those words mean, 24 hours, as HH:MM. Leave out if only a day is named'),
      in_minutes: { type: 'integer', description: 'Only for a span from now, such as "in two hours": the minutes. Then leave out date and time' },
    },
    ['title'],
  ),
  tool('ask_nexus', "A question about the owner's own notes, documents, scans, recordings or CV: what one of them says, or which one says it.", {}),
  tool('ask_deputy', 'The owner wants something done in an app: send or write a message, call, open, play, order, book, search, set an alarm or a timer, change a setting, add a calendar event.', {}),
  tool(
    'something_else',
    'Anything the other tools do not cover, every other question included.',
    { app: text('inflow for one payment, one person or shop, their messages or health; none for anything else', ['inflow', 'none']) },
    ['app'],
  ),
];

const SYSTEM =
  'Someone says one sentence to their phone. Call exactly one tool for it. The sentence can be English, Urdu, Roman Urdu or Arabic. ' +
  'Only call two tools when it clearly asks for two separate things. Never answer in text.';

export function requestJson(sentence: string, now: number): string {
  const d = new Date(now);
  const today = `${DAYS[d.getDay()]} ${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
  return JSON.stringify({
    apiVersion: 3,
    requestId: `jarvis-${now.toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
    job: 'chat',
    priority: 'foreground',
    // Groq alone, with no hand-over: Google may use what a free Gemini key sends. The native side refuses anything else.
    service: 'groq',
    toolChoice: 'required',
    reasoningEffort: 'low',
    maxTokens: 1024,
    messages: [
      { role: 'system', content: `${SYSTEM} Today is ${today}.` },
      { role: 'user', content: sentence },
    ],
    tools: TOOLS,
  });
}

export type Pick =
  | { tool: 'phone_now'; about: string }
  | { tool: 'money_total'; ask: MoneyAsk }
  | { tool: 'coming_up'; ask: Period }
  | { tool: 'broker_account' }
  | { tool: 'add_todo'; title: string; dueAt: number | null }
  | { tool: 'ask_nexus' }
  | { tool: 'ask_deputy' }
  | { tool: 'something_else'; app: 'inflow' | null }
  | { tool: 'unclear'; why: string };

const NOT_UNDERSTOOD: Pick = { tool: 'unclear', why: "Jarvis couldn't work out what you meant. Try other words." };
const ONE_THING: Pick = { tool: 'unclear', why: 'Jarvis does one thing at a time. Say them one by one.' };
const WHICH_TIME: Pick = { tool: 'unclear', why: "Jarvis wasn't sure when. Say it again with a day and a time that is still to come." };

const WHICH_DAYS: Pick = { tool: 'unclear', why: "Jarvis wasn't sure which days you mean. Say it again with a day, a week or a month." };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export function pickFrom(replyJson: string, sentence: string, now: number): Pick {
  let calls: unknown;
  try {
    calls = (JSON.parse(replyJson) as { toolCalls?: unknown } | null)?.toolCalls;
  } catch {
    return NOT_UNDERSTOOD;
  }
  if (!Array.isArray(calls) || calls.length === 0) return NOT_UNDERSTOOD;
  if (calls.length > 1) return ONE_THING;
  const call: unknown = calls[0];
  if (!isObject(call)) return NOT_UNDERSTOOD;
  const args = isObject(call.args) ? call.args : {};
  switch (call.name) {
    case 'phone_now':
      return { tool: 'phone_now', about: String(args.about) };
    case 'money_total': {
      if (someoneElse(sentence)) return { tool: 'something_else', app: 'inflow' };
      // A category belongs to one direction, whatever the AI said about it.
      const side = (['out', 'in'] as const).find((d) => CATEGORIES[d].includes(args.category as string)) ?? (args.category === 'all' ? (args.direction as Direction) : null);
      if (side !== 'out' && side !== 'in') return allMoney(args, sentence, now) ?? { tool: 'something_else', app: 'inflow' };
      const period = periodFrom(args, thisMonth(now));
      return period ? { tool: 'money_total', ask: { direction: side, category: args.category === 'all' ? null : (args.category as string), ...period } } : WHICH_DAYS;
    }
    case 'coming_up': {
      const period = periodFrom(args, nextDays(now));
      return period ? { tool: 'coming_up', ask: period } : WHICH_DAYS;
    }
    case 'add_todo': {
      const dueAt = dueFrom(args, sentence, now);
      return dueAt === undefined ? WHICH_TIME : { tool: 'add_todo', title: titleFrom(sentence, args.title), dueAt };
    }
    case 'broker_account':
    case 'ask_nexus':
    case 'ask_deputy':
      return { tool: call.name };
    case 'something_else':
      return args.app === 'inflow' ? (allMoney(args, sentence, now) ?? { tool: 'something_else', app: args.app }) : { tool: 'something_else', app: null };
    default:
      return NOT_UNDERSTOOD;
  }
}

const words = (s: string): string[] => s.normalize('NFKC').toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);

const set = (s: string) => new Set(s.split(' '));
const MOVED = {
  out: set('send sent spend spent pay paid bheje bheja bheji kharch kharcha بھیجے بھیجا بھیجی خرچ'),
  in: set('receive received earn earned get got mile mila mili ملے ملا ملی'),
};
const HOW_MUCH = set('much total kitne kitna kitni کتنے کتنا کتنی');
const FILLER = set('how money amount in all did do have has i my me the is it this month so far mahine mahina maine mein ne paise paisa rupay rupees hain hai kiye kiya اس مہینے مہینہ میں نے پیسے پیسہ روپے ہیں ہے کیے کیا');
const MYSELF = set('mein me main mai hum ham میں ہم');
const NE = set('ne nay ney نے');
/** "usne", "unhone", "kisne", "اسنے", "انھوںنے" in one word. "maine" and "humne" are the owner. */
const NE_JOINED = /^(?:(?:[ui]|[jk]i)s|[ui]n(?:h?on?)?)n(?:e|ay|ey)$|^(?:[اجک]س|ان(?:[ہھ]وں?)?)نے$/;
const ENGLISH = set('how much what');
const ASKS = set('did does has have had do');
/** What may follow one of ASKS when nobody else is meant: "did I", "has been spent", "have to pay". */
const NOBODY_ELSE = set('i we been to already');

/** Someone else sent or got it: "is ne", "Ahmed ne", "usne", "how much did he send", "how much did Ahmed send". "is" and "اس" alone also start "this month". */
function someoneElse(sentence: string): boolean {
  const said = words(sentence).map((w) => w.replace(/\p{M}/gu, '')); // "اُس" is "اس"
  // In Roman Urdu "he" and "they" are also "is" and "were", and "do" is "two" or "give".
  const english = said.some((w) => ENGLISH.has(w));
  return said.some(
    (w, i) =>
      NE_JOINED.test(w) ||
      (NE.has(w) && !MYSELF.has(said[i - 1] ?? '')) ||
      (english && /^(?:he|she|they)$/.test(w)) ||
      (english && ASKS.has(w) && !NOBODY_ELSE.has(said[i + 1] ?? 'i') && said.slice(i + 2).some((v) => MOVED.out.has(v) || MOVED.in.has(v))),
  );
}
const OTHER_TIMES = set('today yesterday last week year past days aaj kal pichle hafte saal din آج کل پچھلے ہفتے سال دن');

/**
 * "How much did I send this month?" names no person, shop or category, yet the AI sometimes places it past the totals. Only when every word is one of these,
 * so that a name can't be lost. Another time than this month needs the days the AI read in it. Null: leave the AI's pick.
 */
function allMoney(args: Record<string, unknown>, sentence: string, now: number): Pick | null {
  const said = words(sentence);
  const sides = (['out', 'in'] as const).filter((d) => said.some((w) => MOVED[d].has(w)));
  const dated = given(args.from_date) || given(args.to_date);
  const known = (w: string) => MOVED.out.has(w) || MOVED.in.has(w) || HOW_MUCH.has(w) || FILLER.has(w) || (dated && OTHER_TIMES.has(w));
  if (sides.length !== 1 || someoneElse(sentence) || !said.some((w) => HOW_MUCH.has(w)) || !said.every(known)) return null;
  const period = periodFrom(args, thisMonth(now));
  return period ? { tool: 'money_total', ask: { direction: sides[0], category: null, ...period } } : WHICH_DAYS;
}

/** The AI's title when every word of it was said, else the owner's whole sentence: a to-do never holds something they didn't say. */
export function titleFrom(sentence: string, proposed: unknown): string {
  const said = new Set(words(sentence));
  const own = typeof proposed === 'string' ? words(proposed) : [];
  const title = (own.length > 0 && own.every((w) => said.has(w)) ? (proposed as string) : sentence).trim();
  if (title.length <= MAX_TITLE) return title;
  const last = title.charCodeAt(MAX_TITLE - 1);
  return title.slice(0, last >= 0xd800 && last <= 0xdbff ? MAX_TITLE - 1 : MAX_TITLE).trim();
}

const given = (v: unknown) => v !== undefined && v !== null && v !== '';

/** Local midnight of a real day written as YYYY-MM-DD, else null. */
function dayFrom(v: unknown): number | null {
  const m = typeof v === 'string' ? /^(\d{4})-(\d\d)-(\d\d)$/.exec(v) : null;
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.getMonth() === Number(m[2]) - 1 && d.getDate() === Number(m[3]) ? d.getTime() : null;
}

/** The days a question is about. They are shown with the answer, so the owner sees a wrong pick; days that aren't real are asked about again. */
function periodFrom(args: Record<string, unknown>, usual: Period): Period | null {
  if (!given(args.from_date) && !given(args.to_date)) return usual;
  const from = given(args.from_date) ? dayFrom(args.from_date) : usual.from;
  // A first day alone may mean that day or everything since, so it is asked about.
  const last = dayFrom(args.to_date);
  if (from === null || last === null || last < from || dayStart(last, -MAX_SPAN) > from) return null;
  return { from, to: dayStart(last, 1) };
}

/** Null when no time was named; undefined when one was but it can't be trusted: not in the owner's words, not a real date, or past. */
function dueFrom(args: Record<string, unknown>, sentence: string, now: number): number | null | undefined {
  const { date, time, in_minutes: minutes, when_words: when } = args;
  const said = typeof when === 'string' ? words(when) : [];
  const inSentence = said.length > 0 && ` ${words(sentence).join(' ')} `.includes(` ${said.join(' ')} `);
  // "On the first" with no date back: a time was named, so it must not vanish.
  if (!given(date) && !given(time) && !given(minutes)) return inSentence ? undefined : null;
  if (!inSentence) return undefined;

  if (given(minutes)) {
    if (given(date) || given(time) || !Number.isInteger(minutes) || (minutes as number) < 1 || (minutes as number) > MAX_DAYS * 1440) return undefined;
    return (Math.floor(now / MINUTE) + (minutes as number)) * MINUTE;
  }
  const clock = given(time) ? /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(time)) : null;
  if (given(time) && !clock) return undefined;
  const today = new Date(now);
  const on = (y: number, m: number, d: number) => (clock ? new Date(y, m, d, Number(clock[1]), Number(clock[2])).getTime() : new Date(y, m, d + 1).getTime() - 1);

  if (!given(date)) {
    const at = on(today.getFullYear(), today.getMonth(), today.getDate());
    return at > now ? at : on(today.getFullYear(), today.getMonth(), today.getDate() + 1);
  }
  const day = dayFrom(date);
  if (day === null) return undefined;
  const d = new Date(day);
  const at = on(d.getFullYear(), d.getMonth(), d.getDate());
  return at > now && at < new Date(today.getFullYear(), today.getMonth(), today.getDate() + MAX_DAYS).getTime() ? at : undefined;
}
