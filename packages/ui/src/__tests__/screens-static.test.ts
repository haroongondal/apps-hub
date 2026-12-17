// A static check over every app screen: the React Native screens in apps/*/, the Electron pages (Design Editor's media
// window and the two editor engines) and the Chrome extension pages (Sieve, Strongroom for Chrome). It reads the source
// and fails on what it can see without running anything:
// - a Pressable or Touchable without a role, or without a label or text for the screen reader to read;
//   a Switch or a TextInput without a label; a fixed-size tap target under 44 dp without hitSlop;
// - an HTML button with no name, a field with no label, and a button that stays down (class on) without aria-pressed;
// - a colour or font written by hand instead of an @apps-hub/ui token (hex, rgb(), hsl(), a named colour, fontFamily,
//   font-family), outside the reviewed exceptions below, each with its reason;
// - copy against AGENTS.md: an emoji, an ALL-CAPS label or text-transform: uppercase, and an error that says neither
//   what happened nor how to fix it ('Unknown error' and the like).
// Autonomous browsing (apps/autonomous-browsing) is checked for names and labels only: it came in with its own design
// system (its own tokens, IBM Plex and small-caps eyebrows) and is not a brand in packages/ui.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const ROOT = path.resolve(import.meta.dirname, '../../../..');
const SKIP = new Set(['node_modules', 'android', 'ios', '__tests__', 'test', 'tests', 'dist', 'build', 'vendor', 'assets', 'spike', '.expo', 'evals']);

function walk(rel: string, keep: (f: string) => boolean): string[] {
  const out: string[] = [];
  const go = (dir: string) => {
    for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
      const r = `${dir}/${e.name}`;
      if (e.isDirectory()) {
        if (!SKIP.has(e.name)) go(r);
      } else if (keep(r)) out.push(r);
    }
  };
  go(rel);
  return out.sort();
}
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const lineOf = (src: string, i: number) => src.slice(0, i).split('\n').length;

const apps = fs.readdirSync(path.join(ROOT, 'apps'), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
const RN = apps.filter((a) => a !== 'autonomous-browsing').flatMap((a) => walk(`apps/${a}`, (f) => f.endsWith('.tsx')));
const DOM_JSX = walk('apps/autonomous-browsing/src/renderer/src', (f) => f.endsWith('.tsx'));
const PAGES = [
  ...walk('apps/design-editor', (f) => /\/[^/]+\.html$/.test(f) && path.dirname(f) === 'apps/design-editor'),
  ...walk('apps/sieve/src', (f) => f.endsWith('.html')),
  ...walk('apps/strongroom-extension/src', (f) => f.endsWith('.html')),
  ...['design-editor-engine', 'pdf-editor-engine'].flatMap((p) => walk(`packages/${p}`, (f) => /\/(desktop|mobile)\.html$/.test(f))),
];
const STYLES = [
  ...walk('apps/design-editor', (f) => f.endsWith('.css') && path.dirname(f) === 'apps/design-editor'),
  ...walk('apps/sieve/src', (f) => f.endsWith('.css')),
  ...walk('apps/strongroom-extension/src', (f) => f.endsWith('.css')),
];
// Pages nobody sees: Sieve's offscreen document and its devtools page, which only registers the panel (panel.html).
const NO_UI = new Set(['apps/sieve/src/offscreen/offscreen.html', 'apps/sieve/src/devtools.html']);
// The scripts that draw state on those pages' buttons.
const PAGE_SCRIPTS = ['apps/design-editor/media-ui.js', 'packages/design-editor-engine/app.js', 'packages/design-editor-engine/touch.js', 'packages/design-editor-engine/shell-mobile.js', 'packages/pdf-editor-engine/core.js'];

// The opening tag that starts at i, read to its closing '>' outside braces (JSX props hold '>' in arrows).
function openTag(src: string, i: number): string {
  let depth = 0;
  for (let j = i + 1; j < src.length; j++) {
    const c = src[j];
    if (c === '{') depth++;
    else if (c === '}') depth--;
    else if (c === '>' && depth === 0) return src.slice(i, j + 1);
  }
  return src.slice(i);
}
function element(src: string, i: number, name: string): { tag: string; body: string } {
  const tag = openTag(src, i);
  if (tag.endsWith('/>')) return { tag, body: '' };
  const end = src.indexOf(`</${name}>`, i + tag.length);
  return { tag, body: end < 0 ? '' : src.slice(i + tag.length, end) };
}

// Reviewed exceptions: colours and fonts that are not UI chrome, so a theme token would be wrong.
const COLOUR_OK: { file: string; literals: string[]; why: string }[] = [
  { file: 'apps/netlens/src/components/QrCode.tsx', literals: ['#000000', '#ffffff'], why: 'phone cameras read a QR code only as black on white, whatever the theme' },
  { file: 'apps/halo/src/ColoursScreen.tsx', literals: ['#FFFFFF'], why: "a new colour in the owner's own edge palette starts white; it is data the owner edits, not a UI colour" },
  { file: 'apps/halo/src/NotificationsScreen.tsx', literals: ['#22D3EE'], why: 'the placeholder shows the form of a colour the owner types' },
  { file: 'apps/halo/src/island/Preview.tsx', literals: ['#FFFFFF', 'rgba(255,255,255,0.65)', 'rgba(255,255,255,0.16)', '#000000'], why: 'the preview draws the Notch pill as the phone shows it: black round the camera with white text, in either theme' },
  {
    file: 'packages/design-editor-engine/desktop.html',
    literals: ['rgba(29,36,51,.14)', '#b8c0d0', '#fff', 'rgba(255,255,255,.1)', 'rgba(0,0,0,.15)', '#c6cbd5', 'rgba(29,36,51,.12)', 'rgba(29,36,51,.16)', '#2f54d8'],
    why: 'shadows and the board dots; the rail and toast sit on --ink, always dark because the page pins the light theme (rail text 9.9:1); #2f54d8 is the brand picker start value, a colour the person paints with',
  },
  {
    file: 'packages/design-editor-engine/mobile.html',
    literals: ['rgba(29,36,51,.14)', '#b8c0d0', '#fff', 'rgba(255,255,255,.1)', 'rgba(0,0,0,.15)', '#c6cbd5', 'rgba(29,36,51,.12)', 'rgba(29,36,51,.16)', 'rgba(29,36,51,.25)', 'rgba(29,36,51,.18)', '#2f54d8'],
    why: 'the same as the Mac page, plus the action sheet and drawer shadows',
  },
  {
    file: 'packages/pdf-editor-engine/desktop.html',
    literals: ['#fff', 'rgb(0 0 0 / .06)', 'rgb(0 0 0 / .25)', 'font-family:Helvetica, Arial, sans-serif', '#999', '#000', '#000000'],
    why: 'a PDF page is white paper with black ink in either theme; added text uses Helvetica, the PDF standard font it is saved in; the colour input starts at black ink',
  },
  {
    file: 'packages/pdf-editor-engine/mobile.html',
    literals: ['#fff', 'rgb(0 0 0 / .06)', 'rgb(0 0 0 / .25)', 'font-family:Helvetica, Arial, sans-serif', '#999', '#000', 'rgb(0 0 0 / .4)', 'rgb(0 0 0 / .45)', '#000000'],
    why: 'the same as the Mac page, plus the toast shadow and the sheet scrim',
  },
  { file: 'apps/sieve/src/yt/theme.css', literals: ['rgb(204, 0, 0)', '#f03', 'black'], why: "styles YouTube's own page in YouTube's terms; the colours named in the comment are YouTube's" },
  { file: 'apps/sieve/src/yt/visual.css', literals: ['#fff'], why: "the fallback of YouTube's own background variable on YouTube's page" },
];
const NAMED = 'white|black|red|green|blue|gray|grey|yellow|orange|purple|pink|silver|navy|teal|maroon';

function colourHits(src: string, css: boolean): string[] {
  const hits: string[] = [];
  const re = css
    ? new RegExp(
        `#[0-9a-fA-F]{3,8}\\b|\\b(?:rgba?|hsla?)\\([^)]*\\)|font-family\\s*:\\s*(?!inherit|var\\()[^;"}]*` +
          // A named colour as a colour value or inside color-mix(); white-space: nowrap is not one.
          `|(?:color|background(?:-color)?|border(?:-[a-z]+)?|fill|stroke|outline(?:-color)?)\\s*:\\s*[^;{}]*?\\b(${NAMED})\\b|,\\s*(${NAMED})\\s*\\)`,
        'g',
      )
    : new RegExp(`['"\`](#[0-9a-fA-F]{3,8}|(?:rgba?|hsla?)\\([^)]*\\))['"\`]|(?:[cC]olor|tint)\\s*:\\s*['"](${NAMED})['"]`, 'g');
  for (const m of src.matchAll(re)) {
    const lit = (m[1] ?? m[2] ?? m[0]).trim();
    if (!/^font-family\s*:\s*(inherit|var\()/.test(lit)) hits.push(lit);
  }
  return hits;
}

test('every pressable in a React Native screen has a role and something to read, and every switch and text field a label', () => {
  const bad: string[] = [];
  for (const f of RN) {
    const src = read(f);
    for (const m of src.matchAll(/<(Pressable|TouchableOpacity|TouchableHighlight|TouchableWithoutFeedback)\b/g)) {
      const { tag, body } = element(src, m.index, m[1]!);
      if (/\{\.\.\.\w/.test(tag)) continue; // props passed through from a component that is checked where it is used
      if (!/\baccessibilityRole=|\brole=/.test(tag)) bad.push(`${f}:${lineOf(src, m.index)} ${m[1]} has no accessibilityRole`);
      if (!/\baccessibilityLabel=/.test(tag) && !/<Text\b/.test(body)) bad.push(`${f}:${lineOf(src, m.index)} ${m[1]} has no accessibilityLabel and no text`);
    }
    for (const m of src.matchAll(/<(Switch|TextInput)\s/g)) {
      const tag = openTag(src, m.index);
      if (!/\baccessibilityLabel=/.test(tag) && !/\{\.\.\.\w/.test(tag)) bad.push(`${f}:${lineOf(src, m.index)} ${m[1]} has no accessibilityLabel`);
    }
  }
  assert.deepEqual(bad, []);
});

test('a pressable drawn at a fixed size under 44 dp reaches 44 dp with hitSlop', () => {
  const bad: string[] = [];
  for (const f of RN) {
    const src = read(f);
    for (const m of src.matchAll(/<(Pressable|TouchableOpacity|TouchableHighlight)\b/g)) {
      const tag = openTag(src, m.index);
      const w = /\bwidth: (\d+)\b/.exec(tag);
      const h = /\bheight: (\d+)\b/.exec(tag);
      const small = [w, h].some((x) => x && Number(x[1]) < 44);
      if (small && !/\bhitSlop=/.test(tag)) bad.push(`${f}:${lineOf(src, m.index)} ${w?.[0] ?? ''} ${h?.[0] ?? ''}`);
    }
  }
  assert.deepEqual(bad, []);
});

test('the Electron and extension pages name every button and label every field', () => {
  const bad: string[] = [];
  for (const f of PAGES) {
    const src = read(f);
    const forIds = new Set([...src.matchAll(/<label[^>]*\bfor="([^"]+)"/g)].map((m) => m[1]));
    for (const m of src.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)) {
      const text = m[2]!.replace(/<[^>]*>/g, '').trim();
      // A hidden button the page script names before it shows it (Design Editor's AI hub button) is checked in that script.
      if (!text && !/aria-label(ledby)?=/.test(m[1]!) && !/\bhidden\b/.test(m[1]!)) bad.push(`${f}:${lineOf(src, m.index)} a button with no name`);
    }
    for (const m of src.matchAll(/<(input|select|textarea)\b([^>]*)>/g)) {
      if (/type="(hidden|file)"/.test(m[2]!)) continue;
      const id = /\bid="([^"]+)"/.exec(m[2]!)?.[1];
      const before = src.slice(0, m.index);
      const inLabel = before.lastIndexOf('<label') > before.lastIndexOf('</label>');
      if (!inLabel && !/aria-label(ledby)?=/.test(m[2]!) && !(id && forIds.has(id))) bad.push(`${f}:${lineOf(src, m.index)} a ${m[1]} with no label`);
    }
    if (!NO_UI.has(f) && (!/tokens\.css/.test(src) || !/<html[^>]*data-brand="/.test(src))) bad.push(`${f} does not load the @apps-hub/ui tokens with a data-brand`);
  }
  for (const f of DOM_JSX) {
    const src = read(f);
    for (const m of src.matchAll(/<(button|input|select|textarea)\b/g)) {
      const { tag, body } = element(src, m.index, m[1]!);
      if (/\{\.\.\.\w/.test(tag) || /type="(hidden|file)"/.test(tag)) continue;
      if (m[1] === 'button') {
        if (!/aria-label/.test(tag) && !body.replace(/<[^>]*>/g, '').trim()) bad.push(`${f}:${lineOf(src, m.index)} a button with no name`);
      } else {
        const before = src.slice(Math.max(0, m.index - 400), m.index);
        if (before.lastIndexOf('<label') <= before.lastIndexOf('</label>') && !/aria-label|aria-labelledby|\bid=/.test(tag)) bad.push(`${f}:${lineOf(src, m.index)} a ${m[1]} with no label`);
      }
    }
  }
  assert.deepEqual(bad, []);
});

test('a page button that stays down says so with aria-pressed, not by its colour alone', () => {
  const bad: string[] = [];
  for (const f of PAGES) {
    const src = read(f);
    for (const m of src.matchAll(/<button\b[^>]*\bclass="[^"]*\bon\b[^"]*"[^>]*>/g)) if (!/aria-pressed="true"/.test(m[0])) bad.push(`${f}:${lineOf(src, m.index)} starts on without aria-pressed`);
  }
  for (const f of PAGE_SCRIPTS) {
    const src = read(f);
    const lines = src.split('\n');
    lines.forEach((l, i) => {
      const v = /(\w+)\.classList\.toggle\('on'/.exec(l)?.[1];
      if (!v) return;
      // The element is named where the loop binds it, which may be a few lines up (a forEach or for-of with a block body).
      let bind = '';
      for (let j = i; j >= Math.max(0, i - 6) && !bind; j--) if (new RegExp(`forEach\\(\\(?${v}\\b|\\b(?:const|let) ${v} of\\b`).test(lines[j]!)) bind = lines[j]!;
      const named = bind || lines.slice(Math.max(0, i - 1), i + 1).join('\n');
      // Panels and sections show or hide; only a button needs to say it is pressed.
      if (/section/.test(l) || /section/.test(named) || !/button/.test(named)) return;
      if (!/aria-pressed/.test(lines.slice(i, i + 3).join('\n'))) bad.push(`${f}:${i + 1} toggles on for a button without aria-pressed`);
    });
    for (const m of src.matchAll(/<button\b[^>]*class="\$\{[^}]*\? 'on' : ''\}"[^>]*>/g)) {
      if (!/aria-pressed=/.test(m[0]) && !/id="lock"/.test(m[0])) bad.push(`${f}:${lineOf(src, m.index)} a button drawn on without aria-pressed`);
    }
  }
  assert.deepEqual(bad, []);
});

test('screens and pages take colours and fonts from @apps-hub/ui tokens, outside the reviewed exceptions', () => {
  const found = new Map<string, string[]>();
  for (const f of RN) {
    const src = read(f);
    const hits = colourHits(src, false);
    for (const m of src.matchAll(/fontFamily\s*:\s*([^,}\n]+)/g)) if (!/^fonts\.\w+/.test(m[1]!.trim())) hits.push(`fontFamily: ${m[1]!.trim()}`);
    if (hits.length) found.set(f, hits);
  }
  for (const f of PAGES) {
    const src = read(f);
    const style = [...src.matchAll(/<style>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n');
    const attrs = [...src.matchAll(/\b(?:style|value)="([^"]*)"/g)].map((m) => m[1]).filter((v) => /#[0-9a-fA-F]{3,8}\b|rgba?\(/.test(v!)).join(';\n');
    const hits = colourHits(`${style}\n${attrs};`, true);
    if (hits.length) found.set(f, hits);
  }
  for (const f of STYLES) {
    const hits = colourHits(read(f), true);
    if (hits.length) found.set(f, hits);
  }
  const bad: string[] = [];
  for (const [f, hits] of found) {
    const ok = new Set(COLOUR_OK.find((x) => x.file === f)?.literals ?? []);
    for (const h of hits) if (!ok.has(h)) bad.push(`${f}: ${h}`);
  }
  // An exception that no longer matches anything is stale and goes.
  for (const x of COLOUR_OK) {
    assert.ok(x.why.length > 20, `${x.file} needs its reason`);
    for (const lit of x.literals) assert.ok(found.get(x.file)?.includes(lit), `${x.file}: ${lit} is allowed but no longer used; remove it from COLOUR_OK`);
  }
  assert.deepEqual(bad, []);
});

test('copy keeps the AGENTS.md rules: no emoji, no ALL-CAPS labels, and no error that says nothing', () => {
  const bad: string[] = [];
  const texts = (f: string, src: string) => {
    const out: { at: number; text: string }[] = [];
    if (f.endsWith('.tsx')) {
      for (const m of src.matchAll(/\b(?:label|title|subtitle|accessibilityLabel|accessibilityHint|placeholder|message)=["']([^"']+)["']/g)) out.push({ at: m.index, text: m[1]! });
      for (const m of src.matchAll(/>\s*([^<>{}\n][^<>{}]*?)\s*</g)) out.push({ at: m.index, text: m[1]! });
      for (const m of src.matchAll(/'([^'\n]{2,})'|"([^"\n]{2,})"|`([^`$\n]{2,})`/g)) out.push({ at: m.index, text: m[1] ?? m[2] ?? m[3]! });
    } else {
      const body = src.replace(/<(style|script)\b[\s\S]*?<\/\1>/g, (s) => ' '.repeat(s.length));
      for (const m of body.matchAll(/>\s*([^<>]+?)\s*</g)) out.push({ at: m.index, text: m[1]! });
      for (const m of body.matchAll(/\b(?:aria-label|title|placeholder)="([^"]+)"/g)) out.push({ at: m.index, text: m[1]! });
    }
    return out;
  };
  for (const f of [...RN, ...PAGES]) {
    const src = read(f);
    for (const { at, text } of texts(f, src)) {
      // © ® ™ are pictographic in Unicode but are not emoji icons.
      if (/(?![©®™])\p{Extended_Pictographic}/u.test(text)) bad.push(`${f}:${lineOf(src, at)} emoji: ${text}`);
      const words = text.split(/\s+/).filter((w) => /[A-Za-z]/.test(w));
      if (words.length >= 2 && words.every((w) => !/[a-z]/.test(w)) && text.replace(/[^A-Z]/g, '').length >= 5) bad.push(`${f}:${lineOf(src, at)} ALL-CAPS: ${text}`);
      if (/^(Unknown error|An error occurred|Error|Oops\b.*)\.?$/.test(text.trim())) bad.push(`${f}:${lineOf(src, at)} an error that says neither what happened nor what to do: ${text}`);
    }
    if (/textTransform\s*:\s*['"]uppercase/.test(src)) bad.push(`${f} sets textTransform: 'uppercase'`);
  }
  for (const f of [...PAGES, ...STYLES]) if (/text-transform\s*:\s*uppercase/.test(read(f))) bad.push(`${f} sets text-transform: uppercase`);
  assert.deepEqual(bad, []);
});

test('the check reads every app it should', () => {
  // A path change that hid a whole app from the check would make it pass on nothing.
  for (const a of ['ai-hub', 'clipboard', 'deputy', 'design-editor-mobile', 'halo', 'inflow', 'netlens', 'open_tunnel_vpn', 'pdf-editor-mobile', 'store', 'strongroom']) {
    assert.ok(RN.some((f) => f.startsWith(`apps/${a}/`)), `${a} has no screens in the check`);
  }
  assert.ok(RN.length > 150, `${RN.length} screen files`);
  assert.ok(DOM_JSX.length > 10, `${DOM_JSX.length} autonomous browsing files`);
  for (const p of ['apps/design-editor/media.html', 'apps/sieve/src/popup.html', 'apps/strongroom-extension/src/popup.html', 'packages/design-editor-engine/desktop.html', 'packages/pdf-editor-engine/mobile.html']) assert.ok(PAGES.includes(p), p);
  // And a known violation is caught.
  assert.deepEqual(colourHits(`<View style={{ color: '#123456' }} />`, false), ['#123456']);
  assert.deepEqual(colourHits('a { color: #fff; white-space: nowrap; font-family: Arial }', true), ['#fff', 'font-family: Arial']);
});
