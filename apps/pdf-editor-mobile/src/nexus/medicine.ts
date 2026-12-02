import type { LinkExtras } from 'nexus-links';

import { clean, cut } from './action-links.ts';

type AddMedicine = LinkExtras['com.haroon.inflow.action.ADD_MEDICINE'];

/**
 * I13: reads a Minutes action item as a medicine instruction, in English or Roman Urdu ("take Panadol 500mg twice a day",
 * "Brufen din mein 2 baar khana ke baad", "Augmentin subah shaam lena hai"). Pure and local: nothing is sent anywhere, and the
 * result only fills Inflow's "Add medicine" screen, where the owner checks it and taps Add. Null when it is not a medicine instruction.
 */
export interface MedicineGuess {
  name: string;
  dose?: string;
  timesPerDay?: number;
  times?: string[];
}

const MAX_NAME = 80;
const MAX_DOSE = 40;
const MAX_NOTE = 200;
const MAX_LABEL = 100;
const MAX_TIMES = 4;

// Words that are never a medicine's name, so "take the car" or "take 2 tablets" names nothing.
const STOP = new Set([
  'the', 'a', 'an', 'your', 'his', 'her', 'their', 'my', 'our', 'this', 'that', 'these', 'those', 'it', 'its', 'them', 'him', 'me', 'us', 'you', 'all', 'any', 'some',
  'care', 'rest', 'note', 'notes', 'time', 'times', 'medicine', 'medicines', 'meds', 'medication', 'tablet', 'tablets', 'tab', 'tabs', 'capsule', 'capsules',
  'cap', 'caps', 'syrup', 'dose', 'doses', 'one', 'two', 'three', 'four', 'half', 'ek', 'do', 'teen', 'char', 'aadhi', 'adhi', 'water', 'food', 'off', 'over',
  'out', 'up', 'down', 'back', 'and', 'or', 'to', 'of', 'for', 'with', 'in', 'on', 'at', 'after', 'before', 'daily', 'twice', 'once', 'thrice', 'every',
  'each', 'per', 'day', 'days', 'din', 'subah', 'shaam', 'sham', 'raat', 'dopahar', 'roz', 'rozana', 'har', 'baar', 'bar', 'dafa', 'goli', 'golian', 'goliyan',
  'dawai', 'dawa', 'khana', 'khani', 'lena', 'leni', 'lein', 'len', 'khayen', 'khaein', 'khaen', 'doctor', 'dr', 'mg', 'ml', 'mcg', 'iu', 'morning', 'evening',
  'night', 'afternoon', 'noon', 'bed', 'bedtime', 'ko', 'ke', 'ki', 'ka', 'mein', 'se', 'hai', 'hain', 'aur', 'phir', 'please', 'also', 'more', 'less', 'note',
  'start', 'stop', 'continue', 'take', 'use', 'give', 'new', 'same', 'other', 'another', 'next', 'last', 'first', 'test', 'tests', 'report', 'reports', 'appointment',
  'follow', 'visit', 'check', 'blood', 'sugar', 'pressure', 'bp', 'xray', 'scan', 'nexus', 'inflow',
]);

const NAME = String.raw`([A-Za-z][A-Za-z0-9-]{2,}(?:\s+[A-Z0-9][A-Za-z0-9-]*)?)`;
const UNIT = String.raw`(?:mg|mcg|g|ml|iu)`;
const COUNT_UNIT = String.raw`(?:tablets?|tabs?|capsules?|caps?|goli|golian|goliyan|spoons?|teaspoons?|tsp|chamach|drops?|puffs?|sachets?)`;
const COUNT_WORD = String.raw`(?:\d+(?:\.\d+)?|one|two|three|half|ek|do|teen|aadhi|adhi)`;

const STRENGTH = new RegExp(String.raw`\b\d+(?:\.\d+)?\s*${UNIT}\b`, 'i');
const COUNT_DOSE = new RegExp(String.raw`\b${COUNT_WORD}\s+${COUNT_UNIT}\b`, 'i');
const PREFIXED = new RegExp(String.raw`\b(?:tab|tablet|cap|capsule|syrup|syp|inj|injection|drops|cream|ointment|gel|inhaler)\.?\s+${NAME}`, 'i');
const VERB = new RegExp(String.raw`\b(?:take|takes|taking|start|started|starting|continue|use|give|prescribed|prescribe)\s+(?:${COUNT_WORD}\s+${COUNT_UNIT}\s+(?:of\s+)?)?${NAME}`, 'i');
const BEFORE_STRENGTH = new RegExp(String.raw`\b([A-Za-z][A-Za-z0-9-]{2,})\s+\d+(?:\.\d+)?\s*${UNIT}\b`, 'i');
const URDU_VERB = /\b(?:khayen|khaein|khaen|khayein|khani|khana|kha\s+lein|lein|lena|leni|len|piyen|peeni|peena|lagayen|lagana|dalen|dalni)\b/i;
const CAPITALISED = /\b[A-Z][A-Za-z0-9-]{2,}\b/g;
// "Take Ali to school", "take the kids home": a person or a thing, not a medicine.
const NOT_MEDICINE_AFTER = /^\s*(?:to|home|out|along|with\s+(?:you|him|her|them))\b/i;

const COUNTS: [number, RegExp][] = [
  [4, /\b(?:(?:four|4)\s*times\s+(?:a|per|in\s+a)\s+day|(?:four|4)\s*times\s+daily|(?:char|chaar|4)\s*(?:baar|bar|dafa|martaba)|every\s+6\s*(?:hours|hrs)|6\s*hourly|qid|qds)\b/i],
  [3, /\b(?:(?:three|3)\s*times\s+(?:a|per|in\s+a)\s+day|(?:three|3)\s*times\s+daily|thrice\s+(?:a\s+day|daily)|(?:teen|3)\s*(?:baar|bar|dafa|martaba)|every\s+8\s*(?:hours|hrs)|8\s*hourly|tds|tid)\b/i],
  [2, /\b(?:(?:two|2)\s*times\s+(?:a|per|in\s+a)\s+day|(?:two|2)\s*times\s+daily|twice\s+(?:a\s+day|daily)|(?:do|2)\s*(?:baar|bar|dafa|martaba)|every\s+12\s*(?:hours|hrs)|12\s*hourly|bd|bid|b\.d\.)(?![A-Za-z0-9])/i],
  [1, /\b(?:once\s+(?:a\s+day|daily)|(?:one|1)\s*time\s+(?:a|per)\s+day|(?:ek|1)\s*(?:baar|bar|dafa|martaba)|once|daily|every\s+day|har\s+roz|rozana|roz|od)\b/i],
];

// Parts of the day, in Inflow's usual times (AddMedicine.usualTimes uses 09:00 and 21:00 for twice a day).
const PARTS: [string, RegExp][] = [
  ['09:00', /\b(?:subah|morning|nashte\s+(?:se\s+pehle|ke\s+baad)|breakfast)\b/i],
  ['14:00', /\b(?:dopahar|afternoon|noon|lunch)\b/i],
  ['20:00', /\b(?:shaam|sham|evening)\b/i],
  ['21:00', /\b(?:raat|night|bedtime|before\s+bed|sone\s+se\s+pehle|hs)\b/i],
];

const CLOCK = /\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/gi;

const pad = (n: number) => String(n).padStart(2, '0');

function clockTimes(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(CLOCK)) {
    const h = Number(m[1]);
    const min = m[2] === undefined ? 0 : Number(m[2]);
    if (h < 1 || h > 12 || min > 59) continue;
    const h24 = (h % 12) + (m[3].toLowerCase() === 'pm' ? 12 : 0);
    out.push(`${pad(h24)}:${pad(min)}`);
  }
  return out;
}

function usable(name: string | undefined): string | null {
  if (!name) return null;
  const words = name.trim().split(/\s+/);
  if (STOP.has(words[0].toLowerCase())) return null;
  // A second word stays only when it is written like part of a name ("Vitamin D3", "Augmentin Duo"), never a strength or a plain word.
  const kept = words.length > 1 && /^[A-Z][A-Za-z0-9-]*$/.test(words[1]) && !STOP.has(words[1].toLowerCase()) ? words.slice(0, 2) : [words[0]];
  return cut(kept.join(' '), MAX_NAME);
}

function nameOf(text: string): string | null {
  const prefixed = usable(PREFIXED.exec(text)?.[1]);
  if (prefixed) return prefixed;
  const verb = VERB.exec(text);
  if (verb) {
    const name = usable(verb[1]);
    const rest = text.slice(verb.index + verb[0].length - verb[1].length + (name?.length ?? 0));
    if (name && !NOT_MEDICINE_AFTER.test(rest)) return name;
  }
  const before = usable(BEFORE_STRENGTH.exec(text)?.[1]);
  if (before) return before;
  if (URDU_VERB.test(text)) {
    for (const m of text.matchAll(CAPITALISED)) {
      const name = usable(m[0]);
      if (name) return name;
    }
  }
  return null;
}

export function parseMedicine(raw: string): MedicineGuess | null {
  const text = clean(raw);
  if (!text) return null;
  const name = nameOf(text);
  if (!name) return null;
  const count = COUNTS.find(([, re]) => re.test(text))?.[0];
  const clock = clockTimes(text);
  const parts = PARTS.filter(([, re]) => re.test(text)).map(([t]) => t);
  const found = [...new Set(clock.length ? clock : parts)].sort().slice(0, MAX_TIMES);
  const dose = COUNT_DOSE.exec(text)?.[0] ?? STRENGTH.exec(text)?.[0];
  if (count === undefined && found.length === 0 && dose === undefined) return null;
  const guess: MedicineGuess = { name };
  if (dose) guess.dose = cut(dose.replace(/\s+/g, ' '), MAX_DOSE);
  // Times the item names win, unless a count says otherwise ("3 baar, last one raat ko"): then the count fills in Inflow's usual times.
  if (found.length > 0 && (count === undefined || count === found.length)) guess.times = found;
  else if (count !== undefined) guess.timesPerDay = count;
  return guess;
}

/** The ADD_MEDICINE extras for one Minutes action item, or null when the item is not a medicine instruction (the button is then hidden). */
export function addMedicineExtras({ text, minutesLabel }: { text: string; minutesLabel?: string }): AddMedicine | null {
  const guess = parseMedicine(text);
  if (!guess) return null;
  const label = cut(clean(minutesLabel ?? ''), MAX_LABEL);
  const said = clean(text);
  const note = cut([label, said].filter(Boolean).join('\n'), MAX_NOTE);
  const extras: AddMedicine = { name: guess.name, source: 'Nexus' };
  if (guess.dose) extras.dose = guess.dose;
  if (guess.times) extras.times = guess.times;
  if (guess.timesPerDay !== undefined) extras.timesPerDay = guess.timesPerDay;
  if (note) extras.note = note;
  return extras;
}
