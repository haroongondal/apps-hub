// The hub's service changes what these groups show while the hub is in the back: other apps' requests mark a key
// limited or refused, a new app asks, and requests are logged. Each group must read again when the owner comes back.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const src = (name: string) => fs.readFileSync(path.join(import.meta.dirname, '..', name), 'utf8');

for (const group of ['KeysGroup.tsx', 'AppsGroup.tsx', 'RecentGroup.tsx']) {
  test(`${group} reads again when the hub comes back to the front, newest read only`, () => {
    const code = src(group);
    assert.match(code, /useRefreshOnForeground\(refresh\)/);
    assert.match(code, /acceptResult\(reads\.current, id\)/);
  });
}
