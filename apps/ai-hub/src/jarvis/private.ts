// Jarvis's private answers. The order is fixed: what the owner chose there, the fingerprint unless that was "Without" (Inflow alone), one read from Inflow or Deputy, then a fixed sentence with that app's own numbers in it.
// Nothing here goes to an AI, and changing the month or category reads again without asking one.
import { BROKER_NAMES, readBroker, unreadText } from './broker.ts';
import type { Answer, Port } from './flow.ts';
import { readComing, readMoney, type Direction } from './inflow.ts';
import { amountText, capital, dayStart, paymentsText, periodText, whenText } from './say.ts';

/** Local midnights: `from` included, `to` left out. */
export interface Period {
  from: number;
  to: number;
}
export interface MoneyAsk extends Period {
  direction: Direction;
  /** Null: all of them. */
  category: string | null;
}

const monthOf = (ms: number, plus = 0): Period => {
  const d = new Date(ms);
  return { from: new Date(d.getFullYear(), d.getMonth() + plus, 1).getTime(), to: new Date(d.getFullYear(), d.getMonth() + plus + 1, 1).getTime() };
};
export const thisMonth = (now: number): Period => monthOf(now);
export const nextDays = (now: number): Period => ({ from: dayStart(now), to: dayStart(now, 7) });

/** The whole month before or after the one the question starts in; null past this month. */
export function stepMonth(ask: MoneyAsk, by: 1 | -1, now: number): MoneyAsk | null {
  const next = monthOf(ask.from, by);
  return next.from > now ? null : { ...ask, ...next };
}

const NOT_READ = {
  off: { lines: ['Jarvis is switched off in Inflow. In Inflow, open Settings, then Your other apps, and turn on "Let Jarvis read my totals and dates".'], offer: 'inflow' },
  not_installed: { lines: ["Inflow isn't installed. Get it from the Store."], tone: 'danger' },
  no_answer: { lines: ["Inflow did not answer, so Jarvis can't tell. Open Inflow once, check the Store for an update, then ask again."], tone: 'danger', offer: 'inflow' },
  locked: { lines: ['Jarvis shows this only after your fingerprint. Nothing was read.'] },
} satisfies Record<string, Answer>;

/** Why nothing may be read yet, or null. A switch that is off comes first: nobody gives a fingerprint to hear that. */
async function closed(port: Port, app: 'inflow' | 'deputy'): Promise<Answer | null> {
  const asks = await port.asks(app);
  if (asks === 'off') return (app === 'inflow' ? NOT_READ : BROKER_NOT_READ).off;
  if (app === 'inflow' && asks === 'nothing') return null; // any other word asks for the finger
  const lock = await port.unlock();
  if (lock.ok) return null;
  return lock.message ? { lines: [lock.message], tone: 'danger' } : NOT_READ.locked;
}

export async function moneyAnswer(ask: MoneyAsk, port: Port, now: number): Promise<Answer> {
  const no = await closed(port, 'inflow');
  if (no) return no;
  const read = readMoney(await port.readInflow('money_total', ask.from, ask.to));
  if (read.state !== 'looked') return NOT_READ[read.state];
  const side = read.totals.filter((t) => t.direction === ask.direction);
  const sums = new Map<string, { amount: number; count: number }>();
  for (const t of side) {
    if (ask.category !== null && t.category !== ask.category) continue;
    const sum = sums.get(t.currency) ?? { amount: 0, count: 0 };
    sums.set(t.currency, { amount: sum.amount + t.amount, count: sum.count + t.count });
  }
  const lines = [...sums].map(([currency, s]) => `${amountText(s.amount, currency)} in ${paymentsText(s.count)}.`);
  if (lines.length === 0) lines.push('None. Inflow looked and found no such payment.');
  const unsorted = ask.category === null ? 0 : side.reduce((n, t) => n + (t.category === null ? t.count : 0), 0);
  if (unsorted > 0) lines.push(`${paymentsText(unsorted)} ${unsorted === 1 ? 'is' : 'are'} not sorted yet and not counted.`);
  if (read.ownMoves > 0) lines.push('Moves between your own accounts are left out.');
  // A month that is still going on is shown up to today.
  const shown = ask.from <= now && now < ask.to ? dayStart(now, 1) : ask.to;
  return { lines, understood: `Money ${ask.direction}, ${ask.category ?? 'all categories'}, ${periodText(ask.from, shown, now)}`, money: ask };
}

const NAMES = { bill: 'Bill due', meeting: 'Meeting' };

export async function comingAnswer(ask: Period, port: Port, now: number): Promise<Answer> {
  const no = await closed(port, 'inflow');
  if (no) return no;
  const read = readComing(await port.readInflow('coming_up', ask.from, ask.to));
  if (read.state !== 'looked') return NOT_READ[read.state];
  const lines = read.things.map((t) => `${capital(whenText(t.dueAt, now, t.allDay))}: ${t.kind === 'todo' ? t.title : NAMES[t.kind]}${t.mayBePaid ? ', may be paid' : ''}${t.fromMessage ? ' (from a message)' : ''}`);
  const more = read.all - read.things.length;
  if (more > 0) lines.push(`And ${more} more in Inflow.`);
  if (lines.length === 0) lines.push('Nothing. Inflow looked and found no open bill, meeting or to-do.');
  return { lines, understood: `Bills, meetings and to-dos, ${periodText(ask.from, ask.to, now)}`, offer: 'inflow' };
}

const DAY = 24 * 3_600_000;

const BROKER_NOT_READ = {
  off: { lines: ['Jarvis is switched off in Deputy. In Deputy, open Settings, then Your other apps, and turn on "Let Jarvis show my broker account".'] },
  not_installed: { lines: ["Deputy isn't installed. Get it from the Store."], tone: 'danger' },
  no_answer: { lines: ["Deputy did not answer, so Jarvis can't tell. Check the Store for an update of Deputy, then ask again."], tone: 'danger' },
  locked: NOT_READ.locked,
} satisfies Record<string, Answer>;

/** What Deputy saw on the broker app's account page, and when. Jarvis never opens that app and works nothing out. */
export async function brokerAnswer(port: Port, now: number): Promise<Answer> {
  const no = await closed(port, 'deputy');
  if (no) return no;
  const read = readBroker(await port.readBroker());
  if (read.state !== 'looked') return BROKER_NOT_READ[read.state];
  if (read.readAt === null) return { lines: ['Deputy has not read your broker app yet. It can only look there, never buy or sell. You start it.'], offer: 'broker' };
  const old = now - read.readAt > DAY;
  const unread = unreadText(read.figures);
  return {
    lines: [...(old ? ['Older than a day.'] : []), ...(unread ? [unread] : []), ...read.figures.map((f) => `${BROKER_NAMES[f.name]}: ${f.amount}`)],
    understood: `Your broker account, as of ${whenText(read.readAt, now, false)}`,
    ...(old ? { offer: 'broker' } : null),
  };
}
