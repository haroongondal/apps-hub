import type { SqlPort } from '@apps-hub/library-core';

type MetaDb = Pick<SqlPort, 'all' | 'run'>;

/** A PDF the hidden reader could not read this many times (a timeout costs up to a minute) is left for the editor. */
export const MAX_PDF_TRIES = 3;
const PREFIX = 'pdftext:';
const keyOf = (itemId: string) => `${PREFIX}${itemId}`;

/** PDFs the reader has given up on. Counts for items no longer in the library are forgotten here. */
export async function givenUpPdfs(db: MetaDb, existing: ReadonlySet<string>): Promise<Set<string>> {
  const rows = await db.all("SELECT key, value FROM kn_meta WHERE key LIKE 'pdftext:%'");
  const out = new Set<string>();
  for (const r of rows) {
    const key = String(r.key);
    const id = key.slice(PREFIX.length);
    if (!existing.has(id)) await db.run('DELETE FROM kn_meta WHERE key = ?', [key]);
    else if (Number(r.value) >= MAX_PDF_TRIES) out.add(id);
  }
  return out;
}

/** Counted before the PDF is opened, so a read that hangs or a kill mid-read still counts. */
export const noteTry = (db: MetaDb, itemId: string): Promise<void> =>
  db.run(
    "INSERT INTO kn_meta (key, value) VALUES (?, '1') ON CONFLICT(key) DO UPDATE SET value = CAST(CAST(kn_meta.value AS INTEGER) + 1 AS TEXT)",
    [keyOf(itemId)],
  );

export const forgetTries = (db: MetaDb, itemId: string): Promise<void> => db.run('DELETE FROM kn_meta WHERE key = ?', [keyOf(itemId)]);
