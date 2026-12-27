import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (file: string) => fs.readFileSync(new URL(file, import.meta.url), 'utf8');

// PDF.js 3.11.174 is in CVE-2024-4367's range; loading with isEvalSupported: false is the upstream mitigation
test('every getDocument call in core.js loads with eval off', () => {
  const calls = read('./core.js').match(/getDocument\(.*/g) ?? [];
  assert.ok(calls.length > 0, 'core.js calls pdfjsLib.getDocument');
  for (const call of calls) assert.match(call, /isEvalSupported: false/, call);
});

// The desktop page opens untrusted PDFs from file://, where a script could read other local files; connect-src
// leaves out 'self' so nothing can fetch a file: URL, and no web host can receive one.
for (const page of ['./mobile.html', './desktop.html']) {
  test(`${page} keeps a CSP with no eval, no web hosts and no fetch of local files`, () => {
    const csp = /<meta http-equiv="Content-Security-Policy" content="([^"]+)">/.exec(read(page))?.[1];
    assert.ok(csp, `${page} carries a CSP meta`);
    assert.match(csp, /default-src 'none'/);
    assert.doesNotMatch(csp, /unsafe-eval|https?:|\*/);
    assert.match(csp, /connect-src data: blob:(;|$)/);
  });
}

import { createRequire } from 'node:module';
const arabic = createRequire(import.meta.url)('./arabic-text.js');

test('hasArabicScript detects every Arabic block and ignores Latin', () => {
  for (const ch of ['ا', 'ک', 'ݐ', 'ࢠ', 'ﭐ', 'ﷲ', 'ﹰ', 'ﻼ']) {
    assert.equal(arabic.hasArabicScript(`Hello ${ch}`), true, ch.codePointAt(0)!.toString(16));
  }
  assert.equal(arabic.hasArabicScript('اردو متن'), true);
  for (const t of ['Hello', '', 'Café 123 — ok', 'א Hebrew', '؀'.slice(1, 0)]) assert.equal(arabic.hasArabicScript(t), false, t);
  assert.equal(arabic.hasArabicScript(undefined), false);
});

test('saveFailureMessage never shows the raw library message', () => {
  const m = arabic.saveFailureMessage(new Error('WinAnsi cannot encode "ا" (0x0627)'));
  assert.match(m, /^Save failed: /);
  assert.doesNotMatch(m, /WinAnsi|0x0627/);
  assert.doesNotMatch(arabic.saveFailureMessage(new Error('boom internal')), /boom/);
});

test('core.js sends Arabic boxes to the canvas path and the page loads arabic-text.js first', () => {
  assert.match(read('./core.js'), /AR\.hasArabicScript\(a\.text\)/);
  for (const page of ['./desktop.html', './mobile.html']) {
    const h = read(page);
    assert.ok(h.indexOf('<script src="arabic-text.js">') > 0 && h.indexOf('<script src="arabic-text.js">') < h.indexOf('<script src="core.js">'), page);
  }
  assert.match(read('./build.mjs'), /'arabic-text\.js'/);
});

// ---- Black out (redact.js): pure helpers ----
const te = createRequire(import.meta.url)('./textedit.js');
const rd = createRequire(import.meta.url)('./redact.js');
const enc = (s: string) => new TextEncoder().encode(s);
const id = (x: number, y: number) => [x, y];
type Run = Record<string, any>;
// A run as analyzePageText builds it: size 10, no spacing, glyphs 500 thousandths wide, at the origin.
const runFrom = (content: string, items: Array<number | { adv: number }>, extra: Run = {}): Run => {
  const op = te.lexContent(enc(content)).find((o: Run) => te.TEXT_OPS.has(o.op));
  const nBytes = (op.op === 'TJ' ? op.args[0] : [op.op === '"' ? op.args[2] : op.args[0]]).reduce((n: number, e: Run) => n + (e.str ? e.str.length : 0), 0);
  const th = items.reduce((n: number, it) => n + (typeof it === 'number' ? -it : it.adv), 0);
  return { op: op.op, args: op.args, start: op.start, end: op.end, th, items, nBytes, M: [1, 0, 0, 1, 0, 0], lo: -2.5, hi: 9, glo: -3, ghi: 11, scale: 0.01, box: [0, -2.5, th * 0.01, 9], locked: false, ...extra };
};
const g = (adv = 500) => ({ adv });

test('lexContent starts a TJ operator at its "[" so a rewrite replaces the whole array', () => {
  const b = enc('BT 72 650 Td [(Name: ) -20 (Secret)] TJ /Span <</ActualText (x)>> BDC ET');
  const ops = te.lexContent(b);
  const text = (o: Run) => new TextDecoder().decode(b.subarray(o.start, o.end));
  assert.equal(text(ops.find((o: Run) => o.op === 'TJ')), '[(Name: ) -20 (Secret)] TJ');
  assert.equal(text(ops.find((o: Run) => o.op === 'BDC')), '/Span <</ActualText (x)>> BDC');
});

test('overlaps ignores boxes that only touch and counts a zero-width glyph inside a box', () => {
  assert.equal(rd.overlaps([0, 0, 10, 10], [5, 5, 15, 15]), true);
  assert.equal(rd.overlaps([0, 0, 10, 10], [10, 0, 20, 10]), false);
  assert.equal(rd.overlaps([4, 2, 4, 8], [0, 0, 10, 10]), true);
  assert.equal(rd.hitsAny([0, 0, 1, 1], []), false);
});

test('glyphBoxes places each glyph after the TJ offsets before it', () => {
  const r = runFrom('BT [(AB) -200 (C)] TJ ET', [g(), g(), -200, g()]);
  assert.deepEqual(rd.glyphBoxes(r, id).map((b: number[]) => b.map(v => +v.toFixed(2))), [[0, -3, 5, 11], [5, -3, 10, 11], [12, -3, 17, 11]]);
});

test('planRun removes only the glyphs under the box and keeps the line advance', () => {
  const r = runFrom('BT (AB C) Tj ET', [g(), g(), g(), g()]);
  assert.equal(rd.planRun(r, [[30, -20, 40, 20]], id, 1), null);
  assert.deepEqual(rd.planRun(r, [[5.5, 0, 9, 4]], id, 1), { text: '[<41> -500 <2043>] TJ', whole: false });
  // the gap left by a removed glyph merges with the TJ offset next to it
  const tj = runFrom('BT [(AB) -200 (C)] TJ ET', [g(), g(), -200, g()]);
  assert.deepEqual(rd.planRun(tj, [[13, 0, 14, 1]], id, 1), { text: '[<4142> -700] TJ', whole: false });
  assert.deepEqual(rd.planRun(tj, [[-1, -1, 30, 1]], id, 1), { text: '[-1700] TJ', whole: false });
});

test("planRun keeps the line move of ' and the spacing of \"", () => {
  const q = runFrom("BT (AB) ' ET", [g(), g()]);
  assert.equal(rd.planRun(q, [[0, 0, 1, 1]], id, 1).text, 'T* [-500 <42>] TJ');
  const dq = runFrom('BT 2 0.5 (AB) " ET', [g(), g()]);
  assert.equal(rd.planRun(dq, [[6, 0, 7, 1]], id, 1).text, '2 Tw 0.5 Tc T* [<41> -500] TJ');
});

test('planRun splits two-byte codes glyph by glyph and removes runs it cannot split whole', () => {
  const cid = runFrom('BT <00010002> Tj ET', [g(), g()]);
  assert.deepEqual(rd.planRun(cid, [[1, 0, 2, 1]], id, 2), { text: '[-500 <0002>] TJ', whole: false });
  // a font with mixed-length codes (bpc unknown): the whole run goes
  assert.deepEqual(rd.planRun(cid, [[1, 0, 2, 1]], id, null), { text: '[-1000] TJ', whole: true });
  // bytes that do not match the glyph count: whole
  assert.equal(rd.planRun(cid, [[1, 0, 2, 1]], id, 1).whole, true);
  // no font or size: the run's own box decides
  const locked = runFrom('BT (AB) Tj ET', [g(), g()], { locked: true, box: [0, 0, 0, 0] });
  assert.equal(rd.planRun(locked, [[-1, -1, 1, 1]], id, 1).whole, true);
  assert.equal(rd.planRun(locked, [[5, 5, 6, 6]], id, 1), null);
});

test('placements finds XObjects and inline images with the matrix in force', () => {
  const ops = te.lexContent(enc('q 200 0 0 100 60 630 cm /Im1 Do Q /Fm0 Do BI /W 1 /H 1 ID \x00 EI'));
  assert.deepEqual(rd.placements(ops), [
    { kind: 'Do', name: 'Im1', ctm: [200, 0, 0, 100, 60, 630] },
    { kind: 'Do', name: 'Fm0', ctm: [1, 0, 0, 1, 0, 0] },
    { kind: 'BI', ctm: [1, 0, 0, 1, 0, 0] },
  ]);
  assert.deepEqual(rd.mappedBox([200, 0, 0, 100, 60, 630], id), [60, 630, 260, 730]);
});

test('stripMarkedText drops marked content that repeats the text and leaves the rest', () => {
  const b = enc('/Span <</ActualText (Secret) /MCID 3>> BDC EMC /OC /oc1 BDC EMC /P <</MCID 1>> BDC EMC /Figure /P1 BDC EMC');
  const reps = rd.stripMarkedText(te.lexContent(b), (n: string) => (n === 'P1' ? ['Alt'] : []));
  assert.deepEqual(reps.map((r: Run) => [new TextDecoder().decode(b.subarray(r.start, r.end)), r.text, r.named]), [
    ['/Span <</ActualText (Secret) /MCID 3>> BDC', '/Span BMC', undefined],
    ['/Figure /P1 BDC', '/Figure BMC', 'P1'],
  ]);
});

test('reachable walks the object graph once, cycles included', () => {
  const graph: Record<string, string[]> = { root: ['a', 'b'], a: ['b', 'root'], b: [], orphan: ['a'] };
  assert.deepEqual([...rd.reachable(['root'], (k: string) => graph[k] ?? [])].sort(), ['a', 'b', 'root']);
});

test('Black out messages are plain and name what to do', () => {
  assert.equal(rd.MESSAGES.picture, "This page has a picture under the black-out box. Black out can't remove it yet.");
  const err = new rd.BlackOutError('grouped', 3);
  assert.equal(err.blackOut, 'grouped');
  assert.equal(err.pageNumber, 3);
  for (const m of Object.values(rd.MESSAGES) as string[]) assert.doesNotMatch(m, /XObject|operator|glyph|stream/i);
});

test('Black out is wired into both shells and Save', () => {
  for (const page of ['./desktop.html', './mobile.html']) {
    const h = read(page);
    assert.match(h, /data-tool="blackout"[^>]*>Black out</);
    assert.match(h, /data-tool="whiteout">White-out</);
    assert.match(h, /id="toolHint"[^>]*hidden>Black out removes the text under the box when you save\.</);
    const at = (s: string) => h.indexOf(`<script src="${s}">`);
    assert.ok(at('textedit.js') > 0 && at('textedit.js') < at('redact.js') && at('redact.js') < at('core.js'), page);
  }
  assert.match(read('./build.mjs'), /'textedit\.js', 'redact\.js'/);
  const core = read('./core.js');
  // White-out stays a plain white box; Black out paints black at full opacity, scrubs and checks the saved file
  assert.match(core, /bo \? '#000000' : '#ffffff'/);
  assert.match(core, /a\.blackout \? PDFLib\.rgb\(0, 0, 0\) : toRgb\(a\.color\), opacity: a\.blackout \? 1 : a\.opacity/);
  assert.match(core, /PDFDocument\.create\(\{ updateMetadata: !blackout \}\)/);
  assert.match(core, /if \(blackout\) RD\.scrub\(out\);\s+else \{ RP\.addForm\(out, forms\); RP\.addOutline\(out, outlines\); \}\s+const bytes = await out\.save\(\);\s+[^\n]*\n\s+await RD\.verify\(bytes, checks\);/);
});

test('every getDocument call in redact.js loads with eval off', () => {
  const calls = read('./redact.js').match(/getDocument\(.*/g) ?? [];
  assert.ok(calls.length > 0);
  for (const call of calls) assert.match(call, /isEvalSupported: false/, call);
});

test('a box over only the tops of tall letters still removes them, from -0.3 to 1.1 em', () => {
  const r = runFrom('BT (AB) Tj ET', [g(), g()]);
  assert.equal(rd.planRun(r, [[0, 10, 20, 12]], id, 1)?.text, '[-1000] TJ');
  assert.equal(rd.planRun(r, [[0, -2.9, 20, -2.8]], id, 1)?.text, '[-1000] TJ');
  assert.equal(rd.planRun(r, [[0, 11, 20, 12]], id, 1), null);
});

test('annotationDrops takes popups and replies of a dropped note with it, through chains', () => {
  const none = { hit: false, parent: -1, irt: -1, popup: -1 };
  const items = [
    { ...none, hit: true, popup: 1 }, // 0: note under the box
    { ...none, parent: 0 }, // 1: its popup, away from the box
    { ...none, irt: 0, popup: 3 }, // 2: a reply to the note
    { ...none, parent: 2 }, // 3: the reply's popup
    { ...none, irt: 2 }, // 4: a reply to the reply
    { ...none }, // 5: unrelated
    { ...none, parent: 6, irt: 5 }, // 6: points at kept things only
  ];
  assert.deepEqual([...rd.annotationDrops(items)].sort(), [0, 1, 2, 3, 4]);
  // a hit popup goes; its kept note stays (cleanPage then deletes the note's /Popup)
  assert.deepEqual([...rd.annotationDrops([{ ...none, popup: 1 }, { ...none, hit: true, parent: 0 }])], [1]);
});

test('formOpsVerdict refuses a grouped drawing that carries text in marked content', () => {
  const v = (s: string, named: (n: string) => string[] = () => []) => rd.formOpsVerdict(te.lexContent(enc(s)), named);
  assert.equal(v('/Span <</ActualText (Secret)>> BDC 0 0 m 5 5 l f EMC'), 'grouped');
  assert.equal(v('/Figure /MC0 BDC 0 0 m 5 5 l f EMC', n => (n === 'MC0' ? ['Alt'] : [])), 'grouped');
  assert.equal(v('/Span <</E (Sec.)>> BDC EMC'), 'grouped');
  assert.equal(v('BT /F1 9 Tf (x) Tj ET'), 'grouped');
  assert.equal(v('BI /W 1 /H 1 ID \x00 EI'), 'picture');
  assert.equal(v('/OC /oc1 BDC 0 0 10 10 re f EMC /P <</MCID 2>> BDC EMC'), null);
});

test('patternPaints finds paths painted with a pattern, with the matrix in force', () => {
  const p = rd.patternPaints(te.lexContent(enc('q 2 0 0 2 10 10 cm /Pattern cs /P0 scn 0 0 5 5 re f Q 0 0 1 1 re f /P1 SCN 4 w 0 0 m 10 0 l S 0 g /P2 SCN 1 0 0 rg 0 0 1 1 re f')), id);
  assert.deepEqual(p, [{ name: 'P0', box: [10, 10, 20, 20] }, { name: 'P1', box: [-3, -3, 13, 3] }]);
});

test('patternPaints measures a pattern-filled path of 300,000 points (a big map or drawing) without running out of stack', () => {
  let s = '/Pattern cs /P0 scn 0 0 m ';
  for (let i = 0; i < 300000; i++) s += `${i % 500} ${i % 300} l `;
  assert.deepEqual(rd.patternPaints(te.lexContent(enc(s + 'f')), id), [{ name: 'P0', box: [0, 0, 499, 299] }]);
});

// A PDF that would not open: the page never shows the parser's message, and on the phone (whose app shows its own plain alert
// from documentLoaded) it shows nothing more, so the owner does not get a raw toast behind the alert.
test('a failed open shows plain words once, never the parser message', () => {
  const core = read('./core.js');
  const from = core.indexOf('const openFile =');
  const open = core.slice(from, core.indexOf('if (A.supports.fileInputs)', from));
  assert.doesNotMatch(open, /err\.message\)/, 'no alert built from the raw message');
  assert.match(open, /if \(!A\.supports\.openFailureShown\) A\.alert\(AR\.openFailureMessage\(err\)\);/);
  assert.match(read('./mobile.html'), /supports: \{[^}]*openFailureShown: true/);
  assert.doesNotMatch(read('./desktop.html'), /openFailureShown/);
  for (const raw of ['Invalid PDF structure.', 'bad XRef entry', '']) {
    const m = arabic.openFailureMessage(new Error(raw));
    assert.equal(m, "This file couldn't be opened as a PDF. It may be damaged: check that it opens in another app, then try again.");
  }
  assert.match(arabic.openFailureMessage(new Error('No password given')), /locked with a password/);
  assert.match(arabic.openFailureMessage({ name: 'PasswordException' }), /couldn't be opened as a PDF/);
});

test('a PDF opened to read shows no editing tools, no page delete button and scrolls by touch', () => {
  const page = read('./mobile.html');
  assert.match(page, /body\[data-mode="read"\] #dock, body\[data-mode="read"\] \.pbar \.ui-btn \{ display:none; \}/);
  assert.match(page, /body\[data-mode="read"\] \.layer \{ pointer-events:none; \}/);
  // Set while the page is parsed, so the tools never flash before the app can speak to it.
  const early = page.indexOf("if (location.hash === '#read') document.body.dataset.mode = 'read';");
  assert.ok(early > page.indexOf('<body') && early < page.indexOf('<div id="dock"'));
  assert.match(read('./core.js'), /type === 'mode'\) \{\s*document\.body\.dataset\.mode = payload\.read \? 'read' : 'edit';/);
  assert.doesNotMatch(read('./desktop.html'), /data-mode/);
});
