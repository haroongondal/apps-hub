// Jarvis's sentences. They are fixed: the numbers come from the phone and no AI words them.

export interface PhoneFacts {
  alarmAt: number | null;
  alarmApp: string | null;
  /** Percent. */
  battery: number | null;
  charging: boolean;
  freeBytes: number | null;
  totalBytes: number | null;
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const two = (n: number) => String(n).padStart(2, '0');
const clock = (d: Date) => `${two(d.getHours())}:${two(d.getMinutes())}`;
const dayName = (d: Date) => `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
export const dayStart = (ms: number, plus = 0) => {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + plus).getTime();
};

export const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** As Inflow's Money tab writes it: "PKR 48,200.00". Digits, not division, so the decimals stay exact. */
export function amountText(minor: number, currency: string): string {
  const digits = String(minor).padStart(3, '0');
  return `${currency} ${digits.slice(0, -2).replace(/\B(?=(\d{3})+$)/g, ',')}.${digits.slice(-2)}`;
}

export const paymentsText = (n: number) => `${n} ${n === 1 ? 'payment' : 'payments'}`;

/** The days from `from` up to but not including `to`: "today", "1 to 29 December", "29 December 2026 to 4 January 2027". */
export function periodText(from: number, to: number, now: number): string {
  const a = new Date(from);
  const b = new Date(dayStart(to, -1));
  const thisYear = a.getFullYear() === b.getFullYear() && b.getFullYear() === new Date(now).getFullYear();
  const day = (d: Date) => `${d.getDate()} ${MONTHS[d.getMonth()]}${thisYear ? '' : ` ${d.getFullYear()}`}`;
  if (a.getTime() === b.getTime()) return from === dayStart(now) ? 'today' : day(b);
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() ? `${a.getDate()} to ${day(b)}` : `${day(a)} to ${day(b)}`;
}

/** "today at 18:00", "tomorrow at 06:30", "Saturday 9 January 2027 at 15:00". A day without a time is stored as its last moment, as Inflow does. */
export function whenText(ms: number, now: number, allDay = ms === dayStart(ms, 1) - 1): string {
  const d = new Date(ms);
  const start = dayStart(ms);
  const day = start === dayStart(now) ? 'today' : start === dayStart(now, 1) ? 'tomorrow' : `${dayName(d)}${d.getFullYear() === new Date(now).getFullYear() ? '' : ` ${d.getFullYear()}`}`;
  return allDay ? day : `${day} at ${clock(d)}`;
}

const gb = (bytes: number) => `${(bytes / 1e9).toFixed(1).replace(/\.0$/, '')} GB`;

export function factLines(about: string, f: PhoneFacts, now: number): string[] {
  const d = new Date(now);
  switch (about) {
    case 'alarm':
      return [f.alarmAt === null ? 'No alarm is set.' : `Your next alarm is ${whenText(f.alarmAt, now)}${f.alarmApp ? `, set in ${f.alarmApp}` : ''}.`];
    case 'battery':
      return [f.battery === null ? "The phone didn't say how full the battery is." : `The battery is at ${f.battery}%${f.charging ? ' and charging' : ''}.`];
    case 'storage':
      return [f.freeBytes === null || f.totalBytes === null ? "The phone didn't say how much storage is free." : `${gb(f.freeBytes)} is free of ${gb(f.totalBytes)}.`];
    case 'time':
      return [`It is ${clock(d)} on ${dayName(d)}.`];
    default:
      return ['time', 'alarm', 'battery', 'storage'].flatMap((a) => factLines(a, f, now));
  }
}

export const FACT_NAMES: Record<string, string> = { alarm: 'your next alarm', battery: 'the battery', storage: 'free storage', time: 'the time' };
