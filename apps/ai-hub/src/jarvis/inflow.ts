// What Inflow answers, checked row by row (packages/autopilot-contract/fixtures/jarvis.json). Anything odd counts as no answer: a wrong sum is
// worse than none, and an empty list must never read as "nothing".
export const MONEY_COLUMNS = ['kind', 'direction', 'currency', 'category', 'amount_minor', 'count', 'kept_from_ai', 'fingerprint'] as const;
export const MONEY_MAX = 200;
export const COMING_COLUMNS = ['kind', 'n', 'title', 'due_at', 'all_day', 'from_message', 'may_be_paid'] as const;
export const COMING_MAX = 51;

export type Direction = 'in' | 'out';

/** Inflow's fixed category names. They are the only ones the AI is told. */
export const CATEGORIES: Record<Direction, string[]> = {
  out: [
    'Food & dining', 'Groceries', 'Shopping', 'Mobile & internet', 'Bills & utilities', 'Rent', 'Transport', 'Fuel', 'Health',
    'Education', 'Entertainment', 'Travel', 'Family', 'Charity', 'Sent to people', 'Fees & charges', 'Cash withdrawal', 'Other',
  ],
  in: ['Salary', 'Received from people', 'Refund', 'Other income'],
};

/** What another app's list came back as, Deputy's too. `locked`: the card was not open to that app, so nothing was read. */
export type InflowReply = { status: 'rows'; columns: string[]; rows: unknown[][] } | { status: 'no_answer' | 'not_installed' | 'locked' };
export type NoRows = { state: 'off' | 'no_answer' | 'not_installed' | 'locked' };

export interface Total {
  direction: Direction;
  currency: string;
  /** Null: nobody has sorted these yet. */
  category: string | null;
  amount: number;
  count: number;
  /** It holds a payment Inflow never sends to an AI. The card may show it; a request may not hold it. */
  keptFromAi: boolean;
}
export interface Thing {
  kind: 'bill' | 'meeting' | 'todo';
  title: string | null;
  dueAt: number;
  allDay: boolean;
  fromMessage: boolean;
  /** Inflow found a payment of its amount near the due date. It can be wrong. */
  mayBePaid: boolean;
}

const NO_ANSWER: NoRows = { state: 'no_answer' };
export const whole = (v: unknown, min = 0): v is number => Number.isSafeInteger(v) && (v as number) >= min;
const words = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;

/** The rows after `looked`, by column name, or why there are none. */
export function table(reply: InflowReply, columns: readonly string[], max: number): NoRows | { looked: Record<string, unknown>; rows: Record<string, unknown>[] } {
  if (reply.status !== 'rows') return { state: reply.status };
  const at = columns.map((c) => reply.columns.indexOf(c));
  if (at.includes(-1) || reply.rows.length === 0 || reply.rows.length > max || reply.rows.some((r) => r.length !== reply.columns.length)) return NO_ANSWER;
  const [first, ...rows] = reply.rows.map((r) => Object.fromEntries(columns.map((c, i) => [c, r[at[i]]])));
  if (first.kind === 'off' && rows.length === 0) return { state: 'off' };
  return first.kind === 'looked' ? { looked: first, rows } : NO_ANSWER;
}

export function readMoney(reply: InflowReply): NoRows | { state: 'looked'; ownMoves: number; totals: Total[] } {
  // `fingerprint` has a word only in the answer to the question (JarvisSwitch), and an older Inflow doesn't have it.
  const t = table(reply, MONEY_COLUMNS.filter((c) => c !== 'fingerprint'), MONEY_MAX);
  if ('state' in t) return t;
  const totals: Total[] = [];
  const seen = new Set<string>();
  for (const { kind, direction, currency, category, amount_minor: amount, count, kept_from_ai: kept } of t.rows) {
    if (kind !== 'total' || (direction !== 'in' && direction !== 'out') || !words(currency) || (category !== null && !words(category)) || !whole(amount) || !whole(count, 1) || (kept !== 0 && kept !== 1)) return NO_ANSWER;
    const key = JSON.stringify([direction, currency, category]);
    if (seen.has(key)) return NO_ANSWER;
    seen.add(key);
    totals.push({ direction, currency, category, amount, count, keptFromAi: kept === 1 });
  }
  return whole(t.looked.count) ? { state: 'looked', ownMoves: t.looked.count, totals } : NO_ANSWER;
}

export function readComing(reply: InflowReply): NoRows | { state: 'looked'; all: number; things: Thing[] } {
  const t = table(reply, COMING_COLUMNS, COMING_MAX);
  if ('state' in t) return t;
  const things: Thing[] = [];
  for (const { kind, title, due_at: dueAt, all_day: allDay, from_message: fromMessage, may_be_paid: paid } of t.rows) {
    if ((kind !== 'bill' && kind !== 'meeting' && kind !== 'todo') || !whole(dueAt) || (allDay !== 0 && allDay !== 1) || (fromMessage !== 0 && fromMessage !== 1) || (paid !== 0 && paid !== 1)) return NO_ANSWER;
    if (kind === 'todo' ? !words(title) : title !== null) return NO_ANSWER;
    things.push({ kind, title: title as string | null, dueAt, allDay: allDay === 1, fromMessage: fromMessage === 1, mayBePaid: paid === 1 });
  }
  const all = t.looked.n;
  // More than are here only when the list is full: anything else is a list that lost rows on the way.
  return whole(all) && (all === things.length || (all > things.length && things.length === COMING_MAX - 1)) ? { state: 'looked', all, things } : NO_ANSWER;
}
