import { isRecord, validateSettings, type Settings } from './settings.ts';
import { validateDownloadSettings, type DownloadSettings } from './dl-settings.ts';
import { validateYouTube, type YouTubeSettings } from './youtube-settings.ts';

export const BACKUP_MAX_CHARS = 64 * 1024 * 1024;
export const BACKUP_TOO_BIG = 'This file is too big to be a Sieve backup.';
const NOT_BACKUP = "This file isn't a Sieve backup.";

// Version 2 adds the Downloads settings. A version 1 file has none, so `downloads` reads as null and an import leaves the current ones alone.
export interface Backup { app: 'sieve'; version: 2; exportedAt: string; settings: Settings; youtube: YouTubeSettings; downloads: DownloadSettings }
export type ReadResult = { ok: true; settings: Settings; youtube: YouTubeSettings; downloads: DownloadSettings | null } | { ok: false; reason: string };

export const makeBackup = (settings: Settings, youtube: YouTubeSettings, downloads: DownloadSettings, now: Date): Backup => ({ app: 'sieve', version: 2, exportedAt: now.toISOString(), settings, youtube, downloads });

export function readBackup(text: string): ReadResult {
  const no = (reason: string): ReadResult => ({ ok: false, reason });
  if (text.length > BACKUP_MAX_CHARS) return no(BACKUP_TOO_BIG);
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return no(`${NOT_BACKUP.slice(0, -1)}: it isn't valid JSON.`);
  }
  if (!isRecord(data) || data.app !== 'sieve') return no(NOT_BACKUP);
  if (typeof data.version === 'number' && data.version > 2) return no('This backup comes from a newer Sieve. Update Sieve, then import it again.');
  if (data.version !== 1 && data.version !== 2) return no(NOT_BACKUP);
  const downloads = data.version === 2 ? validateDownloadSettings(data.downloads) : null;
  return { ok: true, settings: validateSettings(data.settings), youtube: validateYouTube(data.youtube), downloads };
}

// The local date, so a backup saved late in the evening carries that day's name.
export function backupFileName(now: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `sieve-settings-${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}.json`;
}

export const LISTS_OLD_AFTER_DAYS = 30;

// Whole days since the lists were fetched, or null when the date can't be read.
export function listsAgeDays(listsAt: string, now: Date): number | null {
  const at = Date.parse(listsAt);
  if (Number.isNaN(at)) return null;
  return Math.max(0, Math.floor((now.getTime() - at) / 86_400_000));
}

// The notice for lists older than 30 days; null while they are fresh or the date is unreadable.
export function oldListsNotice(listsAt: string, now: Date): string | null {
  const days = listsAgeDays(listsAt, now);
  if (days === null || days <= LISTS_OLD_AFTER_DAYS) return null;
  return `Your filter lists are ${days} days old. Rebuild Sieve with --refresh to update them.`;
}
