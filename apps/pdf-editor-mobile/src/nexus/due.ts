import { deadlineIn, deadlinesIn, isAllDay, readDue, type MinutesAction, type Segment } from '@apps-hub/knowledge-core';

import { minutesDetail } from './labels.ts';
import { dueFor, dueText, startOfDay } from './today.ts';

const MAX_OFFERS = 3;

/** A date on a button: "Today", "Sat 9 Jan 2027 at 15:00". */
export const dayText = (dueAt: number, now: number): string => dueText(dueAt, now).replace(/^Due (.)/, (_, first: string) => first.toUpperCase());

export const sameDay = (a: number, b: number): boolean => startOfDay(a) === startOfDay(b);

/** When a line of a recording was said. The item is saved as the recording ends, so its start is that long before. */
export function saidAt(savedAt: number, segments: readonly Segment[], startSec: number): number {
  const last = segments.at(-1)?.locator;
  return last && 'endSec' in last ? savedAt - Math.max(0, last.endSec - startSec) * 1000 : savedAt;
}

export interface ActionDue {
  dueAt: number | null;
  /** A due date was said but not which day for sure: what it could be, maybe nothing. Null when there is nothing to ask. */
  ask: number[] | null;
}

export function actionDue(a: Pick<MinutesAction, 'text' | 'due'>, said: number, dayKnown: boolean): ActionDue {
  const inText = readDue(a.text, said, { dayKnown });
  if (a.due === null) return { dueAt: inText.sure ? inText.choices[0] : null, ask: null };
  const due = readDue(a.due, said, { dayKnown });
  if (!due.sure) return { dueAt: null, ask: due.choices };
  const [dueAt] = due.choices;
  const timed = isAllDay(dueAt) && inText.sure && sameDay(inText.choices[0], dueAt);
  return { dueAt: timed ? inText.choices[0] : dueAt, ask: null };
}

/** The line under a task: who, the date it will get beside the words it was read from, and where it was said. */
export function actionDetail(a: MinutesAction, dueAt: number | null, now: number): string {
  if (dueAt === null) return minutesDetail(a);
  return minutesDetail({ ...a, due: `${dueText(dueAt, now)}${a.due ? `, said “${a.due}”` : ''}` });
}

export interface NoteDue {
  due: number | null;
  /** The due date was read from the note's words, so it follows them. One the owner picked never changes here. */
  byWords: boolean;
  now: number;
  /** False when the note may hold words from another day: then only a date with its year sets itself, and any other is asked about. */
  dayKnown: boolean;
}

/**
 * What an edit does to a note's due date: a new time, null to clear it, undefined to leave it. Only a deadline ("by Friday") sets
 * one by itself. When its words change or go, the date they gave goes too, and what is left to ask shows as buttons (noteDates).
 */
export function dueAfterEdit(before: string, after: string, { due, byWords, now, dayKnown }: NoteDue): number | null | undefined {
  const same = deadlinesIn(before, now).join() === deadlinesIn(after, now).join();
  if (same || (due !== null && !byWords)) return undefined;
  const is = deadlineIn(after, now, { dayKnown });
  return is === due ? undefined : is;
}

/** The dates in a note: those worth a button of their own, and the one to send along when there is no doubt. `written` is null when its day is not known. */
export function noteDates(text: string, written: number | null, now: number): { offer: number[]; sure: number | null } {
  const read = readDue(text, written ?? now, { dayKnown: written !== null });
  const coming = read.choices.filter((c) => c >= now);
  const quick = [dueFor('today', now), dueFor('tomorrow', now), dueFor('week', now)];
  return {
    offer: read.choices.length > MAX_OFFERS ? [] : coming.filter((c) => !quick.includes(c)),
    sure: read.sure ? (coming[0] ?? null) : null,
  };
}
