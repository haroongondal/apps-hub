import type { StockEvent } from 'inflow-core';
import type { Confirm } from './records.ts';

// Money > Stocks: what the messages of a marked sender say was traded or paid. Facts only; nothing here adds up, compares or advises.
export const STOCK_GROUPS: readonly { title: string; kinds: readonly StockEvent['kind'][] }[] = [
  { title: 'Bought', kinds: ['buy'] },
  { title: 'Sold', kinds: ['sell'] },
  { title: 'Dividends', kinds: ['dividend'] },
  { title: 'Cash', kinds: ['cash_in', 'cash_out'] },
];

export const STOCKS_NOTE = 'Read by AI, only what your messages say. An entry is left out when one of its numbers is not in the message. This is no advice, and these amounts are not part of your money totals.';

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

// "1234567.5" as "1,234,567.5": the digits stay as the message had them.
function grouped(n: string): string {
  const [whole, part] = n.split('.');
  return `${whole.replace(/\B(?=(\d{3})+$)/g, ',')}${part === undefined ? '' : `.${part}`}`;
}

export function stockTitle(e: Pick<StockEvent, 'kind' | 'name'>): string {
  if (e.kind === 'cash_in') return 'Paid in';
  if (e.kind === 'cash_out') return 'Paid out to you';
  return e.name ?? 'Dividend';
}

export function stockLine(e: Pick<StockEvent, 'quantity' | 'price' | 'currency'>): string | null {
  if (e.quantity === null) return null;
  return e.price === null ? `${grouped(e.quantity)} ${e.quantity === '1' ? 'share' : 'shares'}` : `${grouped(e.quantity)} at ${e.currency} ${grouped(e.price)}`;
}

export const AI_OFF_STOCKS = 'AI is off, so new messages are not read. Turn it on in Settings, under Use AI.';

export const NOT_WHOLE = 'Inflow has only the notification of this email. To read whole emails, add the sender’s address in Settings, under Gmail.';

export function markStocksText(payments: number, { maxChars, usualChars }: { maxChars: number; usualChars: number }): string {
  const sent = `Up to ${grouped(String(maxChars))} characters of each message go to Groq or Gemini${maxChars > usualChars ? ', more than Inflow usually sends' : ''}.`;
  const what = `AI reads trades, dividends and cash from this sender’s messages and lists them under Money, Stocks. From now on AI counts nothing in these messages as money you spent or received. If you stop, what it left out is counted. ${sent}`;
  if (payments === 0) return what;
  return `${what} ${plural(payments, 'payment', 'payments')} the AI made from these messages ${payments === 1 ? 'is' : 'are'} in your money totals. Inflow can mark ${payments === 1 ? 'it' : 'them'} as your own transfer, so ${payments === 1 ? 'it leaves' : 'they leave'} the totals. You can put ${payments === 1 ? 'it' : 'them'} back.`;
}

export const takeOutLabel = (payments: number): string => `Take out ${plural(payments, 'payment', 'payments')}`;

export const STOCK_CHANGED = 'The number of payments changed meanwhile, so nothing was saved. Check the new number and tap again.';

export function stopStocksConfirm(name: string, entries: number, taken: number, held: number): Confirm {
  const parts = [
    entries > 0 ? `The ${plural(entries, 'entry', 'entries')} on your Stocks page from their messages ${entries === 1 ? 'is' : 'are'} deleted.` : null,
    'The messages stay.',
    taken > 0 ? `${plural(taken, 'payment', 'payments')} ${taken === 1 ? 'goes' : 'go'} back into your money totals.` : null,
    held > 0 ? `${plural(held, 'payment', 'payments')} the AI saw in these messages meanwhile ${held === 1 ? 'is' : 'are'} counted now, unless your bank already told Inflow about ${held === 1 ? 'it' : 'them'}. Nothing is sent to the AI again.` : null,
  ];
  return { title: `Stop reading ${name} for stocks?`, message: parts.filter((p) => p !== null).join(' '), confirmLabel: 'Stop' };
}
