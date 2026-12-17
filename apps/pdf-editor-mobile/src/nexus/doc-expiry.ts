import { normalizeForSearch } from '@apps-hub/library-core';
import type { LinkExtras } from 'nexus-links';

import { addTodoExtras, clean, cut } from './action-links.ts';
import { addDays, localDay, middayOf } from './receipt-parse.ts';
import { REMIND_DAYS_BEFORE } from './receipt-reminder.ts';

// Everything here runs on the phone: the scan's text is read only to offer dates, and nothing is sent to an AI for it.

const MAX_TITLE = 200;
const MAX_CHOICES = 4;
const MIN_YEAR = 2000;
const MAX_YEAR = 2100;
// A date this close after an expiry word belongs to it; on a right-to-left line it may come just before the word.
const AFTER_WORD = 60;
const BEFORE_WORD = 25;
export const EXPIRY_NOTE = 'From Nexus';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_WORD = '(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?';

// Arabic-Indic (U+0660-0669) and Urdu/Persian (U+06F0-06F9) digits read as 0-9.
export const asciiDigits = (s: string): string =>
  s.replace(/[٠-٩۰-۹]/g, (d) => String((d.charCodeAt(0) & 0xf) % 10));

const NUMERIC_DMY = /(^|[^\d])(\d{1,2})\s*[/\-.]\s*(\d{1,2})\s*[/\-.]\s*(\d{4})(?!\d)/g;
const NUMERIC_YMD = /(^|[^\d])(\d{4})\s*[/\-.]\s*(\d{1,2})\s*[/\-.]\s*(\d{1,2})(?!\d)/g;
const TEXT_DMY = new RegExp(`(^|[^\\d])(\\d{1,2})(?:st|nd|rd|th)?[\\s\\-./]*${MONTH_WORD}[\\s\\-./,]*(\\d{4})(?!\\d)`, 'gi');
const TEXT_MDY = new RegExp(`(^|[^a-z])${MONTH_WORD}\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})(?!\\d)`, 'gi');

// English, and the Urdu words on a CNIC or licence ("تاریخ اختتام", "تاریخ تنسیخ", "میعاد"), after the Library's Urdu fold.
const EXPIRY_WORDS = new RegExp(
  [
    '\\b(?:date of expiry|expiry date|expiry|expires?|expiring|expiration|exp\\.?|valid\\s+(?:till|until|upto|up\\s+to|thru|through))(?![a-z])',
    normalizeForSearch('تاریخ\\s*(?:اختتام|تنسیخ)'),
    normalizeForSearch('میعاد'),
  ].join('|'),
  'gi',
);

const two = (n: number) => String(n).padStart(2, '0');

function realDay(y: number, m: number, d: number): string | null {
  if (y < MIN_YEAR || y > MAX_YEAR || m < 1 || m > 12 || d < 1) return null;
  const probe = new Date(Date.UTC(y, m - 1, d));
  return probe.getUTCMonth() === m - 1 && probe.getUTCDate() === d ? `${y}-${two(m)}-${two(d)}` : null;
}

const monthOf = (word: string) => MONTHS.findIndex((m) => word.toLowerCase().startsWith(m.toLowerCase())) + 1;

// Day first, as Pakistan writes it; only when the middle number can't be a month is it read month first.
function dayFirst(a: number, b: number, y: number): string | null {
  return b > 12 && a <= 12 ? realDay(y, a, b) : realDay(y, b, a);
}

interface Found {
  day: string;
  start: number;
  end: number;
}

function datesIn(text: string): Found[] {
  const found: Found[] = [];
  const add = (m: RegExpExecArray, day: string | null) => {
    const start = m.index + m[1].length;
    const end = m.index + m[0].length;
    if (day && !found.some((f) => start < f.end && f.start < end)) found.push({ day, start, end });
  };
  for (const m of text.matchAll(NUMERIC_YMD)) add(m, realDay(Number(m[2]), Number(m[3]), Number(m[4])));
  for (const m of text.matchAll(NUMERIC_DMY)) add(m, dayFirst(Number(m[2]), Number(m[3]), Number(m[4])));
  for (const m of text.matchAll(TEXT_DMY)) add(m, realDay(Number(m[4]), monthOf(m[3]), Number(m[2])));
  for (const m of text.matchAll(TEXT_MDY)) add(m, realDay(Number(m[4]), monthOf(m[2]), Number(m[3])));
  return found.sort((a, b) => a.start - b.start);
}

const prepare = (text: string) => asciiDigits(normalizeForSearch(text));

export interface ExpiryChoice {
  /** YYYY-MM-DD */
  day: string;
  /** Next to an expiry word ("Expiry", "Valid till", "تاریخ اختتام"). */
  labelled: boolean;
}

/**
 * Dates in a scan's read text worth offering as its expiry, best first: dates next to an expiry word, then other dates after
 * today, latest first (an expiry is usually the last date on a card). At most four.
 */
export function findExpiryDates(text: string, now: number = Date.now()): ExpiryChoice[] {
  const t = prepare(text);
  const dates = datesIn(t);
  const labelled = new Set<string>();
  for (const w of t.matchAll(EXPIRY_WORDS)) {
    const end = w.index + w[0].length;
    const lineStart = t.lastIndexOf('\n', w.index) + 1;
    const after = dates.find((d) => d.start >= end && d.start - end <= AFTER_WORD);
    const before = [...dates].reverse().find((d) => d.end <= w.index && w.index - d.end <= BEFORE_WORD && d.start >= lineStart);
    const pick = after ?? before;
    if (pick) labelled.add(pick.day);
  }
  const today = localDay(now);
  const first = dates.filter((d) => labelled.has(d.day)).map((d) => d.day);
  const rest = dates
    .map((d) => d.day)
    .filter((d) => !labelled.has(d) && d > today)
    .sort((a, b) => (a < b ? 1 : a > b ? -1 : 0));
  const out: ExpiryChoice[] = [];
  for (const day of [...first, ...rest]) {
    if (!out.some((c) => c.day === day)) out.push({ day, labelled: labelled.has(day) });
  }
  return out.slice(0, MAX_CHOICES);
}

/** A date the owner typed: 12/03/2027, 12-03-2027, 12.03.2027, 2027-03-12, 12 Mar 2027 or March 12, 2027, in any digits. Null when it is not one real day. */
export function readTypedDay(input: string): string | null {
  const t = prepare(input).trim();
  if (!t) return null;
  const dates = datesIn(t);
  if (dates.length !== 1) return null;
  const [d] = dates;
  const leftover = (t.slice(0, d.start) + t.slice(d.end)).trim();
  return leftover === '' ? d.day : null;
}

/** "Expires 12 Mar 2027" */
export const expiresLine = (day: string): string => `Expires ${Number(day.slice(8))} ${MONTHS[Number(day.slice(5, 7)) - 1]} ${day.slice(0, 4)}`;

export interface ExpiryReminder {
  title: string;
  dueAt: number;
  extras: LinkExtras['com.haroon.inflow.action.ADD_TODO'];
}

/** Inflow's to-do "Renew <title>", two weeks before the day it expires, at local midday; null when that moment has passed. */
export function expiryReminder(scanTitle: string, day: string, now: number = Date.now()): ExpiryReminder | null {
  if (readTypedDay(day) !== day) return null;
  const dueAt = middayOf(addDays(day, -REMIND_DAYS_BEFORE));
  if (dueAt <= now) return null;
  const title = cut(`Renew ${clean(scanTitle) || 'document'}`, MAX_TITLE);
  const base = addTodoExtras({ text: title, dueAt });
  if (!base) return null;
  return { title, dueAt, extras: { ...base, note: EXPIRY_NOTE } };
}
