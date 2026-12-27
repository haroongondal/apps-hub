import { sameDay } from './due.ts';

export const MAX_IMPORT_NOTES = 500;
export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
export const MAX_NOTE_CHARS = 100_000; // the same cap as a shared note (MAX_TEXT in share-intake)

/** `written`: the day of each note the file gives one for, by its text. */
export type ParsedNotes = { ok: true; texts: string[]; dropped: number; written?: Map<string, number> } | { ok: false; reason: string };

export const IMPORT_SAY = {
  notNotes: "This file doesn't hold notes Nexus can read. Pick the notes file you saved.",
  tooBig: `This file is over ${MAX_IMPORT_BYTES / 1024 / 1024} MB, too big to import. Split it and try again.`,
  tooMany: `This file has more than ${MAX_IMPORT_NOTES} notes. Split it and try again.`,
  none: 'There are no notes in this file.',
};

const clean = (s: string) => s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '').replace(/\r\n?/g, '\n').trim();

export function noteText(title: string, text: string): string {
  const t = clean(title);
  const body = clean(text);
  if (!t) return body;
  if (!body || body.startsWith(t)) return body || t;
  return `${t}\n\n${body}`;
}

const EARLIEST = Date.UTC(2000, 0, 1);
const time = (v: unknown, unit = 1): number | null => {
  const ms = typeof v === 'number' ? Math.floor(v / unit) : typeof v === 'string' ? Date.parse(v) : NaN;
  return ms >= EARLIEST && ms <= Date.now() ? ms : null;
};

/** When a note was written: Google Keep's own fields, or createdAt and editedAt. Null when there is none, or when it was written over several days. */
function writtenOf(e: Record<string, unknown>): number | null {
  const made = time(e.createdTimestampUsec, 1000) ?? time(e.createdAt);
  const edited = time(e.userEditedTimestampUsec, 1000) ?? time(e.editedAt);
  if (made === null || edited === null) return made ?? edited;
  return sameDay(made, edited) ? edited : null;
}

// The file is untrusted input: every field is type-checked and capped, and nothing in it is followed.
export function parseNotesFile(json: string): ParsedNotes {
  if (json.length > MAX_IMPORT_BYTES) return { ok: false, reason: IMPORT_SAY.tooBig };
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    return { ok: false, reason: IMPORT_SAY.notNotes };
  }
  const list = Array.isArray(data) ? data : (data as { notes?: unknown } | null)?.notes;
  if (!Array.isArray(list)) return { ok: false, reason: IMPORT_SAY.notNotes };
  if (list.length > MAX_IMPORT_NOTES) return { ok: false, reason: IMPORT_SAY.tooMany };
  const texts: string[] = [];
  const written = new Map<string, number>();
  let dropped = 0;
  for (const entry of list) {
    const e = entry as { title?: unknown; text?: unknown } | null;
    const title = typeof e?.title === 'string' ? e.title : '';
    const text = typeof e?.text === 'string' ? e.text : '';
    const note = noteText(title, text).slice(0, MAX_NOTE_CHARS);
    if (!note) {
      dropped++;
      continue;
    }
    texts.push(note);
    const at = writtenOf(entry as Record<string, unknown>);
    if (at !== null) written.set(note, at);
  }
  return texts.length ? { ok: true, texts, dropped, ...(written.size ? { written } : {}) } : { ok: false, reason: IMPORT_SAY.none };
}

const key = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();

export function newNotes(texts: string[], existing: Iterable<string>): { add: string[]; skipped: number } {
  const seen = new Set<string>();
  for (const t of existing) seen.add(key(t));
  const add: string[] = [];
  for (const t of texts) {
    const k = key(t);
    if (seen.has(k)) continue;
    seen.add(k);
    add.push(t);
  }
  return { add, skipped: texts.length - add.length };
}

export function importLine(added: number, skipped: number, dropped: number): string {
  const n = (c: number, one: string, many: string) => `${c} ${c === 1 ? one : many}`;
  const parts = [`Added ${n(added, 'note', 'notes')}`];
  if (skipped) parts.push(`${skipped} already in Nexus`);
  if (dropped) parts.push(`${n(dropped, 'empty entry', 'empty entries')} left out`);
  return `${parts.join(', ')}.`;
}
