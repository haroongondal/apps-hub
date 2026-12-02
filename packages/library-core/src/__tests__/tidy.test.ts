import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Library } from '../library.ts';
import { migrate } from '../migrate.ts';
import { LIBRARY_STEPS } from '../schema.ts';
import { serialPort } from '../sql.ts';
import { tidyOnce } from '../tidy.ts';
import { nodeRawSql } from './node-sql.ts';

// Library step 7 and PRAGMA secure_delete stop new deletes from leaving text behind, but the free pages that deletes made
// before the update still hold it. One VACUUM, once, rewrites the file without them.

const SECRET = 'quokkasecretword';

/** A library.db as the last build left it: step 6, no secure_delete, an item deleted with its words still in free pages. */
async function oldLibrary() {
  const dir = mkdtempSync(join(tmpdir(), 'library-tidy-'));
  const path = join(dir, 'library.db');
  const raw = nodeRawSql(path);
  raw.exec('PRAGMA journal_mode = WAL');
  const port = serialPort(raw);
  await migrate(port, 'library', LIBRARY_STEPS.slice(0, 6));
  for (let i = 1; i <= 40; i++) {
    raw.run("INSERT INTO items (rid, id, kind, title, created_at, updated_at) VALUES (?, ?, 'note', ?, 1, 1)", [i, i.toString(36).padStart(16, '0'), `Note ${i}`]);
    raw.run('INSERT INTO items_fts (rowid, title, body) VALUES (?, ?, ?)', [i, `note ${i}`, `${SECRET} ${'filler '.repeat(200)}`]);
  }
  raw.exec('DELETE FROM items');
  raw.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  const onDisk = () => [path, `${path}-wal`].filter((p) => existsSync(p)).map((p) => readFileSync(p).toString('latin1')).join('\n');
  let t = 1_000;
  let n = 100;
  const lib = await Library.open(port, { now: () => ++t, newId: () => (++n).toString(36).padStart(16, '0') });
  let marked = false;
  const ports = (freeBytes: number) => ({ isDone: () => marked, markDone: () => { marked = true; }, freeBytes: () => freeBytes });
  return { lib, onDisk, ports, marked: () => marked, done: () => { raw.close(); rmSync(dir, { recursive: true, force: true }); } };
}

test('words deleted before the update are still on disk until the one VACUUM, and gone after it', async () => {
  const { lib, onDisk, ports, marked, done } = await oldLibrary();
  try {
    assert.match(onDisk(), new RegExp(SECRET));
    let started = 0;
    assert.equal(await tidyOnce(lib.db, { ...ports(1e12), onStart: () => started++ }), 'tidied');
    assert.equal(started, 1);
    assert.equal(marked(), true);
    assert.doesNotMatch(onDisk(), new RegExp(SECRET));
    assert.equal(await tidyOnce(lib.db, { ...ports(1e12), onStart: () => started++ }), 'already');
    assert.equal(started, 1);
  } finally {
    done();
  }
});

test('with less free space than twice the database it waits for a later start, and then tidies', async () => {
  const { lib, onDisk, ports, marked, done } = await oldLibrary();
  try {
    const size = (await lib.db.first('SELECT page_count * page_size AS n FROM pragma_page_count(), pragma_page_size()'))!.n as number;
    assert.equal(await tidyOnce(lib.db, ports(2 * size - 1)), 'low-space');
    assert.equal(marked(), false);
    assert.match(onDisk(), new RegExp(SECRET));
    assert.equal(await tidyOnce(lib.db, ports(2 * size)), 'tidied');
    assert.doesNotMatch(onDisk(), new RegExp(SECRET));
  } finally {
    done();
  }
});

test('a free-space reading that is not a number never runs VACUUM', async () => {
  const { lib, ports, marked, done } = await oldLibrary();
  try {
    assert.equal(await tidyOnce(lib.db, ports(Number.NaN)), 'low-space');
    assert.equal(marked(), false);
  } finally {
    done();
  }
});
