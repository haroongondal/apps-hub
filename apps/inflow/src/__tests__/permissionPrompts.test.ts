import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { appStateDecision, duringPermissionPrompt, endPermissionPrompt, permissionPromptOpen } from '../lockGrace.ts';

const T0 = 2_000_000;

test('duringPermissionPrompt: the dialog pausing the app keeps it unlocked, and the grace ends with the request', async () => {
  endPermissionPrompt();
  const answer = await duringPermissionPrompt(async () => {
    assert.equal(permissionPromptOpen(T0 + 100), true);
    assert.equal(appStateDecision('background', T0 + 200), 'keep');
    return 'granted';
  }, T0);
  assert.equal(answer, 'granted');
  assert.equal(permissionPromptOpen(T0 + 300), false);
  assert.equal(appStateDecision('active', T0 + 400), 'keep');
  assert.equal(appStateDecision('background', T0 + 500), 'lock');
});

test('duringPermissionPrompt: a request that throws still ends the grace and passes the error on', async () => {
  await assert.rejects(
    duringPermissionPrompt(async () => {
      throw new Error('no activity');
    }, T0),
    /no activity/,
  );
  assert.equal(permissionPromptOpen(T0 + 1), false);
});

// Every place that opens a system permission dialog must do it inside the grace (MedicinesScreen did; the money
// reports' Allow notifications, the receipt search and the SMS request did not, so the dialog locked Inflow).
const ASKS = /PermissionsAndroid\.request(?:Multiple)?\(|InflowCore\.askNotifications\(|InflowCore\.requestHealthPermissions\(/;
const GRACE = /duringPermissionPrompt\(|beginPermissionPrompt\(/;

test('every permission request in src runs inside the lock grace', () => {
  const dir = join(dirname(fileURLToPath(import.meta.url)), '..');
  const files = readdirSync(dir).filter((f) => /\.tsx?$/.test(f));
  const asking = files.filter((f) => ASKS.test(readFileSync(join(dir, f), 'utf8')));
  assert.ok(asking.length >= 4, `found ${asking.join(', ')}`);
  for (const f of asking) {
    const lines = readFileSync(join(dir, f), 'utf8').split('\n');
    lines.forEach((line, i) => {
      if (!ASKS.test(line)) return;
      const before = lines.slice(Math.max(0, i - 4), i + 1).join('\n');
      assert.match(before, GRACE, `${f}:${i + 1} asks for a permission outside the lock grace`);
    });
  }
});
