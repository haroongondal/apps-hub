import type { SqlPort } from './sql.ts';

export type TidyResult = 'already' | 'low-space' | 'tidied';

export interface TidyPorts {
  /** True once a VACUUM has finished on this install. */
  isDone(): boolean | Promise<boolean>;
  markDone(): void | Promise<void>;
  /** Free bytes on the volume that holds library.db. */
  freeBytes(): number;
  /** Called just before VACUUM starts, so the app can say it is tidying. */
  onStart?: () => void;
}

/**
 * One VACUUM per install, after library step 7: it rewrites library.db without the free pages that deletes made before
 * secure_delete was on, so their words leave the disk too. VACUUM can need about twice the file's size, so with less free
 * space than that (or no reading) it does nothing and leaves no marker, and a later start tries again. Never call it from
 * inside a transaction. Writes queued behind it wait until it ends.
 */
export async function tidyOnce(db: SqlPort, ports: TidyPorts): Promise<TidyResult> {
  if (await ports.isDone()) return 'already';
  const row = await db.first('SELECT page_count * page_size AS n FROM pragma_page_count(), pragma_page_size()');
  const size = typeof row?.n === 'number' ? row.n : Number.POSITIVE_INFINITY;
  const free = ports.freeBytes();
  if (!Number.isFinite(free) || free < 2 * size) return 'low-space';
  ports.onStart?.();
  await db.exec('VACUUM');
  await db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  await ports.markDone();
  return 'tidied';
}
