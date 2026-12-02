import test from 'node:test';
import assert from 'node:assert/strict';

import { LibraryError } from '../errors.ts';
import { migrate } from '../migrate.ts';
import { serialPort, type SqlPort } from '../sql.ts';
import { nodeRawSql } from './node-sql.ts';

const open = () => serialPort(nodeRawSql());
const tables = async (db: ReturnType<typeof open>) =>
  (await db.all("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")).map((r) => r.name);

test('a fresh database applies every step and records the version', async () => {
  const db = open();
  const version = await migrate(db, 'a', ['CREATE TABLE a1 (x)', 'CREATE TABLE a2 (x)']);
  assert.equal(version, 2);
  assert.deepEqual(await tables(db), ['a1', 'a2', 'schema_tracks']);
  assert.deepEqual(await db.first("SELECT version FROM schema_tracks WHERE track = 'a'"), { version: 2 });
});

test('running the same steps again changes nothing', async () => {
  const db = open();
  const steps = ['CREATE TABLE a1 (x)']; // would throw if applied twice
  await migrate(db, 'a', steps);
  assert.equal(await migrate(db, 'a', steps), 1);
});

test('only the appended steps run on the next start', async () => {
  const db = open();
  await migrate(db, 'a', ['CREATE TABLE a1 (x)']);
  assert.equal(await migrate(db, 'a', ['CREATE TABLE a1 (x)', 'CREATE TABLE a2 (x)']), 2);
  assert.deepEqual(await tables(db), ['a1', 'a2', 'schema_tracks']);
});

test('tracks keep separate versions', async () => {
  const db = open();
  await migrate(db, 'library', ['CREATE TABLE l1 (x)']);
  await migrate(db, 'scan', ['CREATE TABLE s1 (x)', 'CREATE TABLE s2 (x)']);
  await migrate(db, 'library', ['CREATE TABLE l1 (x)', 'CREATE TABLE l2 (x)']);
  const rows = await db.all('SELECT track, version FROM schema_tracks ORDER BY track');
  assert.deepEqual(rows, [
    { track: 'library', version: 2 },
    { track: 'scan', version: 2 },
  ]);
});

test('a database newer than the code is refused with too_new and left alone', async () => {
  const db = open();
  await migrate(db, 'a', ['CREATE TABLE a1 (x)', 'CREATE TABLE a2 (x)']);
  await assert.rejects(migrate(db, 'a', ['CREATE TABLE a1 (x)']), (e: unknown) => {
    assert.ok(e instanceof LibraryError);
    assert.equal(e.code, 'too_new');
    return true;
  });
  assert.deepEqual(await db.first("SELECT version FROM schema_tracks WHERE track = 'a'"), { version: 2 });
});

test('a failing step rolls the whole run back', async () => {
  const db = open();
  await assert.rejects(migrate(db, 'a', ['CREATE TABLE a1 (x)', 'CREATE TABLE a1 (x)']));
  assert.deepEqual(await tables(db), ['schema_tracks']);
  assert.equal(await db.first("SELECT version FROM schema_tracks WHERE track = 'a'"), null);
});

// Foreign keys are off only inside the migration's one queued job, and a step must not leave a dangling reference.
const parentChild = ['CREATE TABLE p (id TEXT PRIMARY KEY); CREATE TABLE c (pid TEXT NOT NULL REFERENCES p(id) ON DELETE CASCADE)'];

test('a write queued while foreign keys are off runs only after the migration, with them back on', async () => {
  const raw = nodeRawSql();
  let armed = false;
  let write: Promise<void> | null = null;
  // The write arrives at the worst moment: just as the migration switches foreign keys off.
  const db: SqlPort = serialPort({
    ...raw,
    exec: (sql) => {
      if (sql === 'PRAGMA foreign_keys = OFF' && armed && write === null) write = db.run("DELETE FROM p WHERE id = 'x'");
      return raw.exec(sql);
    },
  });
  await migrate(db, 'a', parentChild);
  await db.run("INSERT INTO p (id) VALUES ('x')");
  await db.run("INSERT INTO c (pid) VALUES ('x')");
  armed = true;
  assert.equal(await migrate(db, 'a', [...parentChild, 'CREATE TABLE a2 (x)']), 2);
  assert.ok(write, 'the migration switched foreign keys off');
  await write;
  assert.deepEqual(await db.first('SELECT COUNT(*) AS n FROM c'), { n: 0 }, 'the delete cascaded, so it ran with foreign keys on');
  assert.deepEqual(await db.first('PRAGMA foreign_keys'), { foreign_keys: 1 });
});

test('two opens at once leave foreign keys on and the version written once', async () => {
  const db = open();
  const steps = [...parentChild, 'CREATE TABLE a2 (x)'];
  assert.deepEqual(await Promise.all([migrate(db, 'a', steps), migrate(db, 'a', steps)]), [2, 2]);
  assert.deepEqual(await db.first('PRAGMA foreign_keys'), { foreign_keys: 1 });
  assert.deepEqual(await db.all("SELECT version FROM schema_tracks WHERE track = 'a'"), [{ version: 2 }]);
});

test('a step that leaves a row pointing at nothing rolls back with orphans', async () => {
  const db = open();
  await migrate(db, 'a', parentChild);
  await db.run("INSERT INTO p (id) VALUES ('x')");
  await db.run("INSERT INTO c (pid) VALUES ('x')");
  await assert.rejects(migrate(db, 'a', [...parentChild, "DELETE FROM p WHERE id = 'x'"]), (e: unknown) => {
    assert.ok(e instanceof LibraryError);
    assert.equal(e.code, 'orphans');
    return true;
  });
  assert.deepEqual(await db.first("SELECT version FROM schema_tracks WHERE track = 'a'"), { version: 1 });
  assert.deepEqual(await db.first('SELECT COUNT(*) AS n FROM p'), { n: 1 });
  assert.deepEqual(await db.first('PRAGMA foreign_keys'), { foreign_keys: 1 });
});

test('with nothing to run, foreign keys are never switched off', async () => {
  const raw = nodeRawSql();
  const seen: string[] = [];
  const db = serialPort({ ...raw, exec: (sql) => { seen.push(sql); return raw.exec(sql); } });
  await migrate(db, 'a', ['CREATE TABLE a1 (x)']);
  seen.length = 0;
  await migrate(db, 'a', ['CREATE TABLE a1 (x)']);
  assert.ok(!seen.some((s) => /foreign_keys/.test(s)), seen.join('; '));
});

test('a failure to switch foreign keys back on is logged, and the step error is the one thrown', async () => {
  const raw = nodeRawSql();
  const db = serialPort({ ...raw, exec: (sql) => { if (sql === 'PRAGMA foreign_keys = ON') throw new Error('restore failed'); return raw.exec(sql); } });
  const warn = console.warn;
  const warned: unknown[] = [];
  console.warn = (...args: unknown[]) => void warned.push(args[0]);
  try {
    await assert.rejects(migrate(db, 'a', ['SELECT * FROM no_such_table']), /no such table/);
  } finally {
    console.warn = warn;
  }
  assert.equal(warned.length, 1);
});
