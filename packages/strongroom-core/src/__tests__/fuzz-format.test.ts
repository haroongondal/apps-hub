// Seeded fuzzing of the vault format from the shared vectors: a mutated header, wrap, record, escrow or sign-in blob is refused
// cleanly (null, never an exception) and never opens to partial plaintext.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { open, utf8 } from '../crypto.ts';
import { decodeEntry, encodeEntry } from '../entry.ts';
import { openEscrow, openSignin } from '../escrow.ts';
import { headerFromJson, headerToJson, openEntry, openPasswordWrap, unlockWithRecovery } from '../format.ts';
import { junk, mutate, mutateBytes, rng, timed } from './fuzz.ts';
import { hex, vectors } from './vectors.ts';

const headerJson = JSON.stringify(vectors.header);
const vaultKey = hex(vectors.vaultKey);
const record = vectors.records[0];
const sealed = hex(record.sealed);
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

test('header fuzz: mutated header JSON is read or refused, never thrown, and what reads writes back the same', () => {
  const r = rng(0x5eed0030);
  const others = [headerJson, JSON.stringify(vectors.accountKey.header), '{"version":1.0}', '[[[[[[]]]]]]', '1e999', '"\\ud800"', 'null'];
  let read = 0;
  for (let i = 0; i < 4000; i++) {
    let text = r.pick(others.slice(0, 2));
    const steps = 1 + r.int(3);
    for (let s = 0; s < steps; s++) text = mutate(r, text, r.pick(others));
    const h = timed(1000, () => text, () => headerFromJson(text));
    if (h === null) continue;
    read++;
    assert.equal(h.version, 1);
    assert.equal(h.salt.length, 16);
    assert.deepEqual(headerFromJson(headerToJson(h)), h, text);
  }
  assert.ok(read > 50, `only ${read} read`);
});

test('every mutation of a sealed record, or a key one bit off, opens to nothing', async () => {
  const r = rng(0x5eed0031);
  assert.ok(await openEntry(vaultKey, record.id, sealed));
  for (let i = 0; i < 1500; i++) {
    const bad = mutateBytes(r, sealed);
    if (same(bad, sealed)) continue;
    assert.equal(await openEntry(vaultKey, record.id, bad), null);
    assert.equal(await open(vaultKey, bad, utf8(record.aad)), null);
  }
  for (let bit = 0; bit < 256; bit += 7) {
    const key = Uint8Array.from(vaultKey);
    key[bit >> 3]! ^= 1 << (bit & 7);
    assert.equal(await openEntry(key, record.id, sealed), null);
  }
  assert.equal(await openEntry(vaultKey, `${record.id.slice(0, -1)}2`, sealed), null);
});

test('every mutation of the recovery or password wrap opens to nothing', async () => {
  const r = rng(0x5eed0032);
  const h = headerFromJson(headerJson)!;
  const recovery = hex(vectors.recovery.key);
  const wrapKey = hex(vectors.password.wrapKey);
  assert.deepEqual(await unlockWithRecovery(h, recovery), vaultKey);
  assert.deepEqual(await openPasswordWrap(h, wrapKey), vaultKey);
  for (let i = 0; i < 1000; i++) {
    const rw = mutateBytes(r, h.recoveryWrap);
    if (!same(rw, h.recoveryWrap)) assert.equal(await unlockWithRecovery({ ...h, recoveryWrap: rw }, recovery), null);
    const pw = mutateBytes(r, h.passwordWrap);
    if (!same(pw, h.passwordWrap)) assert.equal(await openPasswordWrap({ ...h, passwordWrap: pw }, wrapKey), null);
    const key = mutateBytes(r, recovery);
    if (!same(key, recovery)) assert.equal(await unlockWithRecovery(h, key), null);
  }
});

test('every mutation of an escrow or sign-in blob opens to nothing', async () => {
  const r = rng(0x5eed0033);
  const { escrow, signin } = vectors;
  const escrowBlob = hex(escrow.blob);
  const signinBlob = hex(signin.blob);
  assert.ok(await openEscrow(hex(escrow.code), escrowBlob));
  assert.ok(await openSignin(hex(signin.code), signinBlob));
  for (let i = 0; i < 1000; i++) {
    const e = mutateBytes(r, escrowBlob);
    if (!same(e, escrowBlob)) assert.equal(await openEscrow(hex(escrow.code), e), null);
    const s = mutateBytes(r, signinBlob);
    if (!same(s, signinBlob)) assert.equal(await openSignin(hex(signin.code), s), null);
  }
});

test('entry fuzz: mutated entry JSON decodes or is null, never throws, and what decodes encodes back the same', async () => {
  const r = rng(0x5eed0034);
  const plain = new TextDecoder().decode((await open(vaultKey, sealed, utf8(record.aad)))!);
  const samples = [
    plain,
    encodeEntry({ type: 'card', name: 'C', holder: 'H', number: '4111', expMonth: 1, expYear: 2030, cvc: '123', note: '', updatedAt: 1 }),
    encodeEntry({ type: 'pass', name: 'P', code: 'code', format: 'qr', note: '', expiresOn: '2030-02-28', updatedAt: 1 }),
    encodeEntry({ type: 'login', name: 'L', username: 'u', password: 'p', sites: [], apps: [], note: '', totp: `otpauth://totp/A:b?secret=${'C'.repeat(32)}`, updatedAt: 1 }),
  ];
  for (let i = 0; i < 4000; i++) {
    let text = r.pick(samples);
    const steps = 1 + r.int(3);
    for (let s = 0; s < steps; s++) text = mutate(r, text, r.chance(0.8) ? r.pick(samples) : junk(r, 6));
    const e = timed(1000, () => text, () => decodeEntry(text));
    if (e !== null) assert.deepEqual(decodeEntry(encodeEntry(e)), e, text);
  }
});
