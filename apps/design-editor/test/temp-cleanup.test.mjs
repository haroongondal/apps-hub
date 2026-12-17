// The cancel suite writes real files (0.4 to 0.9 GB a run) under the temp folder; run it with a temp folder of its own and check that
// nothing is left behind but the media runner's own (empty) job root. A run that leaves its files fills the disk after a few runs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

test('the cancel suite leaves nothing in the temp folder', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'de-cleanup-'));
  try {
    // Without NODE_TEST_CONTEXT, which this runner sets: with it the inner run reports to this one and runs nothing here.
    const { NODE_TEST_CONTEXT, ...env } = process.env;
    const run = spawnSync(process.execPath, ['--test', fileURLToPath(new URL('./media-cancel.test.mjs', import.meta.url))], {
      env: { ...env, TMPDIR: tmp, TEMP: tmp, TMP: tmp }, encoding: 'utf8', timeout: 120_000,
    });
    assert.equal(run.status, 0, run.stdout.slice(-2000));
    assert.match(run.stdout, /# pass [1-9]/, 'the cancel suite ran');
    const left = fs.readdirSync(tmp).filter(n => !(n === 'design-editor-media' && fs.readdirSync(path.join(tmp, n)).length === 0));
    assert.deepEqual(left, []);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
