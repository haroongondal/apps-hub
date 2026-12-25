import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { colorsFile, colorsXml, TARGETS } from '../colors.ts';

test('every widget colour comes from the design tokens (pnpm --filter home-widget build:colors)', () => {
  for (const t of TARGETS) {
    for (const scheme of ['light', 'dark'] as const) {
      const file = colorsFile(t.res, scheme);
      assert.equal(fs.readFileSync(file, 'utf8'), colorsXml(t.brand, scheme), file);
    }
  }
});
