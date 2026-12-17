// expo-sqlite's async API over node:sqlite, for tests: the database is the one the test put on globalThis.
import type { DatabaseSync } from 'node:sqlite';

type Bind = string | number | null;
const db = (): DatabaseSync => (globalThis as { fakeExpoDb?: DatabaseSync }).fakeExpoDb!;
const plain = (row: unknown) => (row === undefined ? null : { ...(row as object) });

export async function openDatabaseAsync(_name: string) {
  const d = db();
  return {
    execAsync: async (sql: string) => void d.exec(sql),
    runAsync: async (sql: string, params: Bind[] = []) => {
      const r = d.prepare(sql).run(...params);
      return { lastInsertRowId: Number(r.lastInsertRowid), changes: Number(r.changes) };
    },
    getFirstAsync: async (sql: string, params: Bind[] = []) => plain(d.prepare(sql).get(...params)),
    getAllAsync: async (sql: string, params: Bind[] = []) => d.prepare(sql).all(...params).map(plain),
    withTransactionAsync: async (fn: () => Promise<void>) => {
      d.exec('BEGIN');
      try {
        await fn();
        d.exec('COMMIT');
      } catch (e) {
        d.exec('ROLLBACK');
        throw e;
      }
    },
  };
}
