// What the popup's Password check says, in the phone's words (apps/strongroom/src/health.ts). Site and username only, never a password.
import type { HealthFlag } from 'strongroom-core';
import type { CheckedLogin, PasswordCheck } from './service.ts';

type Weakness = Exclude<HealthFlag, 'common' | 'reused'>;

export const REASONS: Record<Weakness, string> = {
  short: 'Short',
  digits: 'Only numbers',
  run: 'A keyboard or alphabet run, like qwerty or abcd',
  repeats: 'The same characters over and over',
  name: 'Has the site name or your username in it',
};

export type CheckRow = { id: string; title: string; subtitle: string };
export type CheckSection = { key: string; title: string; footer?: string; rows: CheckRow[] };

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function checkSummary(r: PasswordCheck): string {
  if (r.checked === 0) return 'You have no saved passwords to check yet.';
  const parts = [
    r.reused > 0 && `${r.reused} used on more than one login`,
    r.weak > 0 && `${r.weak} easy to guess`,
    r.common > 0 && `${r.common} well known`,
  ].filter((p): p is string => typeof p === 'string');
  if (parts.length === 0) return `Checked ${plural(r.checked, 'password', 'passwords')}. Nothing needs changing.`;
  return `Checked ${plural(r.checked, 'password', 'passwords')}: ${parts.join(', ')}.`;
}

const bySite = (a: CheckedLogin, b: CheckedLogin) => a.site.localeCompare(b.site) || a.username.localeCompare(b.username) || (a.id < b.id ? -1 : 1);

export function checkSections(r: PasswordCheck): CheckSection[] {
  const sorted = [...r.logins].sort(bySite);
  const row = (l: CheckedLogin, extra?: string): CheckRow => ({
    id: l.id,
    title: l.site || 'No website',
    subtitle: [l.username, extra].filter(Boolean).join(' · '),
  });

  const groups = [...new Set(sorted.filter((l) => l.group > 0).map((l) => l.group))].sort((a, b) => a - b);
  const reused = groups.map((g, i): CheckSection => {
    const members = sorted.filter((l) => l.group === g);
    return {
      key: `group-${g}`,
      title: `Same password on ${plural(members.length, 'login', 'logins')}`,
      footer: i === groups.length - 1 ? 'Give each login its own password, so one leaked password opens only one account.' : undefined,
      rows: members.map((l) => row(l)),
    };
  });

  const weak = sorted
    .map((l) => ({ l, reasons: l.flags.filter((f): f is Weakness => f in REASONS).map((f) => REASONS[f]) }))
    .filter((w) => w.reasons.length > 0);
  const common = sorted.filter((l) => l.flags.includes('common'));

  return [
    ...reused,
    weak.length > 0 && {
      key: 'weak',
      title: 'Easy to guess',
      footer: 'A longer password that mixes letters, numbers and symbols is much harder to guess.',
      rows: weak.map((w) => row(w.l, w.reasons.join(' · '))),
    },
    common.length > 0 && {
      key: 'common',
      title: 'Well-known passwords',
      footer: 'These are on public lists of the passwords people use most.',
      rows: common.map((l) => row(l)),
    },
  ].filter((s): s is CheckSection => typeof s === 'object');
}
