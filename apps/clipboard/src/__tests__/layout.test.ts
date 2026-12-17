// Clipboard's UX audit C1 and C2 (docs/handoffs/ux-audit.md): the clips come first, settings live in a sheet, and an empty
// search has a way out.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const app = readFileSync(join(import.meta.dirname, '..', '..', 'App.tsx'), 'utf8');
const header = app.slice(app.indexOf('const header = ('), app.indexOf('return (\n    <Screen>'));
const sheet = app.slice(app.indexOf('<Sheet visible={settingsOpen}'), app.indexOf('</Sheet>'));

test('C1: the list header holds the notices, Search and History; the settings are in a sheet', () => {
  for (const s of ['title="Capture is off"', 'title="Saving is paused"', 'label="Search clips"', 'History']) assert.ok(header.includes(s), s);
  for (const s of ['Keep clips for', '<Group title="Saving">', 'Never save from these apps', '<Group title="Other apps">', 'Let Nexus read my pinned clips']) {
    assert.ok(!header.includes(s), `${s} is not above the clips`);
    assert.ok(sheet.includes(s), `${s} is in the sheet`);
  }
  assert.match(header, /<Button label="Settings" variant="secondary" size="sm" onPress=\{\(\) => setSettingsOpen\(true\)\}/);
  assert.match(app, /<Sheet visible=\{settingsOpen\} onClose=\{\(\) => setSettingsOpen\(false\)\} title="Settings">/);
});

test('C2: a search with no match offers Clear search', () => {
  assert.match(app, /title="No clips match"[\s\S]{0,200}action=\{<Button label="Clear search" variant="secondary" onPress=\{\(\) => setQuery\(''\)\} \/>\}/);
});
