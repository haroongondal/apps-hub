import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildCss, cssPath } from '../../scripts/build-css.ts';

test('web/tokens.css is up to date with tokens.ts (run `pnpm --filter @apps-hub/ui build:css`)', () => {
  assert.equal(fs.readFileSync(cssPath, 'utf8'), buildCss());
});

test('every brand gets light, system-dark and forced-dark blocks', () => {
  const css = buildCss();
  for (const b of ['netlens', 'opentunnel', 'store', 'pdf', 'design']) {
    assert.ok(css.includes(`[data-brand='${b}'][data-theme='dark']`), b);
    assert.ok(css.includes(`[data-brand='${b}']:not([data-theme='light'])`), b);
  }
});

test('text on a tone tint uses the tint text colour: Pill, Notice and the web pill', () => {
  const src = fs.readFileSync(new URL('../components.tsx', import.meta.url), 'utf8');
  const body = (name: string) => new RegExp(`export function ${name}\\b[\\s\\S]*?\\n}\\n`).exec(src)?.[0] ?? '';
  assert.match(body('Pill'), /const \{ text, bg \} = toneColors\(c, tone\);[\s\S]*<Text variant="caption" style=\{\{ color: text \}\}>/);
  assert.match(body('Notice'), /color: tone === 'neutral' \? c\.text : text/);
  assert.match(src, /case 'accent':\s*return \{ fg: c\.accent, bg: c\.accentSoft, text: c\.accentOnSoft \};/);
  const base = fs.readFileSync(new URL('../../web/base.css', import.meta.url), 'utf8');
  assert.match(base, /\.ui-pill--accent \{ background: var\(--c-accent-soft\); color: var\(--c-accent-on-soft\); \}/);
  assert.match(buildCss(), /--c-accent-on-soft: #0D6E89;/);
});
