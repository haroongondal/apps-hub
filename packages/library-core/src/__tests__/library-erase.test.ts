import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Library } from '../library.ts';
import { serialPort } from '../sql.ts';
import { nodeRawSql } from './node-sql.ts';

// What survives a delete. library.db is plain SQLite (expo-sqlite, no SQLITE_SECURE_DELETE) in WAL mode, and it holds copies
// of the owner's Inflow messages, pinned clips and Deputy runs. Turning a Nexus switch off, or deleting an item, has to take the
// words off the disk too: not only out of the rows, but out of free pages, the FTS5 index segments and the -wal file.

const SECRET = 'zanzibarquokka';

async function openFileLibrary() {
  const dir = mkdtempSync(join(tmpdir(), 'library-erase-'));
  const path = join(dir, 'library.db');
  const raw = nodeRawSql(path);
  raw.exec('PRAGMA journal_mode = WAL'); // as open-library.ts does
  let t = 1_000;
  let n = 0;
  const lib = await Library.open(serialPort(raw), { now: () => ++t, newId: () => (++n).toString(36).padStart(16, '0') });
  const onDisk = () => {
    const parts = [path, `${path}-wal`].filter((p) => existsSync(p)).map((p) => readFileSync(p).toString('latin1'));
    return parts.join('\n');
  };
  return { lib, raw, onDisk, done: () => { raw.close(); rmSync(dir, { recursive: true, force: true }); } };
}

const msg = (sourceId: number, body: string) => ({ app: 'inflow' as const, sourceId, sourceAt: 1_700_000_000_000, title: `Message ${sourceId}`, body });

test('turning a source off leaves none of its words in the database file or the -wal file', async () => {
  const { lib, onDisk, done } = await openFileLibrary();
  try {
    for (let id = 1; id <= 5; id++) await lib.putSourceItem(msg(id, `pay ${SECRET} the rent ${id}`));
    await lib.createItem({ kind: 'note', title: 'My own note', body: 'the owner keeps this' });
    assert.match(onDisk(), new RegExp(SECRET));
    assert.equal(await lib.deleteAllFromSource('inflow'), 5);
    assert.deepEqual(await lib.search('rent'), []);
    assert.doesNotMatch(onDisk(), new RegExp(SECRET));
    assert.match(onDisk(), /the owner keeps this/);
  } finally {
    done();
  }
});

test('deleting one item takes its body off the disk', async () => {
  const { lib, onDisk, done } = await openFileLibrary();
  try {
    const item = await lib.createItem({ kind: 'note', title: 'Scan of my passport', body: `number ${SECRET}` });
    await lib.createItem({ kind: 'note', title: 'Shopping', body: 'milk and eggs' });
    await lib.deleteItem(item.id);
    assert.doesNotMatch(onDisk(), new RegExp(SECRET));
    assert.doesNotMatch(onDisk(), /Scan of my passport/);
  } finally {
    done();
  }
});

test('one source item deleted, and a source item rewritten, keep no old words in the search index', async () => {
  const { lib, raw, done } = await openFileLibrary();
  try {
    await lib.putSourceItem(msg(1, `first ${SECRET}`));
    await lib.putSourceItem(msg(2, 'second plainword'));
    await lib.putSourceItem(msg(2, 'second changedword'));
    assert.equal(await lib.deleteSourceItem('inflow', 1), true);
    const blobs = (raw.all('SELECT block FROM items_fts_data', []) as { block: Uint8Array | number | null }[])
      .map((r) => (r.block instanceof Uint8Array ? Buffer.from(r.block).toString('latin1') : ''))
      .join('\n');
    assert.doesNotMatch(blobs, new RegExp(SECRET));
    assert.doesNotMatch(blobs, /plainword/);
    assert.match(blobs, /changedword/);
  } finally {
    done();
  }
});

test('a read that is open at the time does not fail the delete, and the words still leave the disk', async () => {
  const { lib, raw, onDisk, done } = await openFileLibrary();
  try {
    const item = await lib.createItem({ kind: 'note', title: 'Passport', body: `number ${SECRET}` });
    let reading = true;
    const exec = raw.exec.bind(raw);
    // What SQLite answers to a checkpoint while a statement of the same connection is still being read.
    raw.exec = (sql) => {
      if (reading && sql.includes('wal_checkpoint')) throw new Error('database table is locked');
      return exec(sql);
    };
    await lib.deleteItem(item.id);
    assert.deepEqual(await lib.allIds(), new Set());
    assert.match(onDisk(), new RegExp(SECRET)); // not yet: the read is still open
    reading = false;
    for (let i = 0; i < 100 && onDisk().includes(SECRET); i++) await new Promise((r) => setTimeout(r, 20));
    assert.doesNotMatch(onDisk(), new RegExp(SECRET));
  } finally {
    done();
  }
});

test('words a delete could not clear before the app closed leave the disk at the next start', async () => {
  const { lib, raw, onDisk, done } = await openFileLibrary();
  try {
    const item = await lib.createItem({ kind: 'note', title: 'Passport', body: `number ${SECRET}` });
    const exec = raw.exec.bind(raw);
    raw.exec = (sql) => {
      if (sql.includes('wal_checkpoint')) throw new Error('database table is locked');
      return exec(sql);
    };
    await lib.deleteItem(item.id);
    // The first Library never gets through, as if the app was closed; the next start has its own, working connection.
    await Library.open(serialPort({ ...raw, exec }), { now: () => 1, newId: () => 'x' });
    assert.doesNotMatch(onDisk(), new RegExp(SECRET));
  } finally {
    done();
  }
});
