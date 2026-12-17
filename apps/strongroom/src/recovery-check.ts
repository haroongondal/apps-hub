// "Can I get back in?" (P19): what the check screen says. Everything here reads what the phone already knows; nothing changes anything.
import type { EmailRecoveryStatus, EntryCounts, ServerCopyCheck, SyncStatus } from 'strongroom-vault';
import { plural } from './forms.ts';
import type { SyncTone } from './sync-flow.ts';

export interface CheckLine {
  key: 'sync' | 'email' | 'key';
  title: string;
  subtitle: string;
  tone: SyncTone;
}

export interface CheckResult {
  tone: SyncTone;
  title: string;
  lines: string[];
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
// A copy older than this misses what changed since, so the line warns.
export const STALE_AFTER_MS = 7 * DAY;

export function ago(ms: number): string {
  if (ms < MINUTE) return 'just now';
  if (ms < HOUR) return `${plural(Math.floor(ms / MINUTE), 'minute', 'minutes')} ago`;
  if (ms < DAY) return `${plural(Math.floor(ms / HOUR), 'hour', 'hours')} ago`;
  return `${plural(Math.floor(ms / DAY), 'day', 'days')} ago`;
}

const ONLY_HERE = "Your vault is only on this phone, so a new phone can't get it back.";

// Whether there is a server copy at all; the check button shows only when this is true.
export const hasServerCopy = (s: SyncStatus) => s.available && (s.state === 'idle' || s.state === 'syncing' || s.state === 'error');

export function syncLine(s: SyncStatus, now: number): CheckLine {
  const line = (title: string, subtitle: string, tone: SyncTone): CheckLine => ({ key: 'sync', title, subtitle, tone });
  if (!s.available) return line("Sync isn't available in this build", ONLY_HERE, 'danger');
  if (s.state === 'off') return line('Sync is off', `${ONLY_HERE} Turn on sync in Settings to keep an encrypted copy on your vault server.`, 'danger');
  if (s.state === 'pendingSetup') {
    return line("Sync isn't set up yet", "The vault server didn't finish creating your account, so it holds no copy yet. Open Sync in Settings to finish.", 'danger');
  }
  if (s.state === 'needsSignIn') {
    return line('Sync needs you to sign in', "This phone can't update the copy on your vault server until you sign in again. Open Sync in Settings.", 'warn');
  }
  if (s.lastSyncAt === null) return line('Not synced yet', 'Your vault server has no copy from this phone yet. Open Sync in Settings and choose Sync now.', 'warn');
  const age = Math.max(0, now - s.lastSyncAt);
  const title = `Last synced ${ago(age)}`;
  if (s.state === 'error') return line(title, "The last sync didn't finish, so recent changes may be only on this phone. Open Sync in Settings and choose Sync now.", 'warn');
  if (age >= STALE_AFTER_MS) return line(title, 'Anything you changed since then is only on this phone. Open Sync in Settings and choose Sync now.', 'warn');
  return line(title, 'A new phone signs in with your master password and account key, and gets this copy.', 'ok');
}

export function emailLine(e: EmailRecoveryStatus | null): CheckLine {
  const line = (title: string, subtitle: string, tone: SyncTone): CheckLine => ({ key: 'email', title, subtitle, tone });
  if (e === null || (e.available && !e.checked)) {
    return line('Email recovery', "Couldn't check email recovery. Make sure this phone is online, then open this screen again.", 'warn');
  }
  if (!e.available) return line("Email recovery isn't available in this build", 'Only your recovery key can reset a forgotten master password.', 'neutral');
  if (e.pendingRecovery !== null) return line('A recovery was requested', "Open Email recovery in Settings. If that wasn't you, cancel it there.", 'danger');
  if (e.enrolled) return line('Email recovery is on', 'If you lose both your master password and your recovery key, you can ask for a recovery by email.', 'ok');
  if (e.waitingForCode) return line("Email recovery isn't finished", 'It turns on once you type the code we emailed. Open Email recovery in Settings.', 'warn');
  return line('Email recovery is off', 'Only your recovery key can reset a forgotten master password.', 'neutral');
}

// keyUnseen is kept on this phone, so it is known even when the server couldn't be reached.
export function keyLine(e: EmailRecoveryStatus | null): CheckLine {
  if (e?.keyUnseen) {
    return {
      key: 'key',
      title: "Your recovery key changed but you haven't saved it",
      subtitle: 'Make a new one in Settings and write it down. Until you do, you may have no recovery key that works.',
      tone: 'danger',
    };
  }
  return { key: 'key', title: 'Recovery key', subtitle: 'Strongroom showed you your recovery key when it was made. Type it below to prove the copy you kept still opens your vault.', tone: 'neutral' };
}

export const checkLines = (sync: SyncStatus, email: EmailRecoveryStatus | null, now: number): CheckLine[] => [syncLine(sync, now), emailLine(email), keyLine(email)];

const KINDS = [
  ['logins', 'login', 'logins'],
  ['cards', 'card', 'cards'],
  ['notes', 'note', 'notes'],
  ['passes', 'pass', 'passes'],
] as const;

const total = (c: EntryCounts) => c.logins + c.cards + c.notes + c.passes;
const same = (a: EntryCounts, b: EntryCounts) => KINDS.every(([k]) => a[k] === b[k]);

// "Server copy opens: 212 logins, 14 cards; this phone: 214, 14." Logins always, the other kinds when either side has some.
export function countsLine(r: ServerCopyCheck): string {
  const kinds = KINDS.filter(([k]) => k === 'logins' || r.server[k] > 0 || r.local[k] > 0);
  const server = kinds.map(([k, one, many]) => plural(r.server[k], one, many)).join(', ');
  const local = kinds.map(([k]) => String(r.local[k])).join(', ');
  return `Server copy opens: ${server}; this phone: ${local}.`;
}

export function serverCopyResult(r: ServerCopyCheck): CheckResult {
  if (!r.opens && r.unreadable === 0) {
    if (total(r.local) === 0) return { tone: 'ok', title: 'Nothing to compare', lines: ['The server copy and this phone are both empty.'] };
    return { tone: 'warn', title: 'The server copy is empty', lines: ['Your vault server holds nothing from this vault yet. Open Sync in Settings, choose Sync now, then check again.'] };
  }
  if (!r.opens) {
    return {
      tone: 'danger',
      title: "The server copy doesn't open with this phone's keys",
      lines: [
        `None of its ${plural(r.unreadable, 'item', 'items')} opened, so it may hold a different vault.`,
        'Keep Strongroom on this phone, and use Export all in Settings to save a copy of your vault.',
      ],
    };
  }
  const lines = [countsLine(r)];
  const matched = same(r.server, r.local) && r.sameHeader && r.unreadable === 0;
  if (matched) return { tone: 'ok', title: 'Server copy opens', lines: [...lines, 'They match. A new phone that signs in gets everything this phone has.'] };
  if (!same(r.server, r.local)) lines.push("The counts differ, usually because a change hasn't synced yet. Open Sync in Settings, choose Sync now, then check again.");
  if (!r.sameHeader) {
    lines.push("The vault server holds different vault settings from this phone, usually because a new master password or recovery key hasn't synced yet. Choose Sync now, then check again.");
  }
  if (r.unreadable > 0) lines.push(`${plural(r.unreadable, 'item', 'items')} on the server copy didn't open with this phone's keys.`);
  return { tone: 'warn', title: 'Server copy opens', lines };
}

export function proveResult(opens: boolean): CheckResult {
  return opens
    ? { tone: 'ok', title: 'That recovery key works', lines: ['It opens your vault. Keep it somewhere safe, away from this phone.'] }
    : {
        tone: 'danger',
        title: "That recovery key doesn't open this vault",
        lines: ["Check each group and try again. If it's the only copy you have, make a new recovery key in Settings and write it down."],
      };
}
