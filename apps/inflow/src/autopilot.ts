import type { Kind, SuggestionRow } from '@apps-hub/autopilot-contract';
import type { AutopilotSettings, PaidHint } from 'inflow-core';
import { whenLabel } from './format.ts';
import { formatAmount } from './money.ts';

const KIND_LABELS: Record<Kind, string> = { reply: 'Reply', bill: 'Bill', event: 'Event', money: 'Check a payment' };
export const kindLabel = (kind: Kind): string => KIND_LABELS[kind] ?? 'Suggestion';

export function waitingSummary(rows: SuggestionRow[]): { count: number; headline: string } {
  const count = rows.filter((r) => r.state === 'waiting').length;
  return { count, headline: count === 0 ? '' : count === 1 ? '1 thing waiting' : `${count} things waiting` };
}

// Waiting: newest created first. History (started, done, skipped, expired): newest expires_at first.
export function groupByState(rows: SuggestionRow[]): { waiting: SuggestionRow[]; history: SuggestionRow[] } {
  const waiting = rows.filter((r) => r.state === 'waiting').sort((a, b) => b.created_at - a.created_at || b.id - a.id);
  const history = rows.filter((r) => r.state !== 'waiting').sort((a, b) => b.expires_at - a.expires_at || b.id - a.id);
  return { waiting, history };
}

// The settings screen edits numbers and package names as text; this is that text.
export interface SettingsForm {
  kinds: Kind[];
  multiple: string;
  minRupees: string;
  hugeRupees: string;
  pickedChats: string[];
  // One package name per line.
  lookIn: string;
  bankApp: string;
  alarmBefore: boolean;
}

export const formFromSettings = (s: AutopilotSettings): SettingsForm => ({
  kinds: s.kinds,
  multiple: String(s.multiple),
  minRupees: String(s.minMinor / 100),
  hugeRupees: String(s.hugeMinor / 100),
  pickedChats: s.pickedChats,
  lookIn: s.lookIn.join('\n'),
  bankApp: s.bankApp ?? '',
  alarmBefore: s.alarmBefore,
});

// Adds or removes the id exactly as the picker gave it.
export const toggleChat = (picked: string[], id: string, on: boolean): string[] =>
  on ? (picked.includes(id) ? picked : [...picked, id]) : picked.filter((p) => p !== id);

// What the owner sees once Run worked; the money run opens the bank app, or Inflow when none is set.
export function runDoneMessage(kind: Kind, bankAppSet: boolean): string {
  if (kind === 'event') return 'Calendar entry opened.';
  if (kind === 'bill') return 'Reminder set for the morning it is due.';
  if (kind === 'money') return bankAppSet ? 'Bank app opened.' : 'Inflow opened.';
  return 'Deputy is starting.';
}

// "Looks paid?" on a waiting bill: what went out and when. The owner decides with Done or Not yet; nothing closes by itself.
export const paidPrompt = (h: PaidHint, now: number): string => `Looks paid? ${formatAmount(h.amountMinor, h.currency)} went out ${dateWords(whenLabel(h.at, now))}.`;

const dateWords = (label: string): string => (label === 'Yesterday' ? 'yesterday' : /^\d\d:\d\d$/.test(label) ? `today at ${label}` : `on ${label}`);
const midSentence = (label: string): string => (label === 'Yesterday' ? 'yesterday' : label);

// One hint per waiting bill, by suggestion id; hints for rows that are not waiting bills are dropped.
export function paidHintsFor(rows: SuggestionRow[], hints: PaidHint[]): Map<number, PaidHint> {
  const bills = new Set(rows.filter((r) => r.state === 'waiting' && r.kind === 'bill').map((r) => r.id));
  const out = new Map<number, PaidHint>();
  for (const h of hints) if (bills.has(h.suggestionId) && !out.has(h.suggestionId)) out.set(h.suggestionId, h);
  return out;
}

// What the owner sees after Pay with Deputy: null for a cancel (they know), a line for the rest.
export function payWithDeputyMessage(outcome: 'handed_over' | 'cancelled' | 'unavailable'): { tone: 'neutral'; text: string } | null {
  if (outcome === 'handed_over') return { tone: 'neutral', text: 'Sent to Deputy. Finish there.' };
  if (outcome === 'unavailable') return { tone: 'neutral', text: "Deputy isn't installed on this phone." };
  return null;
}

const PACKAGE = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)+$/;
const MULTIPLE_ERROR = 'Enter a whole number from 1 to 1000 for the multiple, for example 3.';
const amountError = (name: string) => `Enter ${name} as a number of rupees, 0 or more, for example 5000.`;

function rupeesToMinor(text: string): number | null {
  const t = text.trim();
  const n = Number(t);
  return t === '' || !Number.isFinite(n) || n < 0 ? null : Math.round(n * 100);
}

export type SaveResult = { ok: true; settings: AutopilotSettings } | { ok: false; error: string };

export function settingsForSave(form: SettingsForm): SaveResult {
  const multiple = form.multiple.trim() === '' ? NaN : Number(form.multiple);
  if (!Number.isInteger(multiple) || multiple < 1 || multiple > 1000) return { ok: false, error: MULTIPLE_ERROR };
  const minMinor = rupeesToMinor(form.minRupees);
  if (minMinor === null) return { ok: false, error: amountError('the minimum amount') };
  const hugeMinor = rupeesToMinor(form.hugeRupees);
  if (hugeMinor === null) return { ok: false, error: amountError('the large amount') };
  const lookIn = [...new Set(form.lookIn.split('\n').map((l) => l.trim()).filter((l) => l !== ''))];
  const bad = lookIn.find((p) => !PACKAGE.test(p));
  if (bad !== undefined) return { ok: false, error: `"${bad}" is not a package name. Use names like com.google.android.apps.maps, one per line.` };
  const pickedChats = [...new Set(form.pickedChats.map((c) => c.trim()).filter((c) => c !== ''))];
  const bankApp = form.bankApp.trim();
  if (bankApp !== '' && !PACKAGE.test(bankApp)) return { ok: false, error: `Bank app "${bankApp}" is not a package name. Use a name like com.example.bank, or leave it blank.` };
  return { ok: true, settings: { kinds: form.kinds, multiple, minMinor, hugeMinor, pickedChats, lookIn, bankApp: bankApp === '' ? null : bankApp, alarmBefore: form.alarmBefore } };
}

// ---- what a suggestion is about and what Run will do (ux-audit I2) ----

// Only the fields of the message a suggestion came from that the row names; never its text.
export interface SuggestionSource {
  appLabel: string;
  who: string | null;
  postedAt: number;
}

export function sourceOf(item: { appLabel: string; displayName: string | null; sender: string | null; conversation: string | null; postedAt: number } | null): SuggestionSource | null {
  if (item === null) return null;
  const who = [item.displayName, item.sender, item.conversation].map((s) => s?.trim() ?? '').find((s) => s !== '') ?? null;
  return { appLabel: item.appLabel, who, postedAt: item.postedAt };
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// "today", "tomorrow", "Fri" within the week, else "3 Dec".
export function dueDay(at: number, now: number): string {
  const d = new Date(at);
  const n = new Date(now);
  const days = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime()) / 86_400_000);
  if (days === 0) return 'today';
  if (days === 1) return 'tomorrow';
  if (days >= 2 && days <= 6) return DAYS[d.getDay()];
  return `${d.getDate()} ${MONTH[d.getMonth()]}`;
}

// The row's second line: who and where it came from, and when it is due. Without the source message (kept-for removed
// it), the kind and the due date as before.
export function suggestionSubtitle(row: Pick<SuggestionRow, 'kind' | 'due_at'>, src: SuggestionSource | null, now: number): string {
  const due = row.due_at === null ? null : dueDay(row.due_at, now);
  if (src === null || src.who === null) return [kindLabel(row.kind), due && `due ${due}`].filter(Boolean).join(', ');
  // Mid-sentence, so "yesterday" is lower case (W25 review nit); "09:42" and "3 Dec" read as they are.
  const at = midSentence(whenLabel(src.postedAt, now));
  if (row.kind === 'reply') return `Reply to ${src.who}, ${src.appLabel}, ${at}`;
  if (row.kind === 'bill') return `Bill from ${src.who}${due ? `, due ${due}` : ''}`;
  if (row.kind === 'event') return `Event from ${src.who}${due ? `, ${due}` : ''}`;
  return `Check a payment from ${src.who}, ${at}`;
}

// The one line under a waiting row that says what Run does.
export function runWill(kind: Kind, bankAppSet: boolean): string {
  if (kind === 'reply') return 'Run will: draft a reply in Deputy. Deputy asks you before it sends anything.';
  if (kind === 'bill') return 'Run will: set a reminder for the morning it is due.';
  if (kind === 'event') return 'Run will: open a calendar entry for you to save.';
  return bankAppSet ? 'Run will: open your bank app.' : 'Run will: open Inflow.';
}

// ---- when Run, Skip, Pay with Deputy or Done fails (ux-audit I3) ----

// Each notice carries a Try again button that repeats the same call; closing and reopening the app is only the fallback.
export const ACTION_ERRORS = {
  run: "Inflow couldn't start that. If Try again doesn't work, close and reopen the app.",
  skip: "Inflow couldn't skip that. If Try again doesn't work, close and reopen the app.",
  pay: "Inflow couldn't hand that to Deputy. If Try again doesn't work, close and reopen the app.",
  done: "Inflow couldn't mark that done. If Try again doesn't work, close and reopen the app.",
} as const;
export const TRY_AGAIN = 'Try again';
