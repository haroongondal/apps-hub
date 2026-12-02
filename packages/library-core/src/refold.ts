import { normalizeForSearch } from './normalize.ts';
import type { SqlPort } from './sql.ts';

export const REFOLD_BATCH = 100;

/**
 * Folds the search text of every row library step 8 listed again, under the current rules (normalize.ts), a batch at a
 * time, each batch one transaction that rewrites its rows and takes them off the list. The title comes from items.title
 * and the body from the indexed body, which folds to the same text as its source would (folding is idempotent and the
 * older rules were a part of it), so nothing is lost and nothing grows past the cut. Writes queued behind a batch wait
 * for that batch only. Returns how many rows it rewrote; 0 when the list is empty.
 */
export async function refoldSearch(db: SqlPort, batch: number = REFOLD_BATCH): Promise<number> {
  let rewrote = 0;
  for (;;) {
    const done = await db.transaction(async (tx) => {
      const rows = await tx.all(
        `SELECT r.rid, i.title, f.title AS folded_title, f.body FROM fts_refold r
         LEFT JOIN items i ON i.rid = r.rid LEFT JOIN items_fts f ON f.rowid = r.rid ORDER BY r.rid LIMIT ?`,
        [Math.max(1, batch)],
      );
      for (const r of rows) {
        if (typeof r.title === 'string' && typeof r.body === 'string') {
          const title = normalizeForSearch(r.title);
          const body = normalizeForSearch(r.body);
          if (title !== r.folded_title || body !== r.body) {
            await tx.run('UPDATE items_fts SET title = ?, body = ? WHERE rowid = ?', [title, body, r.rid]);
            rewrote++;
          }
        }
        await tx.run('DELETE FROM fts_refold WHERE rid = ?', [r.rid]);
      }
      return rows.length < Math.max(1, batch);
    });
    if (done) return rewrote;
  }
}
