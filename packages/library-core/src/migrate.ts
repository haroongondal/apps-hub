import { LibraryError } from './errors.ts';
import type { SqlPort } from './sql.ts';

/**
 * Applies `steps[version..]` of one track in one transaction and returns the new version
 * (the number of steps applied). A step is one SQL string run with `exec`; steps are
 * append-only. A database newer than the code throws `too_new` before anything runs.
 *
 * Foreign keys are off while steps run (SQLite's procedure for changing a schema; the pragma does nothing inside a
 * transaction): a step that rebuilds a table drops it, and with them on that DROP deletes every row of every other
 * track's table that cascades from it (library step 2 emptied 1.3.2's scan_pages). The switch off, the transaction and
 * the switch back on are one queued job, so no other write runs while they are off; `foreign_key_check` before COMMIT
 * rolls back a step that would leave a row pointing at nothing. With no step to run nothing is switched.
 */
export async function migrate(db: SqlPort, track: string, steps: readonly string[]): Promise<number> {
  await db.exec('CREATE TABLE IF NOT EXISTS schema_tracks (track TEXT PRIMARY KEY, version INTEGER NOT NULL)');
  return db.exclusive(async (c) => {
    const row = await c.first('SELECT version FROM schema_tracks WHERE track = ?', [track]);
    const version = typeof row?.version === 'number' ? row.version : 0;
    if (version > steps.length) {
      throw new LibraryError('too_new', `Track "${track}" is at version ${version}, this code knows ${steps.length}`);
    }
    if (version === steps.length) return steps.length;
    const fk = (await c.first('PRAGMA foreign_keys'))?.foreign_keys === 1;
    if (fk) await c.exec('PRAGMA foreign_keys = OFF');
    try {
      await c.exec('BEGIN IMMEDIATE');
      try {
        for (const step of steps.slice(version)) await c.exec(step);
        await c.run(
          'INSERT INTO schema_tracks (track, version) VALUES (?, ?) ON CONFLICT(track) DO UPDATE SET version = excluded.version',
          [track, steps.length],
        );
        const orphans = await c.all('PRAGMA foreign_key_check');
        if (orphans.length > 0) {
          throw new LibraryError('orphans', `Track "${track}" step left ${orphans.length} rows pointing at nothing in ${orphans[0].table}`);
        }
        await c.exec('COMMIT');
      } catch (error) {
        try {
          await c.exec('ROLLBACK');
        } catch {
          // the original error is the one worth reporting
        }
        throw error;
      }
    } finally {
      if (fk) {
        try {
          await c.exec('PRAGMA foreign_keys = ON');
        } catch (error) {
          console.warn('Could not switch foreign keys back on after a migration', error); // the step's own error, if any, is the one thrown
        }
      }
    }
    return steps.length;
  });
}
