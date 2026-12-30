// Deputy's last reading of the owner's broker app, checked row by row (packages/autopilot-contract/fixtures/jarvis-broker.json). Anything odd counts as no answer.
import { table, whole, type InflowReply, type NoRows } from './inflow.ts';

export const BROKER_COLUMNS = ['kind', 'n', 'name', 'amount', 'read_at'] as const;
export const BROKER_MAX = 10;

/** The page's own labels, in its order, and what the card calls them. */
export const BROKER_NAMES: Record<string, string> = {
  'Ledger Balance': 'Ledger balance',
  'Liquidity Total': 'Liquidity total',
  'Account Worth': 'Account worth',
  'Free Cash': 'Free cash',
  'Portfolio Holdings': 'Portfolio holdings',
  'Total Loss': 'Total loss',
  'Total Profit': 'Total profit',
  'Investment Value': 'Investment value',
  'Current Value': 'Current value',
  'Realised P/L': 'Realised profit or loss',
};
const ORDER = Object.keys(BROKER_NAMES);
const AMOUNT = /^-?(\d+|\d{1,3}(,\d{2,3})*,\d{3})(\.\d+)?$/;

export interface Figure {
  name: string;
  /** As it stood on the screen. */
  amount: string;
}

/** `readAt` is null while Deputy has not seen the page yet. */
export function readBroker(reply: InflowReply): NoRows | { state: 'looked'; readAt: number | null; figures: Figure[] } {
  const t = table(reply, BROKER_COLUMNS, BROKER_MAX);
  if ('state' in t) return t;
  const { n: all, read_at: readAt } = t.looked;
  if (all !== t.rows.length || (all === 0 ? readAt !== null : !whole(readAt, 1))) return { state: 'no_answer' };
  const figures: Figure[] = [];
  let last = -1;
  for (const [i, { kind, n, name, amount, read_at: at }] of t.rows.entries()) {
    const place = ORDER.indexOf(name as string);
    if (kind !== 'figure' || n !== i + 1 || place <= last || at !== null || typeof amount !== 'string' || !AMOUNT.test(amount)) return { state: 'no_answer' };
    last = place;
    figures.push({ name: name as string, amount });
  }
  if (figures.some((f) => f.name === 'Total Loss') && figures.some((f) => f.name === 'Total Profit')) return { state: 'no_answer' };
  return { state: 'looked', readAt: readAt as number | null, figures };
}
