import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { EmailRecoveryStatus, ServerCopyCheck, SyncStatus } from 'strongroom-vault';
import { STALE_AFTER_MS, ago, checkLines, countsLine, emailLine, hasServerCopy, keyLine, proveResult, serverCopyResult, syncLine } from '../recovery-check.ts';

const NOW = 1_800_000_000_000;
const sync = (patch: Partial<SyncStatus> = {}): SyncStatus => ({ state: 'idle', lastSyncAt: NOW - 3 * 3_600_000, blocked: 0, quarantined: 0, available: true, ...patch });
const email = (patch: Partial<EmailRecoveryStatus> = {}): EmailRecoveryStatus => ({
  available: true, checked: true, enrolled: false, waitingForCode: false, pendingRecovery: null, wasTurnedOff: false, keyUnseen: false, ...patch,
});
const counts = (logins: number, cards = 0, notes = 0, passes = 0) => ({ logins, cards, notes, passes });
const copy = (patch: Partial<ServerCopyCheck> = {}): ServerCopyCheck => ({
  opens: true, server: counts(212, 14), local: counts(212, 14), unreadable: 0, sameHeader: true, ...patch,
});

test('ages read in plain words and round down', () => {
  assert.equal(ago(0), 'just now');
  assert.equal(ago(59_999), 'just now');
  assert.equal(ago(60_000), '1 minute ago');
  assert.equal(ago(59 * 60_000), '59 minutes ago');
  assert.equal(ago(3_600_000), '1 hour ago');
  assert.equal(ago(47 * 3_600_000), '1 day ago');
  assert.equal(ago(10 * 86_400_000), '10 days ago');
});

test('sync off says plainly that the vault is only on this phone', () => {
  const off = syncLine(sync({ state: 'off', lastSyncAt: null }), NOW);
  assert.equal(off.title, 'Sync is off');
  assert.equal(off.tone, 'danger');
  assert.match(off.subtitle, /only on this phone, so a new phone can't get it back/);
  assert.equal(syncLine(sync({ state: 'off', available: false }), NOW).title, "Sync isn't available in this build");
  assert.equal(syncLine(sync({ state: 'pendingSetup' }), NOW).tone, 'danger');
  assert.equal(syncLine(sync({ state: 'needsSignIn' }), NOW).title, 'Sync needs you to sign in');
});

test('the last sync time is shown, and an old or failed one warns', () => {
  const fresh = syncLine(sync(), NOW);
  assert.deepEqual([fresh.title, fresh.tone], ['Last synced 3 hours ago', 'ok']);
  const stale = syncLine(sync({ lastSyncAt: NOW - STALE_AFTER_MS }), NOW);
  assert.deepEqual([stale.title, stale.tone], ['Last synced 7 days ago', 'warn']);
  const failed = syncLine(sync({ state: 'error' }), NOW);
  assert.deepEqual([failed.title, failed.tone], ['Last synced 3 hours ago', 'warn']);
  assert.equal(syncLine(sync({ lastSyncAt: null }), NOW).title, 'Not synced yet');
  assert.equal(syncLine(sync({ lastSyncAt: NOW + 5_000 }), NOW).title, 'Last synced just now'); // a clock that moved back never shows a future time
});

test('only a phone with a server copy offers the check', () => {
  assert.equal(hasServerCopy(sync()), true);
  assert.equal(hasServerCopy(sync({ state: 'error' })), true);
  for (const state of ['off', 'pendingSetup', 'needsSignIn'] as const) assert.equal(hasServerCopy(sync({ state })), false);
  assert.equal(hasServerCopy(sync({ available: false })), false);
});

test('email recovery on, off, unfinished or unknown', () => {
  assert.deepEqual([emailLine(email({ enrolled: true })).title, emailLine(email({ enrolled: true })).tone], ['Email recovery is on', 'ok']);
  assert.equal(emailLine(email()).title, 'Email recovery is off');
  assert.equal(emailLine(email({ waitingForCode: true })).title, "Email recovery isn't finished");
  assert.equal(emailLine(email({ enrolled: true, pendingRecovery: { releaseAt: null } })).tone, 'danger');
  assert.equal(emailLine(email({ checked: false, enrolled: true })).tone, 'warn');
  assert.equal(emailLine(null).tone, 'warn');
  assert.equal(emailLine(email({ available: false, checked: false })).title, "Email recovery isn't available in this build");
});

test('an unsaved new recovery key is the loudest line, even when the server could not be reached', () => {
  assert.equal(keyLine(email({ keyUnseen: true, checked: false })).tone, 'danger');
  assert.equal(keyLine(email()).tone, 'neutral');
  assert.equal(keyLine(null).title, 'Recovery key');
  assert.deepEqual(checkLines(sync(), email(), NOW).map((l) => l.key), ['sync', 'email', 'key']);
});

test('the counts line names each kind once, logins always', () => {
  assert.equal(countsLine(copy({ local: counts(214, 14) })), 'Server copy opens: 212 logins, 14 cards; this phone: 214, 14.');
  assert.equal(countsLine(copy({ server: counts(1), local: counts(1) })), 'Server copy opens: 1 login; this phone: 1.');
  assert.equal(countsLine(copy({ server: counts(0, 0, 1, 0), local: counts(2, 0, 1, 1) })), 'Server copy opens: 0 logins, 1 note, 0 passes; this phone: 2, 1, 1.');
});

test('a matching copy is good news', () => {
  const r = serverCopyResult(copy());
  assert.equal(r.tone, 'ok');
  assert.deepEqual(r.lines, ['Server copy opens: 212 logins, 14 cards; this phone: 212, 14.', 'They match. A new phone that signs in gets everything this phone has.']);
});

test('differences, other settings and unreadable rows each get a line', () => {
  const r = serverCopyResult(copy({ local: counts(214, 14), sameHeader: false, unreadable: 1 }));
  assert.equal(r.tone, 'warn');
  assert.equal(r.lines.length, 4);
  assert.match(r.lines[1], /The counts differ/);
  assert.match(r.lines[2], /different vault settings/);
  assert.equal(r.lines[3], "1 item on the server copy didn't open with this phone's keys.");
  assert.equal(serverCopyResult(copy({ unreadable: 2 })).tone, 'warn');
});

test('a copy that opens nothing, or holds nothing, says so', () => {
  const other = serverCopyResult(copy({ opens: false, server: counts(0), unreadable: 5 }));
  assert.equal(other.tone, 'danger');
  assert.equal(other.lines[0], 'None of its 5 items opened, so it may hold a different vault.');
  assert.equal(serverCopyResult(copy({ opens: false, server: counts(0), local: counts(3) })).title, 'The server copy is empty');
  assert.equal(serverCopyResult(copy({ opens: false, server: counts(0), local: counts(0) })).tone, 'ok');
});

test('proving the recovery key answers yes or no and never repeats the key', () => {
  assert.equal(proveResult(true).tone, 'ok');
  assert.equal(proveResult(false).tone, 'danger');
  assert.equal(proveResult(false).title, "That recovery key doesn't open this vault");
});
