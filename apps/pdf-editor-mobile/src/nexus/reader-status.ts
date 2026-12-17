import type { SqlPort } from '@apps-hub/library-core';

type MetaDb = Pick<SqlPort, 'first' | 'run'>;

/** What the background PDF reader last did. Kept on the phone so Settings can show it. */
export interface ReaderStatus {
  kind: 'page' | 'started' | 'idle' | 'read' | 'empty' | 'timeout' | 'failed';
  at: number;
  title?: string;
  pages?: number;
  chars?: number;
  gaveUp?: number; // PDFs left unread after three tries
  detail?: string;
}

const KEY = 'reader:last';
const MAX_DETAIL = 120;

export async function saveReaderStatus(db: MetaDb, status: ReaderStatus): Promise<void> {
  const value = JSON.stringify({ ...status, detail: status.detail?.slice(0, MAX_DETAIL) });
  await db.run('INSERT INTO kn_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [KEY, value]);
}

export async function readReaderStatus(db: MetaDb): Promise<ReaderStatus | null> {
  const raw = (await db.first('SELECT value FROM kn_meta WHERE key = ?', [KEY]))?.value as string | undefined;
  if (!raw) return null;
  try {
    return JSON.parse(raw) as ReaderStatus;
  } catch {
    return null;
  }
}

/** A PDF whose pages held no characters is a scan, which needs OCR rather than this reader. */
export function readerResult(title: string, info: { pages: number; text: readonly string[] }, at: number): ReaderStatus {
  const chars = info.text.reduce((n, t) => n + t.trim().length, 0);
  return { kind: chars > 0 ? 'read' : 'empty', at, title, pages: info.pages, chars };
}

function ago(at: number, now: number): string {
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} days ago`;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function readerLine(status: ReaderStatus | null, now: number): string {
  if (!status) return 'The PDF reader has not started on this phone yet. Open Nexus and wait a minute.';
  const when = ago(status.at, now);
  const name = `"${status.title ?? 'a PDF'}"`;
  switch (status.kind) {
    case 'page':
      return `The reader page ${status.detail ?? 'did something'}. ${when}.`;
    case 'started':
      return `The PDF reader started ${when}.`;
    case 'idle':
      return status.gaveUp
        ? `Nothing left to read except ${plural(status.gaveUp, 'PDF')} it gave up on after three tries${status.detail ? `: ${status.detail}` : ''}. Checked ${when}.`
        : `No PDFs are waiting to be read. Checked ${when}.`;
    case 'read':
      return `Read ${name}: ${plural(status.pages ?? 0, 'page')}, ${plural(status.chars ?? 0, 'character')}. ${when}.`;
    case 'empty':
      return `${name} has no text to read. It may be a scan. ${when}.`;
    case 'timeout':
      return `${name} took longer than a minute, so the reader moved on. ${when}.`;
    case 'failed':
      return `Could not read ${name}${status.detail ? `: ${status.detail}` : ''}. ${when}.`;
  }
}
