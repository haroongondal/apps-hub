import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const migration = readFileSync(new URL('../../migrations/0001_init.sql', import.meta.url), 'utf8');
const escrowMigration = readFileSync(new URL('../../migrations/0002_escrow.sql', import.meta.url), 'utf8');

function fresh() {
  const db = new DatabaseSync(':memory:');
  db.exec(migration);
  return db;
}

function freshWithEscrow() {
  const db = fresh();
  db.exec(escrowMigration);
  return db;
}

const plain = (rows: unknown[]) => rows.map((r) => ({ ...(r as object) }));

test('migrationCreatesTheTablesTheRevIndexAndTheSeeds', () => {
  const db = fresh();
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all();
  assert.deepEqual(plain(tables), [{ name: 'account' }, { name: 'auth_state' }, { name: 'meta' }, { name: 'records' }]);
  const index = db.prepare("SELECT tbl_name, sql FROM sqlite_master WHERE type = 'index' AND sql IS NOT NULL").all() as { tbl_name: string; sql: string }[];
  assert.equal(index.length, 1);
  assert.equal(index[0].tbl_name, 'records');
  assert.match(String(index[0].sql), /\(rev\)/);
  assert.deepEqual(plain(db.prepare('SELECT k, v FROM meta').all()), [{ k: 'next_rev', v: '1' }]);
  assert.deepEqual(plain(db.prepare('SELECT id, failures FROM auth_state').all()), [{ id: 1, failures: 0 }]);
  assert.deepEqual(plain(db.prepare('SELECT * FROM account').all()), []);
});

test('accountAndAuthStateHoldOneRowOnly', () => {
  const db = fresh();
  db.exec("INSERT INTO account (id, header, header_rev) VALUES (1, '{}', 1)");
  assert.throws(() => db.exec("INSERT INTO account (id, header, header_rev) VALUES (2, '{}', 1)"), /CHECK constraint failed/);
  assert.throws(() => db.exec('INSERT INTO auth_state (id, failures) VALUES (2, 0)'), /CHECK constraint failed/);
});

test('recordRevAndCiphertextAreRequired', () => {
  const db = fresh();
  assert.throws(() => db.exec("INSERT INTO records (id, rev, ciphertext, updated_at) VALUES ('a', NULL, 'x', 1)"), /NOT NULL/);
  assert.throws(() => db.exec("INSERT INTO records (id, rev, ciphertext, updated_at) VALUES ('a', 1, NULL, 1)"), /NOT NULL/);
  db.exec("INSERT INTO records (id, rev, ciphertext, updated_at) VALUES ('a', 1, 'x', 1)");
  assert.throws(() => db.exec("INSERT INTO records (id, rev, ciphertext, updated_at) VALUES ('a', 2, 'y', 1)"), /UNIQUE/);
});

test('escrowMigrationAddsEscrowAndLostRequestHoldingOneRowEach', () => {
  const db = freshWithEscrow();
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all();
  assert.deepEqual(plain(tables), [{ name: 'account' }, { name: 'auth_state' }, { name: 'escrow' }, { name: 'lost_request' }, { name: 'meta' }, { name: 'records' }]);

  db.exec("INSERT INTO escrow (id, email, blob, created_at) VALUES (1, 'a@example.com', 'blob', 1)");
  assert.throws(() => db.exec("INSERT INTO escrow (id, email, blob, created_at) VALUES (2, 'b@example.com', 'blob', 1)"), /CHECK constraint failed/);

  db.exec("INSERT INTO lost_request (id, claim_hash, confirm_hash, requested_at) VALUES (1, 'c', 'd', 1)");
  assert.throws(() => db.exec("INSERT INTO lost_request (id, claim_hash, confirm_hash, requested_at) VALUES (2, 'c', 'd', 1)"), /CHECK constraint failed/);
  assert.deepEqual(plain(db.prepare('SELECT release_at AS releaseAt, cancelled FROM lost_request').all()), [{ releaseAt: null, cancelled: 0 }]);
});

test('signinMigrationOnlyAddsSigninWithOneRowAndSigninRequestWithOneRowPerClaim', () => {
  const db = freshWithEscrow();
  const before = plain(db.prepare("SELECT name, sql FROM sqlite_master ORDER BY name").all());
  db.exec(readFileSync(new URL('../../migrations/0003_signin.sql', import.meta.url), 'utf8'));
  const after = plain(db.prepare("SELECT name, sql FROM sqlite_master ORDER BY name").all());
  assert.deepEqual(after.filter((t) => !before.some((b) => JSON.stringify(b) === JSON.stringify(t))).map((t: any) => t.name), [
    'signin',
    'signin_request',
    'sqlite_autoindex_signin_request_1',
    'sqlite_autoindex_signin_request_2',
    'sqlite_autoindex_signin_request_3',
  ]);

  db.exec("INSERT INTO signin (id, blob, created_at) VALUES (1, 'blob', 1)");
  assert.throws(() => db.exec("INSERT INTO signin (id, blob, created_at) VALUES (2, 'blob', 1)"), /CHECK constraint failed/);
  db.exec("INSERT INTO signin_request (id, claim_hash, approve_hash, deny_hash, requested_at) VALUES (1, 'c', 'a', 'd', 1)");
  for (const dup of ["'c', 'a2', 'd2'", "'c2', 'a', 'd2'", "'c2', 'a2', 'd'"])
    assert.throws(() => db.exec(`INSERT INTO signin_request (claim_hash, approve_hash, deny_hash, requested_at) VALUES (${dup}, 1)`), /UNIQUE constraint failed/);
  db.exec("INSERT INTO signin_request (claim_hash, approve_hash, deny_hash, requested_at) VALUES ('c2', 'a2', 'd2', 1)");
  assert.deepEqual(plain(db.prepare('SELECT approved_at AS approvedAt, cancelled FROM signin_request').all()), [{ approvedAt: null, cancelled: 0 }, { approvedAt: null, cancelled: 0 }]);
});

test('theLocalPhoneProofServerAppliesEveryMigrationToANewDatabase', () => {
  // With only 0001 its escrow, lost-access and sign-in routes answered 500 on a fresh vault.db.
  const src = readFileSync(new URL('../local-https.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /migrations\/0001_init\.sql/);
  assert.match(src, /new URL\('\.\.\/migrations\/', import\.meta\.url\)/);
  assert.match(src, /readdirSync\(dir\)/);
});

test('lostRequestsMigrationKeepsTheOldRowAndAllowsSeveralWithUniqueClaimsAndLinks', () => {
  const db = freshWithEscrow();
  db.exec(readFileSync(new URL('../../migrations/0003_signin.sql', import.meta.url), 'utf8'));
  db.exec("INSERT INTO lost_request (id, claim_hash, confirm_hash, requested_at, release_at) VALUES (1, 'c1', 'd1', 5, 9)");
  db.exec(readFileSync(new URL('../../migrations/0004_lost_requests.sql', import.meta.url), 'utf8'));
  assert.deepEqual(plain(db.prepare('SELECT id, claim_hash, confirm_hash, requested_at, release_at, cancelled FROM lost_request').all()), [
    { id: 1, claim_hash: 'c1', confirm_hash: 'd1', requested_at: 5, release_at: 9, cancelled: 0 },
  ]);
  db.exec("INSERT INTO lost_request (claim_hash, confirm_hash, requested_at) VALUES ('c2', 'd2', 6)");
  assert.throws(() => db.exec("INSERT INTO lost_request (claim_hash, confirm_hash, requested_at) VALUES ('c2', 'd3', 7)"), /UNIQUE/);
  assert.throws(() => db.exec("INSERT INTO lost_request (claim_hash, confirm_hash, requested_at) VALUES ('c3', 'd2', 7)"), /UNIQUE/);
  db.exec("INSERT INTO lost_source (source, last_at) VALUES ('h', 1)");
  assert.throws(() => db.exec("INSERT INTO lost_source (source, last_at) VALUES ('h', 2)"), /UNIQUE|PRIMARY KEY/);
  assert.equal(plain(db.prepare('SELECT * FROM lost_request').all()).length, 2);
});
