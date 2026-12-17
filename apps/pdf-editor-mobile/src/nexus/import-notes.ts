export const MAX_IMPORT_NOTES = 500;
export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
export const MAX_NOTE_CHARS = 100_000; // the same cap as a shared note (MAX_TEXT in share-intake)

export type ParsedNotes = { ok: true; texts: string[]; dropped: number } | { ok: false; reason: string };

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
  let dropped = 0;
  for (const entry of list) {
    const e = entry as { title?: unknown; text?: unknown } | null;
    const title = typeof e?.title === 'string' ? e.title : '';
    const text = typeof e?.text === 'string' ? e.text : '';
    const note = noteText(title, text).slice(0, MAX_NOTE_CHARS);
    if (note) texts.push(note);
    else dropped++;
  }
  return texts.length ? { ok: true, texts, dropped } : { ok: false, reason: IMPORT_SAY.none };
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
