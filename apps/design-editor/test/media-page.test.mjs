// media-ui.js wires its buttons at load. A handler set on an element media.html lacks throws there and
// leaves every later button (Output folder, Start, Cancel all) dead, and init() never runs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = f => fs.readFileSync(new URL(f, import.meta.url), 'utf8');

test('every element media-ui.js wires at load is in media.html', () => {
  const ids = new Set([...read('../media.html').matchAll(/\bid="([^"]+)"/g)].map(m => m[1]));
  const wired = [...read('../media-ui.js').matchAll(/^\$\('([^']+)'\)\.\w+\s*=/gm)].map(m => m[1]);
  assert.ok(wired.includes('pickFolder') && wired.includes('start'));
  assert.deepEqual(wired.filter(id => !ids.has(id)), []);
});
