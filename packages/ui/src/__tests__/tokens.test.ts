import { test } from 'node:test';
import assert from 'node:assert/strict';
import { brands, hsl, palette, type BrandKey, type Scheme } from '../tokens.ts';

function luminance(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

test('hsl converts known colours', () => {
  assert.equal(hsl(0, 100, 50), '#FF0000');
  assert.equal(hsl(120, 100, 25), '#008000');
  assert.equal(hsl(0, 0, 100), '#FFFFFF');
});

for (const brand of Object.keys(brands) as BrandKey[]) {
  for (const scheme of ['light', 'dark'] as Scheme[]) {
    test(`${brand}/${scheme} meets WCAG AA`, () => {
      const p = palette(brand, scheme);
      for (const bg of [p.bg, p.surface]) {
        assert.ok(contrast(p.text, bg) >= 7, `text on ${bg}`);
        assert.ok(contrast(p.muted, bg) >= 4.5, `muted ${p.muted} on ${bg}: ${contrast(p.muted, bg).toFixed(2)}`);
        for (const k of ['accent', 'ok', 'warn', 'danger'] as const) assert.ok(contrast(p[k], bg) >= 4.5, `${k} ${p[k]} on ${bg}: ${contrast(p[k], bg).toFixed(2)}`);
      }
      assert.ok(contrast(p.onAccent, p.accent) >= 4.5, 'onAccent on accent');
    });
  }
}

/** `fg` (#RRGGBB or #RRGGBBAA) painted over the opaque `bg`. */
function over(fg: string, bg: string): string {
  const a = fg.length === 9 ? parseInt(fg.slice(7), 16) / 255 : 1;
  const ch = (h: string, i: number) => parseInt(h.slice(i, i + 2), 16);
  return '#' + [1, 3, 5].map((i) => Math.round(ch(fg, i) * a + ch(bg, i) * (1 - a)).toString(16).padStart(2, '0')).join('').toUpperCase();
}

// Pill and Notice (toneColors) put the tone colour as text on its own soft tint, which sits on bg or surface.
// Light-scheme brand accents on accentSoft are below 4.5:1 for these brands; the accents come from the launcher icons, so
// darkening them is the owner's call. Every other pair must pass.
const ACCENT_ON_SOFT_BELOW_AA = new Set(['opentunnel/light', 'pdf/light', 'sieve/light', 'inflow/light', 'clipboard/light', 'halo/light']);

for (const brand of Object.keys(brands) as BrandKey[]) {
  for (const scheme of ['light', 'dark'] as Scheme[]) {
    test(`${brand}/${scheme}: tone text on its soft tint (Pill, Notice) meets WCAG AA`, () => {
      const p = palette(brand, scheme);
      const pairs = [['ok', p.ok, p.okSoft], ['warn', p.warn, p.warnSoft], ['danger', p.danger, p.dangerSoft]];
      if (!ACCENT_ON_SOFT_BELOW_AA.has(`${brand}/${scheme}`)) pairs.push(['accent', p.accent, p.accentSoft]);
      for (const base of [p.bg, p.surface]) {
        for (const [k, fg, soft] of pairs) {
          const bg = over(soft, base);
          assert.ok(contrast(fg, bg) >= 4.5, `${k} ${fg} on ${soft} over ${base}: ${contrast(fg, bg).toFixed(2)}`);
        }
      }
      // Neutral tone: muted text on raised.
      assert.ok(contrast(p.muted, p.raised) >= 4.5, `muted on raised: ${contrast(p.muted, p.raised).toFixed(2)}`);
    });
  }
}

test('the accent-on-tint exceptions are exactly the brands that still fall short (drop one from the list once fixed)', () => {
  for (const key of ACCENT_ON_SOFT_BELOW_AA) {
    const [brand, scheme] = key.split('/') as [BrandKey, Scheme];
    const p = palette(brand, scheme);
    assert.ok([p.bg, p.surface].some((b) => contrast(p.accent, over(p.accentSoft, b)) < 4.5), `${key} passes now: remove it from ACCENT_ON_SOFT_BELOW_AA`);
  }
});
