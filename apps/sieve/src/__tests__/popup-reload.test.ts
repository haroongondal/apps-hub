// Wave 27 (ux-audit E1): "Reload this page to see the change." comes with the reload button it asks for.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const popup = readFileSync(join(import.meta.dirname, '../popup.ts'), 'utf8');
const manifest = JSON.parse(readFileSync(join(import.meta.dirname, '../manifest.json'), 'utf8'));

test('the hint and its Reload button show together, only after a change', () => {
  assert.match(popup, /reloadHint && h\('p', \{ class: 'ui-meta' \}, 'Reload this page to see the change\.'\),\n\s+reloadHint && button\('reload', 'Reload this page', reloadTab\),/);
});

test('Reload reloads only the tab this menu is about, on the tap, and says what to do if it cannot', () => {
  const fn = popup.slice(popup.indexOf('async function reloadTab()'), popup.indexOf('const countsText'));
  assert.match(fn, /if \(tab\?\.id === undefined\) return;/);
  assert.match(fn, /await chrome\.tabs\.reload\(tab\.id\);/);
  assert.equal(popup.match(/chrome\.tabs\.reload\(/g)?.length, 1);
  assert.match(fn, /Reload it from the browser's address bar\./);
});

test('no new permission: tabs.reload needs none', () => {
  assert.ok(!manifest.permissions.includes('tabs'));
});
