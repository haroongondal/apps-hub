/**
 * Mobile data budget by billing day. Pure TypeScript, Hermes-safe, local time.
 *
 * A cycle runs from the billing day of one month to the day before the next. A day a month does not
 * have (31 in April, 29 to 31 in February) means that month's last day.
 */

export const MIN_CYCLE_DAY = 1;
export const MAX_CYCLE_DAY = 31;
/** Warn at this share of the cap. */
export const WARN_AT = 0.8;
const MB = 1024 * 1024;
const GB = 1024 * MB;

export type CapUnit = 'MB' | 'GB';

export function daysInMonth(year: number, month: number): number {
  return new Date(year, month + 1, 0).getDate();
}

/** A usable billing day: a whole number 1 to 31, anything else reads as 1. */
export function normalizeCycleDay(day: unknown): number {
  return typeof day === 'number' && Number.isInteger(day) && day >= MIN_CYCLE_DAY && day <= MAX_CYCLE_DAY ? day : 1;
}

/** Midnight of the billing day in the given month (month 0-11, may be out of range: it wraps). */
function billingDay(year: number, month: number, day: number): Date {
  const first = new Date(year, month, 1);
  const y = first.getFullYear();
  const m = first.getMonth();
  return new Date(y, m, Math.min(day, daysInMonth(y, m)));
}

/** Start (local midnight) of the cycle `now` is in. */
export function cycleStart(now: Date, cycleDay: number): Date {
  const day = normalizeCycleDay(cycleDay);
  const thisMonth = billingDay(now.getFullYear(), now.getMonth(), day);
  return now.getTime() >= thisMonth.getTime() ? thisMonth : billingDay(now.getFullYear(), now.getMonth() - 1, day);
}

/** Start of the next cycle: the cycle that `now` is in ends the moment before it. */
export function cycleEnd(now: Date, cycleDay: number): Date {
  const start = cycleStart(now, cycleDay);
  return billingDay(start.getFullYear(), start.getMonth() + 1, normalizeCycleDay(cycleDay));
}

/** Whole days left in the cycle, counting today (1 on the last day). */
export function cycleDaysLeft(now: Date, cycleDay: number): number {
  const end = cycleEnd(now, cycleDay);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.max(1, Math.round((end.getTime() - today.getTime()) / 86_400_000));
}

/** The cap in bytes (binary, like the amounts the screen shows), or null for no cap. */
export function capToBytes(amount: number, unit: CapUnit): number | null {
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const bytes = Math.round(amount * (unit === 'GB' ? GB : MB));
  return Number.isSafeInteger(bytes) ? bytes : null;
}

/** Splits a stored cap for the field: whole gigabytes as GB (2 GB), anything else as MB (1536 MB). */
export function capToField(bytes: number | null): { amount: string; unit: CapUnit } {
  if (bytes === null || !(bytes > 0)) return { amount: '', unit: 'GB' };
  if (bytes >= GB && bytes % GB === 0) return { amount: String(bytes / GB), unit: 'GB' };
  return { amount: String(Math.round((bytes / MB) * 10) / 10), unit: 'MB' };
}

export type BudgetState = 'none' | 'ok' | 'warn' | 'over';

export interface BudgetStatus {
  state: BudgetState;
  usedBytes: number;
  capBytes: number | null;
  /** Bytes left, never below 0; null with no cap. */
  leftBytes: number | null;
  /** Used share of the cap, whole percent, not capped at 100; null with no cap. */
  percent: number | null;
}

/** Used and left against the cap; `warn` from 80%, `over` from 100%. */
export function budgetStatus(usedBytes: number, capBytes: number | null): BudgetStatus {
  const used = Number.isFinite(usedBytes) && usedBytes > 0 ? usedBytes : 0;
  if (capBytes === null || !(capBytes > 0)) return { state: 'none', usedBytes: used, capBytes: null, leftBytes: null, percent: null };
  const ratio = used / capBytes;
  const state: BudgetState = ratio >= 1 ? 'over' : ratio >= WARN_AT ? 'warn' : 'ok';
  return { state, usedBytes: used, capBytes, leftBytes: Math.max(0, capBytes - used), percent: Math.floor(ratio * 100) };
}

/** Text from the cycle-day field: a whole number 1 to 31, else null. */
export function parseCycleDay(text: string): number | null {
  if (!/^\s*\d{1,2}\s*$/.test(text)) return null;
  const day = Number(text);
  return day >= MIN_CYCLE_DAY && day <= MAX_CYCLE_DAY ? day : null;
}

/** Text from the cap field: a positive number (a comma counts as a decimal point), else null. Empty text is "no cap" to the caller. */
export function parseCapAmount(text: string): number | null {
  const cleaned = text.trim().replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(cleaned)) return null;
  const value = Number(cleaned);
  return value > 0 ? value : null;
}
