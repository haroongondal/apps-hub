import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import type { HealthReport } from 'strongroom-vault';
import { checkNotice, countsOf, dismissCheckNotice, isCheckNoticeDismissed, SLOW_UNLOCK_MS, unlockHint } from '../vault-hints.ts';

const src = (file: string) => readFileSync(path.join(import.meta.dirname, '..', file), 'utf8');

const report: HealthReport = {
  checked: 6,
  weak: 2,
  reused: 3,
  common: 0,
  items: [{ id: 'secret-entry-id', flags: ['reused'], group: 1 }],
};

// S1
test('the vault notice says counts in plain words and nothing else', () => {
  const n = checkNotice(countsOf(report));
  assert.ok(n);
  assert.equal(n.title, 'Passwords to change: 3 reused, 2 easy to guess');
  assert.equal(n.key, '3/2/0');
  assert.doesNotMatch(JSON.stringify(n), /secret-entry-id/);
  assert.deepEqual(Object.keys(countsOf(report)).sort(), ['checked', 'common', 'reused', 'weak'], 'ids and flags never leave countsOf');
});

test('no notice when nothing was checked or nothing needs changing', () => {
  assert.equal(checkNotice({ checked: 0, reused: 0, weak: 0, common: 0 }), null);
  assert.equal(checkNotice({ checked: 9, reused: 0, weak: 0, common: 0 }), null);
  assert.equal(checkNotice({ checked: 1, reused: 0, weak: 0, common: 1 })?.title, 'Passwords to change: 1 well known');
});

test('Dismiss hides the notice until the counts change', () => {
  const n = checkNotice({ checked: 4, reused: 2, weak: 0, common: 0 });
  assert.ok(n);
  assert.equal(isCheckNoticeDismissed(n.key), false);
  dismissCheckNotice(n.key);
  assert.equal(isCheckNoticeDismissed(n.key), true);
  assert.equal(isCheckNoticeDismissed(checkNotice({ checked: 4, reused: 3, weak: 0, common: 0 })!.key), false);
});

test('the vault screen keeps only counts from Password check, logs nothing and opens the check on Review', () => {
  const vault = src('VaultScreen.tsx');
  assert.match(vault, /Vault\.passwordCheck\(\)/);
  assert.match(vault, /checkNotice\(countsOf\(report\)\)/);
  assert.doesNotMatch(vault, /report\.items|\.items\b/);
  assert.doesNotMatch(vault, /console\./);
  assert.match(vault, /label="Review" size="sm" onPress=\{onOpenCheck\}/);
  assert.match(src('../App.tsx'), /onOpenCheck=\{\(\) => openFlow\('check'\)\}/);
});

// S2
test('the unlock time shows only when it was slow, as what to do', () => {
  assert.equal(unlockHint(null, false), null);
  assert.equal(unlockHint(1200, false), null);
  assert.equal(unlockHint(SLOW_UNLOCK_MS, false), null);
  assert.match(unlockHint(3400, false) ?? '', /Turn on Unlock with fingerprint/);
  assert.match(unlockHint(3400, true) ?? '', /Use your fingerprint/);
  assert.doesNotMatch(unlockHint(3400, false) ?? '', /\d/, 'no raw number on the owner screen');
  assert.equal(unlockHint(Number.NaN, false), null);
  assert.doesNotMatch(src('SettingsScreen.tsx'), /Took \$\{|Last unlock/);
});

// S3
test('Settings puts moving in, backing up and Delete all in their own groups, Delete all last and alone', () => {
  const s = src('SettingsScreen.tsx');
  const at = (text: string) => {
    const i = s.indexOf(text);
    assert.ok(i >= 0, text);
    return i;
  };
  assert.ok(at('title="Move passwords in"') < at("onOpen('import')"));
  assert.ok(at("onOpen('imports')") < at('title="Back up and export"'));
  assert.ok(at('title="Back up and export"') < at("onOpen('backup')"));
  const del = at("onOpen('deleteAll')");
  assert.ok(del > at('title="Autofill in browsers"'), 'Delete all comes after every other group');
  const lastGroup = s.lastIndexOf('<Group');
  assert.ok(lastGroup < del && s.indexOf('<Row', lastGroup) === s.lastIndexOf('<Row'), 'Delete all is alone in the last group');
});

// Wave 27 cross-app pass: a search that finds nothing offers the way out, as Clipboard does.
test('Nothing found in the vault offers Clear search', () => {
  assert.match(src('VaultScreen.tsx'), /action=\{searching \? <Button label="Clear search" variant="secondary" onPress=\{\(\) => onView\(\{ \.\.\.view, query: '' \}\)\} \/> : undefined\}/);
});
