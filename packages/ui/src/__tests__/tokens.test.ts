import { test } from 'node:test';
import assert from 'node:assert/strict';
import { brands, hsl, palette, switchColors, type BrandKey, type Scheme } from '../tokens.ts';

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

// Pill and Notice (toneColors) put the tone's text colour on its own soft tint, which sits on bg or surface.
// Accent text there uses accentOnSoft; the tint and every fill keep the launcher accent.
for (const brand of Object.keys(brands) as BrandKey[]) {
  for (const scheme of ['light', 'dark'] as Scheme[]) {
    test(`${brand}/${scheme}: tone text on its soft tint (Pill, Notice) meets WCAG AA`, () => {
      const p = palette(brand, scheme);
      const pairs = [['ok', p.ok, p.okSoft], ['warn', p.warn, p.warnSoft], ['danger', p.danger, p.dangerSoft], ['accent', p.accentOnSoft, p.accentSoft]];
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

// Android draws the knob larger than the track, so it sits on the track and on whatever is behind: it needs 3:1 (WCAG non-text) against both.
for (const brand of Object.keys(brands) as BrandKey[]) {
  for (const scheme of ['light', 'dark'] as Scheme[]) {
    test(`${brand}/${scheme}: a switch knob stands out on its track and on the card, on and off`, () => {
      const p = palette(brand, scheme);
      const { trackColor, thumbColor } = switchColors(p);
      for (const state of ['false', 'true'] as const) {
        for (const bg of [trackColor[state], p.bg, p.surface, p.raised]) {
          assert.ok(contrast(thumbColor[state], bg) >= 3, `${state === 'true' ? 'on' : 'off'} knob ${thumbColor[state]} on ${bg}: ${contrast(thumbColor[state], bg).toFixed(2)}`);
        }
      }
    });
  }
}

test('accentOnSoft keeps the launcher accent where it passes, and is otherwise a darker shade of the same hue', () => {
  const hue = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
    const mx = Math.max(r, g, b);
    const d = mx - Math.min(r, g, b);
    const h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return (h * 60 + 360) % 360;
  };
  for (const brand of Object.keys(brands) as BrandKey[]) {
    for (const scheme of ['light', 'dark'] as Scheme[]) {
      const p = palette(brand, scheme);
      assert.equal(p.accentSoft.slice(0, 7), p.accent, `${brand}/${scheme}: the tint stays the launcher accent`);
      if (p.accentOnSoft === p.accent) continue;
      assert.ok(luminance(p.accentOnSoft) < luminance(p.accent), `${brand}/${scheme}: darker`);
      assert.ok(Math.abs(hue(p.accentOnSoft) - hue(p.accent)) < 3, `${brand}/${scheme}: same hue`);
      // Only where the accent itself falls short.
      assert.ok([p.bg, p.surface].some((b) => contrast(p.accent, over(p.accentSoft, b)) < 4.5), `${brand}/${scheme}: accentOnSoft is not needed`);
    }
  }
});

for (const brand of Object.keys(brands) as BrandKey[]) {
  for (const scheme of ['light', 'dark'] as Scheme[]) {
    test(`${brand}/${scheme}: faint (placeholders, which WCAG counts as text) reaches 4.5:1 and stays quieter than muted`, () => {
      const p = palette(brand, scheme);
      for (const bg of [p.bg, p.surface]) {
        assert.ok(contrast(p.faint, bg) >= 4.5, `faint ${p.faint} on ${bg}: ${contrast(p.faint, bg).toFixed(2)}`);
        assert.ok(contrast(p.muted, bg) > contrast(p.faint, bg), `muted must stay stronger than faint on ${bg}`);
      }
    });
  }
}
