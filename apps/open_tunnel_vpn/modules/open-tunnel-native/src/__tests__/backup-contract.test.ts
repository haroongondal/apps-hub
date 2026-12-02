/** B2 sealed settings file contract: the adapter against a stand-in; Kotlin and Swift checked as source text. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { OPEN_TUNNEL_ERROR_CODES, OpenTunnelError, bindBackup, createBackupBinding, type BackupNativeApi } from '../index.ts';

const NATIVE_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const KOTLIN_ROOT = join(NATIVE_ROOT, 'android/src/main/java/expo/modules/opentunnelnative');
const kotlinModule = readFileSync(join(KOTLIN_ROOT, 'OpenTunnelNativeModule.kt'), 'utf8');
const kotlinCodec = readFileSync(join(KOTLIN_ROOT, 'core/SealedExport.kt'), 'utf8');
const swiftModule = readFileSync(join(NATIVE_ROOT, 'ios/OpenTunnelNativeModule.swift'), 'utf8');

const BACKUP_FUNCTIONS = ['saveSealedExport', 'pickSealedImport', 'openSealedImport', 'cancelSealedImport'];

test('both platforms declare every backup function', () => {
  for (const name of BACKUP_FUNCTIONS) {
    assert.match(kotlinModule, new RegExp(`AsyncFunction\\("${name}"\\)`), `Kotlin is missing ${name}`);
    assert.match(swiftModule, new RegExp(`AsyncFunction\\("${name}"\\)`), `Swift is missing ${name}`);
  }
  for (const code of ['BACKUP_FAILED', 'BACKUP_FORMAT', 'BACKUP_NEWER'] as const) {
    assert.match(kotlinModule, new RegExp(`"${OPEN_TUNNEL_ERROR_CODES[code]}"`), `Kotlin is missing ${code}`);
  }
});

test('the file goes only through the system file picker and the codec keeps its parameters', () => {
  assert.match(kotlinModule, /Intent\.ACTION_CREATE_DOCUMENT/);
  assert.match(kotlinModule, /Intent\.ACTION_OPEN_DOCUMENT/);
  assert.doesNotMatch(kotlinModule, /ACTION_SEND|FileProvider|getExternalStorage/);
  assert.match(kotlinCodec, /const val ITERATIONS = 600_000/);
  assert.match(kotlinCodec, /const val SALT_BYTES = 16/);
  assert.match(kotlinCodec, /const val NONCE_BYTES = 12/);
  assert.match(kotlinCodec, /AES\/GCM\/NoPadding/);
  assert.match(kotlinCodec, /HmacSHA256/);
  // javax.crypto and java only: no Android, no new library, so the JVM tests run the real thing.
  for (const line of kotlinCodec.split('\n').filter((l) => l.startsWith('import '))) {
    assert.match(line, /^import (java|javax)\./, `unexpected import: ${line}`);
  }
});

test('nothing in the module or the codec can log the passphrase, keys or the plaintext', () => {
  for (const source of [kotlinModule, kotlinCodec]) {
    assert.doesNotMatch(source, /android\.util\.Log|\bLog\.[dviwe]\(|println\(|printStackTrace\(/);
  }
});

function stand(overrides: Partial<BackupNativeApi> = {}): BackupNativeApi {
  return {
    saveSealedExport: async () => true,
    pickSealedImport: async () => true,
    openSealedImport: async () => '{"kind":"tunnelwall-settings"}',
    cancelSealedImport: async () => null,
    ...overrides,
  };
}

test('the adapter maps picker outcomes and a wrong passphrase', async () => {
  const seen: string[] = [];
  const backup = bindBackup(
    stand({
      saveSealedExport: async (json, passphrase, fileName) => {
        seen.push(json, passphrase, fileName);
        return true;
      },
    }),
  );
  assert.equal(await backup.saveSealed('{}', 'twelve chars', 'a.tunnelwall'), 'saved');
  assert.deepEqual(seen, ['{}', 'twelve chars', 'a.tunnelwall']);
  assert.equal(await bindBackup(stand({ saveSealedExport: async () => false })).saveSealed('{}', 'x', 'y'), 'cancelled');
  assert.equal(await backup.pickSealed(), 'picked');
  assert.equal(await bindBackup(stand({ pickSealedImport: async () => false })).pickSealed(), 'cancelled');
  assert.equal(await backup.openSealed('twelve chars'), '{"kind":"tunnelwall-settings"}');
  assert.equal(await bindBackup(stand({ openSealedImport: async () => null })).openSealed('wrong'), null);
  assert.equal(await bindBackup(stand({ openSealedImport: async () => 42 })).openSealed('odd'), null);
});

test('off Android every call but cancel rejects as not supported', async () => {
  for (const platform of ['ios', 'unavailable'] as const) {
    const backup = createBackupBinding({ platform });
    for (const call of [() => backup.saveSealed('{}', 'twelve chars', 'a'), () => backup.pickSealed(), () => backup.openSealed('x')]) {
      await assert.rejects(call(), (error: unknown) => error instanceof OpenTunnelError && error.code === OPEN_TUNNEL_ERROR_CODES.NOT_SUPPORTED);
    }
    await backup.cancelSealed();
  }
});
