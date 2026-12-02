import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BACKUP_MAX_CHARS, BACKUP_TOO_BIG, backupFileName, listsAgeDays, makeBackup, oldListsNotice, readBackup } from '../backup.ts';
import { validateDownloadSettings } from '../dl-settings.ts';
import { validateSettings } from '../settings.ts';
import { validateYouTube } from '../youtube-settings.ts';

const settings = validateSettings({
  enabled: false,
  blocking: { paused: true, lists: { ai: true, ads: false }, allowlist: [{ kind: 'site', host: 'example.com' }], myFilters: '||tracker.test^\n' },
});
const youtube = validateYouTube({ speed: { setDefault: true, default: 1.5 }, tidy: { hideShorts: true }, theme: { css: 'a{color:red}' } });
const downloads = validateDownloadSettings({ parts: 4, speedLimit: { on: true, kbPerSecond: 500 } });
const now = new Date('2026-11-08T10:00:00Z');

test('a backup reads back as the same settings and YouTube options', () => {
  const back = readBackup(JSON.stringify(makeBackup(settings, youtube, downloads, now)));
  assert.deepEqual(back, { ok: true, settings, youtube, downloads });
  assert.equal(makeBackup(settings, youtube, downloads, now).version, 2);
  assert.equal(downloads.parts, 4);
  assert.equal(makeBackup(settings, youtube, downloads, now).exportedAt, '2026-11-08T10:00:00.000Z');
});

test('each refusal gives its own plain reason, checked in order', () => {
  const reason = (text: string) => {
    const r = readBackup(text);
    return r.ok ? 'ok' : r.reason;
  };
  assert.equal(reason(' '.repeat(BACKUP_MAX_CHARS + 1)), 'This file is too big to be a Sieve backup.');
  assert.equal(reason(' '.repeat(BACKUP_MAX_CHARS + 1)), BACKUP_TOO_BIG);
  assert.equal(reason('hello'), "This file isn't a Sieve backup: it isn't valid JSON.");
  for (const text of ['[]', 'null', '3', '{}', '{"app":"other","version":1}']) assert.equal(reason(text), "This file isn't a Sieve backup.", text);
  assert.equal(reason('{"app":"sieve","version":3}'), 'This backup comes from a newer Sieve. Update Sieve, then import it again.');
  for (const v of ['"1"', '0', 'null', '-1', 'true']) assert.equal(reason(`{"app":"sieve","version":${v}}`), "This file isn't a Sieve backup.", v);
  assert.equal(reason('{"app":"sieve"}'), "This file isn't a Sieve backup.");
});

test('the YouTube tools switch round-trips, and an older file without it reads as on', () => {
  const off = validateYouTube({ on: false });
  const back = readBackup(JSON.stringify(makeBackup(settings, off, downloads, now)));
  assert.equal(back.ok && back.youtube.on, false);
  const old = JSON.parse(JSON.stringify(makeBackup(settings, youtube, downloads, now)));
  delete old.youtube.on;
  const read = readBackup(JSON.stringify(old));
  assert.equal(read.ok && read.youtube.on, true);
});

test('a missing youtube part gives the defaults, and an invalid allowlist entry is dropped', () => {
  const backup = { app: 'sieve', version: 1, settings: { blocking: { allowlist: [{ kind: 'site', host: 'not a host!' }, { kind: 'site', host: 'ok.example' }] } } };
  const r = readBackup(JSON.stringify(backup));
  assert.ok(r.ok);
  assert.deepEqual(r.youtube, validateYouTube(undefined));
  assert.deepEqual(r.settings.blocking.allowlist, [{ kind: 'site', host: 'ok.example' }]);
});

test('the file name uses the local date', () => {
  assert.equal(backupFileName(new Date(2026, 10, 8)), 'sieve-settings-2026-11-08.json');
  assert.equal(backupFileName(new Date(2026, 0, 3, 23, 59)), 'sieve-settings-2026-01-03.json');
});

test('a version 1 file still reads, with no downloads so an import leaves the current ones alone', () => {
  const r = readBackup(JSON.stringify({ app: 'sieve', version: 1, settings: {}, youtube: {} }));
  assert.ok(r.ok);
  assert.equal(r.downloads, null);
});

test('a version 2 file without a downloads part reads as the default downloads settings', () => {
  const r = readBackup('{"app":"sieve","version":2,"settings":{}}');
  assert.ok(r.ok);
  assert.deepEqual(r.downloads, validateDownloadSettings(undefined));
});

test('the lists notice appears after 30 days and counts whole days', () => {
  const at = '2026-11-06T00:00:00.000Z';
  assert.equal(listsAgeDays(at, new Date('2026-11-06T12:00:00Z')), 0);
  assert.equal(listsAgeDays(at, new Date('2026-12-02T00:00:00Z')), 26);
  assert.equal(listsAgeDays('garbage', now), null);
  assert.equal(listsAgeDays(at, new Date('2026-11-01T00:00:00Z')), 0);
  assert.equal(oldListsNotice(at, new Date('2026-12-06T00:00:00Z')), null); // exactly 30 days
  assert.equal(oldListsNotice(at, new Date('2026-12-07T00:00:00Z')), 'Your filter lists are 31 days old. Rebuild Sieve with --refresh to update them.');
  assert.equal(oldListsNotice('garbage', now), null);
});
