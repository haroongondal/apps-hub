import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { keptOldPasswords, labelOldPassword, oldPasswordId } from '../old-password.ts';
import { LIMITS } from '../sync/protocol.ts';

type Row = { vaultKey: string; login: string; old: string };
const file = new URL('../../../../apps/strongroom/modules/strongroom-vault/android/src/test/resources/old-password-ids.json', import.meta.url);
const rows = JSON.parse(readFileSync(file, 'utf8')) as Row[];
const bytes = (hex: string) => Uint8Array.from(Buffer.from(hex, 'hex'));

test('the kept record of a login is found by the id the phone gives it', () => {
  assert.equal(rows.length, 4);
  for (const r of rows) assert.equal(oldPasswordId(bytes(r.vaultKey))(r.login), r.old);
});

test('the id looks like any random record id', () => {
  const id = oldPasswordId(bytes(rows[0]!.vaultKey));
  for (let i = 0; i < 100; i++) {
    const old = id(crypto.randomUUID());
    assert.match(old, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    assert.match(old, LIMITS.idPattern);
  }
});

test('a record is a kept old password only beside its own login', () => {
  const key = bytes(rows[0]!.vaultKey);
  const [a, b] = rows as [Row, Row];
  assert.deepEqual(keptOldPasswords(key, [a.login, a.old, b.login]), new Map([[a.old, a.login]]));
  assert.deepEqual(keptOldPasswords(key, [a.old, b.login]), new Map());
  assert.deepEqual(keptOldPasswords(bytes(rows[2]!.vaultKey), [a.login, a.old]), new Map());
});

test('it is labelled once, whatever it was renamed to', () => {
  assert.equal(labelOldPassword('Example'), 'Example (old password)');
  assert.equal(labelOldPassword('Example (old password)'), 'Example (old password)');
  assert.equal(labelOldPassword(''), '(old password)');
});
