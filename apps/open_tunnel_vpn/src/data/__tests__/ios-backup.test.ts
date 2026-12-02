import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// On iOS, Documents/ and an App Group container go to iCloud and computer backups unless a file or folder is marked
// isExcludedFromBackup. opentunnel.sqlite3 (expo-sqlite puts it in Documents/SQLite) holds the WireGuard configs the owner
// added, PrivateKey included, and the App Group preferences plist holds the active hand-off (configText). The Swift is not
// compiled here (no Xcode), so this reads it.

const swift = readFileSync(join(import.meta.dirname, '..', '..', '..', 'modules', 'open-tunnel-native', 'ios', 'OpenTunnelNativeModule.swift'), 'utf8');
const body = swift.match(/enum BackupExclusion \{([\s\S]*?)\n\}/)?.[1] ?? '';

test('the database folder, the database, its -wal and -shm are kept out of backup', () => {
  assert.ok(body, 'BackupExclusion is missing');
  assert.match(body, /for: \.documentDirectory/);
  assert.match(body, /appendingPathComponent\("SQLite", isDirectory: true\)/);
  assert.match(body, /createDirectory\(at: sqlite, withIntermediateDirectories: true/); // so a file made later is inside an excluded folder
  assert.match(body, /\["opentunnel\.sqlite3", "opentunnel\.sqlite3-wal", "opentunnel\.sqlite3-shm"\]/);
  assert.match(body, /isExcludedFromBackup = true/);
  assert.match(body, /setResourceValues\(values\)/);
});

test('the App Group preferences that hold the WireGuard hand-off are kept out of backup', () => {
  assert.match(body, /containerURL\(forSecurityApplicationGroupIdentifier: TunnelContracts\.appGroupSuite\)/);
  assert.match(body, /appendingPathComponent\("Library\/Preferences", isDirectory: true\)/);
  assert.match(body, /"\\\(TunnelContracts\.appGroupSuite\)\.plist"/);
});

test('it runs on every start and again whenever a config is handed off', () => {
  assert.match(swift, /OnCreate \{\s*BackupExclusion\.apply\(\)/);
  assert.match(swift, /if let failure = SharedPayload\.writeActiveConfig\(TunnelHandoff\(config\)\) \{[\s\S]*?\n    \}\n    BackupExclusion\.apply\(\)/);
});

test('the JS opens the database by the name the exclusion lists', () => {
  const open = readFileSync(join(import.meta.dirname, '..', 'open-database.ts'), 'utf8');
  assert.match(open, /databaseName = 'opentunnel\.sqlite3'/);
});
