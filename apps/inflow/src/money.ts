import type { CategoryRule, ExportRange, MoneySummary, Repeat, RuleReach, Txn } from 'inflow-core';

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// Digit strings, not division: the decimals stay exact for any safe integer.
export function formatAmount(minor: number, currency: string): string {
  const digits = String(Math.abs(minor)).padStart(3, '0');
  const whole = digits.slice(0, -2).replace(/\B(?=(\d{3})+$)/g, ',');
  return `${minor < 0 ? '-' : ''}${currency} ${whole}.${digits.slice(-2)}`;
}

// Local time. `to` is the first instant of the next month, so ranges are [from, to).
export function monthRange(year: number, month: number): { from: number; to: number } {
  return { from: new Date(year, month, 1).getTime(), to: new Date(year, month + 1, 1).getTime() };
}

export const monthLabel = (year: number, month: number): string => `${MONTHS[month]} ${year}`;

export function shiftMonth(year: number, month: number, delta: number): { year: number; month: number } {
  const d = new Date(year, month + delta, 1);
  return { year: d.getFullYear(), month: d.getMonth() };
}

// listTxns pages newest first with no upper or lower bound, so a month view trims each page to [from, to) and stops at the first row before `from`.
export function withinMonth(page: Txn[], from: number, to: number): { rows: Txn[]; done: boolean } {
  const rows = page.filter((t) => t.at >= from && t.at < to);
  return { rows, done: page.some((t) => t.at < from) };
}

export const signedAmount = (t: Pick<Txn, 'direction' | 'amount' | 'currency'>): string => `${t.direction === 'in' ? '+' : '-'}${formatAmount(t.amount, t.currency)}`;

export const partyTitle = (p: { name: string | null; own: boolean }): string => (p.own ? 'Between your accounts' : (p.name ?? 'Unknown'));

export function partySubtitle(p: { currency: string; moneyIn: number; moneyOut: number; count: number }): string {
  const sides = [p.moneyIn > 0 ? `in ${formatAmount(p.moneyIn, p.currency)}` : null, p.moneyOut > 0 ? `out ${formatAmount(p.moneyOut, p.currency)}` : null].filter((s) => s !== null);
  const text = [...sides, `${p.count} ${p.count === 1 ? 'transaction' : 'transactions'}`].join(' · ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export interface MonthOverview {
  currency: string;
  moneyIn: number;
  moneyOut: number;
  net: number;
  count: number;
  categories: { category: string; total: number; count: number; share: number }[];
  // Money out nobody has sorted yet; null when there is none.
  unsorted: { total: number; count: number; share: number } | null;
}

export const NOT_SORTED = 'Not sorted yet';

// One entry per currency, biggest first. Category share is a percent of that currency's money out.
export function monthOverview(s: MoneySummary): MonthOverview[] {
  const byCurrency = new Map<string, MonthOverview>();
  for (const a of s.accounts) {
    const o = byCurrency.get(a.currency) ?? { currency: a.currency, moneyIn: 0, moneyOut: 0, net: 0, count: 0, categories: [], unsorted: null };
    o.moneyIn += a.moneyIn;
    o.moneyOut += a.moneyOut;
    o.count += a.count;
    byCurrency.set(a.currency, o);
  }
  for (const o of byCurrency.values()) {
    o.net = o.moneyIn - o.moneyOut;
    const share = (total: number) => (o.moneyOut > 0 ? (total / o.moneyOut) * 100 : 0);
    o.categories = s.categories.filter((c) => c.currency === o.currency).map((c) => ({ category: c.category, total: c.total, count: c.count, share: share(c.total) }));
    const waiting = s.unsorted.find((u) => u.currency === o.currency);
    if (waiting) o.unsorted = { total: waiting.total, count: waiting.count, share: share(waiting.total) };
  }
  return [...byCurrency.values()].sort((x, y) => y.moneyIn + y.moneyOut - (x.moneyIn + x.moneyOut));
}

// "about Rs 8,000": whole units rounded to two significant figures, so a usual amount reads as an estimate, not a bill.
export function aboutAmount(minor: number, currency: string): string {
  const whole = Math.round(Math.abs(minor) / 100);
  const step = whole < 100 ? 1 : 10 ** (String(whole).length - 2);
  const rounded = Math.round(whole / step) * step;
  return `${currency === 'PKR' ? 'Rs' : currency} ${String(rounded).replace(/\B(?=(\d{3})+$)/g, ',')}`;
}

export function ordinal(n: number): string {
  const teen = n % 100 >= 11 && n % 100 <= 13;
  const suffix = teen ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th';
  return `${n}${suffix}`;
}

// "Usually around the 12th, about Rs 8,000" or "Usually on Mondays, about Rs 1,500".
export function repeatLine(r: Pick<Repeat, 'cadence' | 'day' | 'amount' | 'currency'>): string {
  const when = r.cadence === 'monthly' ? `around the ${ordinal(r.day)}` : `on ${WEEKDAYS[r.day - 1] ?? 'the same day'}s`;
  return `Usually ${when}, about ${aboutAmount(r.amount, r.currency)}`;
}

// "Next likely 12 Dec" ("12 Jan 2027" once the year differs from thisYear).
export function repeatNext(next: string, thisYear: number): string {
  const [y, m, d] = next.split('-').map(Number);
  return `Next likely ${d} ${SHORT_MONTHS[m - 1]}${y === thisYear ? '' : ` ${y}`}`;
}

// "What was this for?": what a Yes will do, said before the tap. older = the payments to them it sorts too.
export function rememberNote(category: string, older: number): string {
  const also = older === 0 ? '' : `, and ${older === 1 ? '1 older one' : `${older} older ones`} nobody has sorted`;
  return `Yes puts the next payments to them in ${category}${also}. You can change or stop it on their page.`;
}

export const RULE_NOTE = 'New payments go to the category by themselves. Before older ones move, Inflow says how many. The ones you sorted yourself stay.';

// "Always this category": what a rule is about, and what saving it does, said before the tap.
export function ruleWhat(r: Pick<CategoryRule, 'kind' | 'name' | 'direction'>): string {
  if (r.kind === 'words') return `${r.direction === 'in' ? 'Money in' : 'Payments'} with “${r.name}”`;
  return `${r.direction === 'in' ? 'Money from' : 'Payments to'} ${r.name}`;
}

export const sortedLine = (n: number): string => (n === 0 ? 'nothing sorted yet' : `${n} sorted`);

export function reachLine({ found, moves }: RuleReach, category: string): string {
  const next = `New ones go to ${category} by themselves.`;
  if (found === 0) return `No payment so far. ${next}`;
  const so = `In ${found} ${found === 1 ? 'payment' : 'payments'} so far`;
  if (moves === 0) return `${so}, and ${found === 1 ? 'it stays where it is' : 'they stay where they are'}. ${next}`;
  return `${so}. ${moves} of them would move to ${category} and lose the category they have now. The ones you sorted yourself stay.`;
}

export const moveOlderLabel = (moves: number): string => `Move ${moves} older ${moves === 1 ? 'payment' : 'payments'} too`;

export const RULE_CHANGED = 'More payments came in meanwhile, so nothing was saved. Check the new number and tap again.';

// P4: the same words as MoneyCsv.WARNING on the native side.
export const EXPORT_WARNING = 'This file is plain text. Anyone who opens it can see your payments and balances.';
export const EXPORT_FAILED = "Inflow couldn't save the file. Try again, or pick another folder.";
export const EXPORT_RANGES: { key: ExportRange; label: string }[] = [
  { key: 'month', label: 'This month' },
  { key: 'three_months', label: '3 months' },
  { key: 'year', label: 'This year' },
  { key: 'all', label: 'Everything' },
];

// null: the owner closed the file picker, so nothing is said.
export function exportMessage(rows: number | null): string | null {
  if (rows === null) return null;
  return rows === 1 ? 'Saved 1 transaction.' : `Saved ${rows} transactions.`;
}
