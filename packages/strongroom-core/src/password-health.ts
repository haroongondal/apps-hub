// The phone's password check (PasswordHealth.kt) in TypeScript, rule for rule, for Strongroom for Chrome. It runs in memory only:
// the result holds ids, flag kinds and counts, never a password or anything derived from one, and nothing is stored or sent.
// Shared vectors: the phone's password-health-cases.json and common_passwords.txt (see __tests__/password-health.test.ts).
import type { Entry, Login } from './entry.ts';
import { publicSuffixRegistrableDomain } from './public-suffix.ts';

// short: too short for its kinds of characters; digits: only digits; run: mostly a keyboard or alphabet run; repeats: mostly repeats;
// name: holds the site's name, the username or the entry's name; common: on the bundled list of well-known passwords; reused: shared with another login.
export type HealthFlag = 'short' | 'digits' | 'run' | 'repeats' | 'name' | 'common' | 'reused';

// group numbers the logins that share one password (1 = the biggest group), 0 when the password is its own.
export type HealthItem = { id: string; flags: HealthFlag[]; group: number };

export type HealthReport = { checked: number; weak: number; reused: number; common: number; items: HealthItem[] };

export const MIN_BITS = 50;
const MIN_RUN = 4;
const MIN_NAME = 4;
const MAX_ADDED_SUFFIX = 4;
const SEQUENCES = ['abcdefghijklmnopqrstuvwxyz', '0123456789', '1234567890', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm'].flatMap((s) => [s, [...s].reverse().join('')]);

// Kotlin's Char tests work on one UTF-16 unit at a time; so do these (a lone surrogate matches none of them, as on the phone).
const unitIs = (re: RegExp) => (ch: string) => re.test(ch);
const isLower = unitIs(/^\p{Lowercase}$/u);
const isUpper = unitIs(/^\p{Uppercase}$/u);
const isDigit = unitIs(/^\p{Nd}$/u);
const isLetter = unitIs(/^\p{L}$/u);
const isLetterOrDigit = unitIs(/^[\p{L}\p{Nd}]$/u);
const units = (s: string) => Array.from({ length: s.length }, (_, i) => s[i]);
const byCodeUnits = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** The bundled list as the phone reads it: one password a line, blank lines and `//` comment lines left out. */
export function parseCommonPasswords(text: string): Set<string> {
  return new Set(text.split(/\r\n|\n|\r/).filter((l) => l !== '' && !l.startsWith('//')));
}

export function passwordBits(pw: string): number {
  const u = units(pw);
  const pool = (u.some(isLower) ? 26 : 0) + (u.some(isUpper) ? 26 : 0) + (u.some(isDigit) ? 10 : 0) + (u.some((c) => !isLetterOrDigit(c)) ? 33 : 0) +
    // Letters without case (Urdu, Arabic, Chinese…) count like one more alphabet, not as nothing.
    (u.some((c) => isLetter(c) && !isLower(c) && !isUpper(c)) ? 26 : 0);
  if (pool === 0) return 0;
  return (pw.length * Math.log(pool)) / Math.log(2);
}

// Also a listed password with up to four digits or symbols added at the end ("summer2024!"), the commonest way people vary one.
export function isCommonPassword(lower: string, common: ReadonlySet<string>): boolean {
  if (common.has(lower)) return true;
  let end = lower.length;
  while (end > 0 && !isLetter(lower[end - 1])) end--;
  const stem = lower.slice(0, end);
  const added = lower.length - stem.length;
  return added >= 1 && added <= MAX_ADDED_SUFFIX && stem.length >= MIN_NAME && common.has(stem);
}

const mostly = (length: number, covered: boolean[]) => length > 0 && covered.filter(Boolean).length * 2 >= length;

function runAt(s: string, i: number, seq: string): number {
  const start = seq.indexOf(s[i]);
  if (start < 0) return 0;
  let n = 1;
  while (i + n < s.length && start + n < seq.length && s[i + n] === seq[start + n]) n++;
  return n;
}

function runCover(s: string): boolean[] {
  const covered = new Array<boolean>(s.length).fill(false);
  for (let i = 0; i < s.length; i++) {
    const longest = Math.max(...SEQUENCES.map((seq) => runAt(s, i, seq)));
    if (longest >= MIN_RUN) for (let k = i; k < i + longest; k++) covered[k] = true;
  }
  return covered;
}

function repeatCover(s: string): boolean[] {
  const n = s.length;
  for (let p = 1; p <= Math.floor(n / 2); p++) {
    if (n % p === 0 && s === s.slice(0, p).repeat(n / p)) return new Array<boolean>(n).fill(true);
  }
  const covered = new Array<boolean>(n).fill(false);
  let i = 0;
  while (i < n) {
    let j = i;
    while (j < n && s[j] === s[i]) j++;
    if (j - i >= 3) for (let k = i; k < j; k++) covered[k] = true;
    i = j;
  }
  return covered;
}

function names(login: Login): Set<string> {
  const user = login.username.split('@')[0].toLowerCase();
  const sites = login.sites.map((site) => (publicSuffixRegistrableDomain(site.host) ?? site.host).split('.')[0]);
  const entry = units(login.name.toLowerCase()).filter(isLetterOrDigit).join('');
  return new Set([...sites, user, entry].filter((n) => n.length >= MIN_NAME));
}

/** One login's own flags (never `reused`, which needs the others). Needs the public suffix list loaded, as site matching does. */
export function passwordFlags(login: Login, common: ReadonlySet<string>): HealthFlag[] {
  const pw = login.password;
  const lower = pw.toLowerCase();
  const found: HealthFlag[] = [];
  if (passwordBits(pw) < MIN_BITS) found.push('short');
  if (units(pw).every(isDigit)) found.push('digits');
  if (mostly(lower.length, runCover(lower))) found.push('run');
  if (mostly(lower.length, repeatCover(lower))) found.push('repeats');
  if ([...names(login)].some((n) => lower.includes(n))) found.push('name');
  if (isCommonPassword(lower, common)) found.push('common');
  return found;
}

// The passwords are map keys for this call only and are never stored or logged; groups are numbered from 1, biggest first.
function reuseGroups(logins: { id: string; login: Login }[]): Map<string, number> {
  const byPassword = new Map<string, string[]>();
  for (const { id, login } of logins) {
    const ids = byPassword.get(login.password);
    if (ids) ids.push(id);
    else byPassword.set(login.password, [id]);
  }
  const shared = [...byPassword.values()].filter((ids) => ids.length > 1).sort((a, b) => b.length - a.length || byCodeUnits(a[0], b[0]));
  byPassword.clear();
  return new Map(shared.flatMap((ids, i) => ids.map((id) => [id, i + 1] as const)));
}

/** Logins with a password only; cards, notes, passes and deleted entries are left out. */
export function checkPasswords(entries: Iterable<{ id: string; entry: Entry }>, common: ReadonlySet<string>): HealthReport {
  const logins: { id: string; login: Login }[] = [];
  for (const { id, entry } of entries) if (entry.type === 'login' && entry.password !== '') logins.push({ id, login: entry });
  logins.sort((a, b) => byCodeUnits(a.id, b.id));
  const groups = reuseGroups(logins);
  const items: HealthItem[] = [];
  for (const { id, login } of logins) {
    const group = groups.get(id) ?? 0;
    const flags = passwordFlags(login, common);
    if (group > 0) flags.push('reused');
    if (flags.length > 0) items.push({ id, flags, group });
  }
  return {
    checked: logins.length,
    weak: items.filter((it) => it.flags.some((f) => f !== 'common' && f !== 'reused')).length,
    reused: items.filter((it) => it.flags.includes('reused')).length,
    common: items.filter((it) => it.flags.includes('common')).length,
    items,
  };
}
