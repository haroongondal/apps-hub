// Wave 27 (ux-audit E2): Strongroom for Chrome runs on a computer, so its words say click, never tap.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const SRC = join(import.meta.dirname, '..');
const pages = readdirSync(SRC).filter((f) => /\.(ts|html)$/.test(f));

test('the two confirm buttons say Click again', () => {
  const popup = readFileSync(join(SRC, 'popup.ts'), 'utf8');
  assert.match(popup, /'Click again to delete'/);
  assert.match(popup, /'Click again to remove'/);
});

test('no page tells the owner to tap', () => {
  for (const f of pages) {
    const text = readFileSync(join(SRC, f), 'utf8');
    // Strings only (quotes or backticks), so a comment or a variable named tap would not count.
    const strings = text.match(/'[^'\n]*'|"[^"\n]*"|`[^`]*`/g) ?? [];
    for (const s of strings) assert.doesNotMatch(s, /\btap(ped|s)?\b/i, `${f}: ${s}`);
  }
});
