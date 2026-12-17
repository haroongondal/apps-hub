// P8, the sealed backup file: what Settings and Setup say. Backups are files the owner starts and saves through the system picker, never automatic.
import type { EntryCounts } from 'strongroom-vault';
import { plural } from './forms.ts';

export const BACKUP_WARNING =
  'This file is locked with your master password (and your account key, if you use one). Keep it somewhere safe. Anyone who has it can try to guess your password.';

export const BACKUP_INTRO =
  'Saves a sealed copy of your whole vault, passes included, to a file you choose. Strongroom never makes one by itself.';

export const RESTORE_INTRO =
  'Pick a backup file you saved with Save a backup file, then type the master password it was saved with. Strongroom checks the whole file before it writes anything.';

// The rule for a restored vault and sync: restore with sync off, then sign in under the usual rules.
export const RESTORE_SYNC_NOTE =
  "Sync stays off after a restore. To sync, open Settings, then Sync, and sign in with your master password and account key. If your vault server holds a different vault, Strongroom refuses and changes nothing.";

export const WRONG_BACKUP_PASSWORD = "That master password or account key doesn't open this backup. Check them and try again.";

export function savedNotice(c: EntryCounts): string {
  const parts = [plural(c.logins, 'login', 'logins'), plural(c.cards, 'card', 'cards'), plural(c.notes, 'note', 'notes'), plural(c.passes, 'pass', 'passes')];
  return `Backup saved with ${parts.slice(0, 3).join(', ')} and ${parts[3]}. Keep the file somewhere safe.`;
}

// The same words the vault list uses for entries a newer Strongroom wrote.
export function restoredNotice(unreadable: number): string | null {
  if (unreadable === 0) return null;
  return `${plural(unreadable, 'entry', 'entries')} can't be opened on this version of Strongroom. ${unreadable === 1 ? "It's" : "They're"} kept unchanged; update Strongroom to see ${unreadable === 1 ? 'it' : 'them'}.`;
}

export function restoreProblem(password: string, accountKey: string, needsAccountKey: boolean): string | null {
  if (password === '') return 'Type the master password this backup was saved with.';
  if (needsAccountKey && accountKey.trim() === '') return 'This backup needs your account key too. Type the one you wrote down when you turned on sync.';
  return null;
}
