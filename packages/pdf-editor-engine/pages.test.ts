// Page edits, merges and added pictures or text under node: the vendored PDF.js and pdf-lib with
// pages.js on hand-made PDFs, through the same steps as buildPdf in core.js (which needs a DOM,
// so `save` below mirrors it, as blackout.test.ts does). Each test checks the saved bytes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const here = (f: string) => new URL(f, import.meta.url).pathname;
const read = (f: string) => fs.readFileSync(here(f), 'utf8');
const G = globalThis as any;
G.PDFLib ??= require('./vendor/pdf-lib.min.js');
G.pdfjsLib ??= require('./vendor/pdf.min.js');
G.pdfjsLib.GlobalWorkerOptions.workerSrc = here('./vendor/pdf.worker.min.js');
const { PDFLib, pdfjsLib } = G;
const RP = require('./pages.js');
const te = require('./textedit.js');
const log = console.log;
console.log = (...a: unknown[]) => { if (!/^Warning: fetchStandardFontData/.test(String(a[0]))) log(...a); };

// ---- a tiny PDF writer: object i is number i + 1 ----
const L = (s: string) => Buffer.from(s, 'latin1');
const stream = (dict: string, data: string) => `<< ${dict} /Length ${data.length} >>\nstream\n${data}\nendstream`;
function makePdf(objs: string[]) {
  let s = '%PDF-1.7\n';
  const offs = objs.map((o, i) => { const at = s.length; s += `${i + 1} 0 obj\n${o}\nendobj\n`; return at; });
  const x = s.length;
  s += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  s += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`;
  return new Uint8Array(L(s));
}
const HELV = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
// 1 catalog, 2 pages, 3 font, then each page and its content; `annots[i]` goes on page i
function pagesPdf(texts: string[], { annots = {} as Record<number, string[]>, page = {} as Record<number, string> } = {}) {
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '', HELV];
  const pageNum = (i: number) => 4 + 2 * i;
  const extra: string[] = [];
  const kids = texts.map((t, i) => {
    const refs = (annots[i] || []).map(a => { extra.push(a.replace(/@(\d+)/g, (_, k) => `${pageNum(+k)} 0 R`)); return `${3 + 2 * texts.length + extra.length} 0 R`; });
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${pageNum(i) + 1} 0 R ${refs.length ? `/Annots [${refs.join(' ')}]` : ''} ${page[i] || ''} >>`);
    objs.push(stream('', `BT /F1 12 Tf 72 700 Td (${t}) Tj ET`));
    return `${pageNum(i)} 0 R`;
  });
  objs[1] = `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${texts.length} >>`;
  return makePdf([...objs, ...extra]);
}

// A 2 by 1 PNG: left pixel red, right pixel blue, so a test can tell which way it was drawn.
const png = () => pngOf(2, 1, 2, Buffer.from([0, 255, 0, 0, 0, 0, 255]));
function pngOf(width: number, height: number, colourType: number, raw: Buffer) {
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const body = Buffer.concat([L(type), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.from([0, 0, 0, width, 0, 0, 0, height, 8, colourType, 0, 0, 0]);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const PNG_URL = 'data:image/png;base64,' + png().toString('base64');

// ---- the Save path of core.js (buildPdf): pages in the owner's order, from one or more sources ----
type Page = { src: number; index: number; rot?: number; annots?: any[] };
async function save(sources: Uint8Array[], order: Page[], { blackout = false } = {}) {
  const docs = await Promise.all(sources.map(b => pdfjsLib.getDocument({ data: b.slice(), isEvalSupported: false }).promise));
  try {
    const out = await PDFLib.PDFDocument.create();
    const font = await out.embedFont(PDFLib.StandardFonts.Helvetica), png = RP.pngEmbedder(out);
    const forms: any[] = [], outlines: any[] = [];
    const copied = await Promise.all(sources.map(async (bytes, src) => {
      const lib = await PDFLib.PDFDocument.load(bytes, { ignoreEncryption: true });
      const idx = order.filter(p => p.src === src).map(p => p.index);
      const cp = await RP.copyPagesLinked(out, lib, idx, { form: !blackout, outline: !blackout });
      forms[src] = cp.form;
      outlines[src] = cp.outline;
      return new Map(idx.map((i: number, k: number) => [i, cp[k]]));
    }));
    for (const pg of order) {
      const p = copied[pg.src].get(pg.index);
      out.addPage(p);
      RP.turnPage(p, pg.rot || 0);
      const vp = (await docs[pg.src].getPage(pg.index + 1)).getViewport({ scale: 1 });
      const P = (x: number, y: number) => vp.convertToPdfPoint(x, y);
      for (const a of pg.annots || []) {
        if (a.type === 'image') p.drawImage(await png(a.data), { ...RP.upright(vp, a.x, a.y + a.h), width: a.w, height: a.h });
        if (a.type === 'text') a.text.split('\n').forEach((line: string, i: number) => {
          p.drawText(line, { ...RP.upright(vp, a.x, a.y + a.size * (0.9 + 1.2 * i)), size: a.size, font, color: PDFLib.rgb(0, 0, 0) });
        });
        if (a.type === 'draw') for (let i = 1; i < a.pts.length; i++) {
          const [sx, sy] = P(...(a.pts[i - 1] as [number, number])), [ex, ey] = P(...(a.pts[i] as [number, number]));
          p.drawLine({ start: { x: sx, y: sy }, end: { x: ex, y: ey }, thickness: a.size, color: PDFLib.rgb(0, 0, 0) });
        }
      }
    }
    if (!blackout) { RP.addForm(out, forms); RP.addOutline(out, outlines); }
    return (await out.save()) as Uint8Array;
  } finally { for (const d of docs) d.destroy(); }
}

async function open(bytes: Uint8Array) { return pdfjsLib.getDocument({ data: bytes.slice(), isEvalSupported: false }).promise; }
async function texts(bytes: Uint8Array) {
  const doc = await open(bytes);
  try {
    const out: string[] = [];
    for (let i = 1; i <= doc.numPages; i++) out.push((await (await doc.getPage(i)).getTextContent()).items.map((t: any) => t.str).join(''));
    return out;
  } finally { doc.destroy(); }
}
// Every decoded stream of the file, so a test can tell whether a page's text is still anywhere in it.
async function allStreams(bytes: Uint8Array) {
  const lib = await PDFLib.PDFDocument.load(bytes);
  const parts: string[] = [];
  for (const [, o] of lib.context.enumerateIndirectObjects()) {
    if (o instanceof PDFLib.PDFRawStream) parts.push(Buffer.from(PDFLib.decodePDFRawStream(o).decode()).toString('latin1'));
  }
  return parts.join('\n');
}
// The page number (1-based) each link annotation on page n of the file lands on, as PDF.js reads it.
async function linkTargets(bytes: Uint8Array, n: number) {
  const doc = await open(bytes);
  try {
    const annots = await (await doc.getPage(n)).getAnnotations();
    return await Promise.all(annots.filter((a: any) => a.subtype === 'Link').map(async (a: any) => {
      const dest = Array.isArray(a.dest) ? a.dest : null;
      if (!dest || !dest[0] || typeof dest[0] !== 'object') return null;
      try { return (await doc.getPageIndex(dest[0])) + 1; } catch { return null; }
    }));
  } finally { doc.destroy(); }
}

// ---- links follow their pages ----
const LINK = (to: number, y = 100) => `<< /Type /Annot /Subtype /Link /Rect [72 ${y} 200 ${y + 20}] /Border [0 0 0] /Dest [@${to} /XYZ 0 792 0] >>`;
const GOTO = (to: number) => `<< /Type /Annot /Subtype /Link /Rect [72 300 200 320] /A << /S /GoTo /D [@${to} /Fit] >> >>`;

test('after the owner reorders pages, a link still lands on the page it pointed at', async () => {
  const src = pagesPdf(['First', 'Second', 'Third'], { annots: { 0: [LINK(2), GOTO(1)] } });
  assert.deepEqual(await linkTargets(src, 1), [3, 2]);
  const out = await save([src], [{ src: 0, index: 0 }, { src: 0, index: 2 }, { src: 0, index: 1 }]);
  assert.deepEqual(await texts(out), ['First', 'Third', 'Second']);
  // "Third" is now page 2 and "Second" page 3
  assert.deepEqual(await linkTargets(out, 1), [2, 3]);
  // and no page is copied twice
  assert.equal((await allStreams(out)).split('Third').length - 1, 1);
});

test('a page the owner deleted does not stay in the file because another page links to it', async () => {
  const src = pagesPdf(['Keep me', 'Deleted page secret'], { annots: { 0: [LINK(1)], 1: [LINK(0)] } });
  const out = await save([src], [{ src: 0, index: 0 }]);
  assert.deepEqual(await texts(out), ['Keep me']);
  assert.doesNotMatch(await allStreams(out), /Deleted page secret/);
  // the link that pointed at it now goes nowhere, and the file still opens
  assert.deepEqual(await linkTargets(out, 1), [null]);
});

test('merged files keep their own links, whichever order their pages end up in', async () => {
  const a = pagesPdf(['A one', 'A two'], { annots: { 0: [LINK(1)] } });
  const b = pagesPdf(['B one', 'B two'], { annots: { 1: [LINK(0)] } });
  const out = await save([a, b], [{ src: 1, index: 1 }, { src: 0, index: 1 }, { src: 0, index: 0 }, { src: 1, index: 0 }]);
  assert.deepEqual(await texts(out), ['B two', 'A two', 'A one', 'B one']);
  assert.deepEqual(await linkTargets(out, 1), [4]);
  assert.deepEqual(await linkTargets(out, 3), [2]);
  assert.equal(await (await open(out)).numPages, 4);
});

test('core.js copies pages through copyPagesLinked, and both shells load pages.js before core.js', () => {
  const core = read('./core.js');
  assert.match(core, /const cp = await RP\.copyPagesLinked\(out, lib, idx/);
  assert.doesNotMatch(core, /\.copyPages\(/);
  for (const page of ['./desktop.html', './mobile.html']) {
    const h = read(page), at = (s: string) => h.indexOf(`<script src="${s}">`);
    assert.ok(at('pages.js') > 0 && at('pages.js') < at('core.js'), page);
  }
  assert.match(read('./build.mjs'), /'pages\.js'/);
});

// ---- turning pages ----
test('a page whose own /Rotate is not a multiple of 90 still saves, turned as PDF.js shows it', async () => {
  const src = pagesPdf(['Odd', 'Negative', 'Past a turn'], { page: { 0: '/Rotate 45', 1: '/Rotate -90', 2: '/Rotate 450' } });
  const doc = await open(src);
  const shown = await Promise.all([1, 2, 3].map(async n => (await doc.getPage(n)).rotate));
  doc.destroy();
  assert.deepEqual(shown, [0, 270, 90]);
  const angles = async (b: Uint8Array) => { const d = await open(b); try { return await Promise.all([1, 2, 3].map(async n => (await d.getPage(n)).rotate)); } finally { d.destroy(); } };
  assert.deepEqual(await angles(await save([src], [0, 1, 2].map(index => ({ src: 0, index })))), [0, 270, 90]);
  // the owner turns each page right once
  const out = await save([src], [0, 1, 2].map(index => ({ src: 0, index, rot: 90 })));
  assert.deepEqual(await angles(out), [90, 0, 180]);
  assert.deepEqual(await texts(out), ['Odd', 'Negative', 'Past a turn']);
});

test('core.js turns pages through turnPage', () => {
  assert.match(read('./core.js'), /RP\.turnPage\(p, pg\.rot\);/);
  assert.doesNotMatch(read('./core.js'), /setRotation/);
});

// ---- pictures (signatures) and text the owner adds ----
// Where each drawn picture's corners land in the viewport: [bottom-left, bottom-right, top-left] of the image.
async function imageCorners(bytes: Uint8Array) {
  const lib = await PDFLib.PDFDocument.load(bytes);
  const c = lib.getPage(0).node.Contents();
  const refs = c instanceof PDFLib.PDFArray ? c.asArray() : [c];
  const content = Buffer.concat(refs.flatMap((r: any) => [Buffer.from(PDFLib.decodePDFRawStream(lib.context.lookup(r)).decode()), L('\n')]));
  const doc = await open(bytes);
  const vp = (await doc.getPage(1)).getViewport({ scale: 1 });
  doc.destroy();
  let ctm = [1, 0, 0, 1, 0, 0];
  const stack: number[][] = [], found: number[][][] = [];
  for (const o of te.lexContent(new Uint8Array(content))) {
    if (o.op === 'q') stack.push(ctm);
    if (o.op === 'Q') ctm = stack.pop() ?? ctm;
    if (o.op === 'cm') ctm = te.mul(o.args, ctm);
    if (o.op === 'Do') found.push([[0, 0], [1, 0], [0, 1]].map(([x, y]) => vp.convertToViewportPoint(...te.apply(ctm, x, y)).map((v: number) => Math.round(v))));
  }
  return found;
}
async function addedText(bytes: Uint8Array, str: string) {
  const doc = await open(bytes);
  try {
    const page = await doc.getPage(1), vp = page.getViewport({ scale: 1 });
    const item = (await page.getTextContent()).items.find((t: any) => t.str === str);
    assert.ok(item, `no "${str}" on the page`);
    return pdfjsLib.Util.transform(vp.transform, item.transform).map((v: number) => Math.round(v) + 0);
  } finally { doc.destroy(); }
}
const SIG = { type: 'image', x: 100, y: 50, w: 80, h: 40, data: PNG_URL };
const NOTE = { type: 'text', x: 100, y: 200, size: 20, text: 'Signed' };

test('a signature picture and a text box land upright where the owner put them, on a page with its own /Rotate', async () => {
  for (const rotate of [0, 90, 180, 270]) {
    const src = pagesPdf(['Scanned'], { page: { 0: `/Rotate ${rotate}` } });
    const out = await save([src], [{ src: 0, index: 0, annots: [SIG, NOTE] }]);
    // bottom-left at (100, 90), bottom-right at (180, 90), top-left at (100, 50): upright, not stretched
    assert.deepEqual(await imageCorners(out), [[[100, 90], [180, 90], [100, 50]]], `/Rotate ${rotate}`);
    // the text reads left to right at its size, its baseline 0.9 em under the box top
    assert.deepEqual(await addedText(out, 'Signed'), [20, 0, 0, -20, 100, 218], `/Rotate ${rotate}`);
    // and the owner's own turn moves them with the page, as on screen
    const turned = await save([src], [{ src: 0, index: 0, rot: 90, annots: [SIG] }]);
    const lib = await PDFLib.PDFDocument.load(turned);
    assert.equal(lib.getPage(0).getRotation().angle, (rotate + 90) % 360);
  }
});

// Where a corner of the signature as drawn (from the bottom left, 0 to 1) is in the turned-back picture that is saved.
function inPicture(rot: number, w: number, h: number, [u, v]: number[]) {
  const t = RP.turnedBack(rot, w, h), [a, b, c, d, e, f] = t.matrix, x = u * w, y = (1 - v) * h;
  return [(a * x + c * y + e) / t.width, 1 - (b * x + d * y + f) / t.height];
}

test('turning the picture back fills its canvas exactly, sides swapped on a page on its side', () => {
  for (const rot of [0, 90, 180, 270]) {
    const t = RP.turnedBack(rot, 901, 300);
    assert.deepEqual([t.width, t.height], rot % 180 ? [300, 901] : [901, 300]);
    const corners = [[0, 0], [1, 0], [0, 1], [1, 1]].map(p => inPicture(rot, 901, 300, p).map(n => Math.round(n * 1e6) / 1e6 + 0).join());
    assert.deepEqual([...corners].sort(), ['0,0', '0,1', '1,0', '1,1'], `turned ${rot}`);
  }
  assert.match(read('./core.js'), /t = RP\.turnedBack\(rot, img\.naturalWidth, img\.naturalHeight\);[\s\S]{0,200}g\.setTransform\(\.\.\.t\.matrix\);\s*g\.drawImage\(img, 0, 0\);/);
});

test('a signature lands on the tap, upright and in its own shape, on straight, scanned-sideways and turned pages', async () => {
  for (const rotate of [0, 90, 180, 270]) for (const rot of [0, 90, 180, 270]) {
    const src = pagesPdf(['Letter'], { page: { 0: `/Rotate ${rotate}` } });
    const doc = await open(src);
    const vp = (await doc.getPage(1)).getViewport({ scale: 1 });
    doc.destroy();
    const box = RP.signatureBox(vp, rot, 300, 400, 900, 300);
    assert.ok(Math.abs(box.x + box.w / 2 - 300) < 0.01 && Math.abs(box.y + box.h / 2 - 400) < 0.01, 'centred on the tap');
    const [[bl, br, tl]] = await imageCorners(await save([src], [{ src: 0, index: 0, rot, annots: [{ type: 'image', ...box, data: PNG_URL }] }]));
    const at = (p: number[]) => { const [u, v] = inPicture(rot, 900, 300, p); return [0, 1].map(i => bl[i] + u * (br[i] - bl[i]) + v * (tl[i] - bl[i])); };
    const [left, right, top] = [at([0, 0]), at([1, 0]), at([0, 1])], name = `/Rotate ${rotate}, turned ${rot}`;
    assert.ok(right[0] > left[0] && Math.abs(right[1] - left[1]) <= 1, `${name}: reads left to right`);
    assert.ok(top[1] < left[1] && Math.abs(top[0] - left[0]) <= 1, `${name}: the right way up`);
    assert.ok(Math.abs((right[0] - left[0]) / (left[1] - top[1]) - 3) < 0.1, `${name}: three times as wide as high`);
  }
});

test('a signature tapped at the edge stays whole on the page, and a tall one is not blown up', () => {
  const vp = { width: 600, height: 800 };
  for (const rot of [0, 90, 180, 270]) for (const [x, y] of [[0, 0], [600, 0], [0, 800], [600, 800]]) for (const [w, h] of [[900, 300], [200, 400]]) {
    const b = RP.signatureBox(vp, rot, x, y, w, h);
    assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.w <= 600.01 && b.y + b.h <= 800.01 && b.w > 20 && b.h > 20, JSON.stringify([rot, x, y, w, h, b]));
    assert.ok(Math.max(b.w, b.h) <= 240, 'about a third of the page at most');
  }
});

test('the corner of a picture makes it bigger or smaller in its own shape, never upside down or lost', () => {
  const a = { x: 100, y: 200, w: 120, h: 40 };
  assert.deepEqual(RP.resized(a, 340, 230), { w: 240, h: 80 });
  assert.deepEqual(RP.resized(a, 130, 220), { w: 60, h: 20 });
  for (const [x, y] of [[100, 200], [-500, -500], [0, 210]]) {
    const r = RP.resized(a, x, y);
    assert.ok(Math.min(r.w, r.h) >= 8 && Math.abs(r.w / r.h - 3) < 1e-9, JSON.stringify([x, y, r]));
  }
});

// Paper see-through: the saved file keeps the picture's transparency (an /SMask), so the letter shows between the strokes.
test('a signature keeps its see-through paper in the saved file', async () => {
  const doc = await PDFLib.PDFDocument.create();
  const px = Buffer.from([0, 0, 0, 0, 255, 0, 0, 0, 0]); // one row: a solid black pixel, a clear one
  const rgba = 'data:image/png;base64,' + pngOf(2, 1, 6, px).toString('base64');
  doc.addPage([200, 200]).drawImage(await RP.pngEmbedder(doc)(rgba), { x: 0, y: 0, width: 20, height: 10 });
  const lib = await PDFLib.PDFDocument.load(await doc.save());
  const N = PDFLib.PDFName.of;
  const masks = [...lib.context.enumerateIndirectObjects()].filter(([, o]: any) => o instanceof PDFLib.PDFRawStream && o.dict.get(N('SMask')));
  assert.equal(masks.length, 1);
  const mask = lib.context.lookup((masks[0][1] as any).dict.get(N('SMask')));
  assert.deepEqual([...PDFLib.decodePDFRawStream(mask).decode()], [255, 0]);
});

test('core.js draws pictures, Arabic text pictures and text boxes through upright', () => {
  const core = read('./core.js');
  assert.match(core, /if \(a\.type === 'image'\) p\.drawImage\([^\n]*?\{ \.\.\.RP\.upright\(pg\.vp, a\.x, a\.y \+ a\.h\), width: a\.w, height: a\.h \}\)/);
  assert.match(core, /\{ \.\.\.RP\.upright\(pg\.vp, a\.x, a\.y \+ height\), width, height \}/);
  assert.match(core, /p\.drawText\(line, \{ \.\.\.RP\.upright\(pg\.vp, a\.x, a\.y \+ a\.size \* \(0\.9 \+ 1\.2 \* i\)\), size: a\.size/);
});

// ---- form fields ----
// Page 1: a text field filled with no appearance of its own (the reader draws it, NeedAppearances) and a
// checkbox; a radio group with one button on each page; page 2: a text field.
function formPdf(name = 'Filled value', other = 'Second page value') {
  return makePdf([
    '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [6 0 R 7 0 R 8 0 R 11 0 R] /NeedAppearances true /DA (/Helv 12 Tf 0 g) /DR << /Font << /Helv 3 0 R >> >> >> >>',
    '<< /Type /Pages /Kids [4 0 R 5 0 R] /Count 2 >>',
    HELV,
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Annots [6 0 R 7 0 R 9 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Annots [10 0 R 11 0 R] >>',
    `<< /Type /Annot /Subtype /Widget /FT /Tx /T (Name) /V (${name}) /Rect [72 700 300 720] /F 4 /P 4 0 R >>`,
    '<< /Type /Annot /Subtype /Widget /FT /Btn /T (Agree) /V /Yes /AS /Yes /Rect [72 650 90 668] /F 4 /AP << /N << /Yes 12 0 R /Off 13 0 R >> >> >>',
    '<< /FT /Btn /Ff 49152 /T (Choice) /V /B /Kids [9 0 R 10 0 R] >>',
    '<< /Type /Annot /Subtype /Widget /Parent 8 0 R /AS /Off /Rect [72 600 90 618] /F 4 /AP << /N << /A 12 0 R /Off 13 0 R >> >> >>',
    '<< /Type /Annot /Subtype /Widget /Parent 8 0 R /AS /B /Rect [72 600 90 618] /F 4 /AP << /N << /B 12 0 R /Off 13 0 R >> >> >>',
    `<< /Type /Annot /Subtype /Widget /FT /Tx /T (Other) /V (${other}) /Rect [72 700 300 720] /F 4 >>`,
    stream('/Type /XObject /Subtype /Form /BBox [0 0 18 18]', '0 0 18 18 re f'),
    stream('/Type /XObject /Subtype /Form /BBox [0 0 18 18]', ''),
  ]);
}
async function formFields(bytes: Uint8Array) {
  const doc = await open(bytes);
  try {
    const fo = (await doc.getFieldObjects()) || {};
    return Object.fromEntries(Object.entries(fo).map(([k, v]: [string, any]) => [k, v.filter((w: any) => w.type !== '' || w.value !== undefined).map((w: any) => `${w.page + 1}:${w.value}`).join(',')]));
  } finally { doc.destroy(); }
}
async function drawnText(bytes: Uint8Array, n = 1) {
  const doc = await open(bytes);
  try {
    const ol = await (await doc.getPage(n)).getOperatorList({ annotationMode: pdfjsLib.AnnotationMode.ENABLE });
    return ol.fnArray.filter((f: number) => f === pdfjsLib.OPS.showText).length;
  } finally { doc.destroy(); }
}

test('a filled form stays a form after Save, and a value with no appearance of its own still shows', async () => {
  const src = formPdf();
  const before = await formFields(src);
  assert.equal(await drawnText(src), 1);
  const out = await save([src], [{ src: 0, index: 0, rot: 90 }, { src: 0, index: 1 }]);
  assert.deepEqual(await formFields(out), before);
  assert.equal(await drawnText(out), 1);
});

test('fields on a deleted page leave the form and the file; a radio group keeps its button on a kept page', async () => {
  const out = await save([formPdf()], [{ src: 0, index: 0 }]);
  const fields = await formFields(out);
  assert.deepEqual(Object.keys(fields).sort(), ['Agree', 'Choice', 'Name']);
  assert.match(fields.Name, /^1:Filled value/);
  const lib = await PDFLib.PDFDocument.load(out);
  const choice = lib.getForm().getRadioGroup('Choice');
  assert.equal(choice.acroField.getWidgets().length, 1);
  assert.doesNotMatch(Buffer.from(out).toString('latin1'), /Second page value/);
});

test('merging two copies of the same form keeps both sets of values apart', async () => {
  const a = formPdf('Alice', 'A2'), b = formPdf('Bob', 'B2');
  const out = await save([a, b], [{ src: 0, index: 0 }, { src: 1, index: 0 }, { src: 1, index: 1 }]);
  const fields = await formFields(out);
  assert.match(fields.Name, /^1:Alice/);
  assert.match(fields['Name 2'], /^2:Bob/);
  // the first file's "Other" was on a page left out, so the second file's keeps its name
  assert.match(fields.Other, /^3:B2/);
  assert.equal(fields['Other 2'], undefined);
  assert.doesNotMatch(Buffer.from(out).toString('latin1'), /A2/);
});

test('with a Black out box the saved file still carries no form (the catalog never reaches it)', async () => {
  const out = await save([formPdf()], [{ src: 0, index: 0 }, { src: 0, index: 1 }], { blackout: true });
  assert.equal((await PDFLib.PDFDocument.load(out)).catalog.get(PDFLib.PDFName.of('AcroForm')), undefined);
});

test('core.js carries the form and bookmarks only when no page has a Black out box', () => {
  const core = read('./core.js');
  assert.match(core, /RP\.copyPagesLinked\(out, lib, idx, \{ form: !blackout, outline: !blackout \}\)/);
  assert.match(core, /if \(blackout\) RD\.scrub\(out\);\s+else \{ RP\.addForm\(out, forms\); RP\.addOutline\(out, outlines\); \}/);
});

test('a signature put on every page is stored in the file once', async () => {
  const src = pagesPdf(['One', 'Two', 'Three']);
  const out = await save([src], [0, 1, 2].map(index => ({ src: 0, index, annots: [SIG, { ...SIG, y: 300 }] })));
  const lib = await PDFLib.PDFDocument.load(out);
  const images = [...lib.context.enumerateIndirectObjects()].filter(([, o]: any) => o instanceof PDFLib.PDFRawStream && o.dict.get(PDFLib.PDFName.of('Subtype')) === PDFLib.PDFName.of('Image'));
  assert.equal(images.length, 1);
  for (let n = 1; n <= 3; n++) {
    const doc = await open(out);
    const ol = await (await doc.getPage(n)).getOperatorList();
    doc.destroy();
    assert.equal(ol.fnArray.filter((f: number) => f === pdfjsLib.OPS.paintImageXObject).length, 2, `page ${n}`);
  }
});

test('core.js embeds each picture once per Save', () => {
  const core = read('./core.js');
  assert.match(core, /, png = RP\.pngEmbedder\(out\);/);
  assert.match(core, /if \(a\.type === 'image'\) p\.drawImage\(await png\(a\.data\), /);
});

// ---- bookmarks ----
// Chapter 1 (page 1, open) > Section 1.1 (page 2, a GoTo action); Chapter 2 (page 3, a named
// destination, closed) > an Urdu-titled section (page 3, a destination given as a name); a web link.
function outlinePdf(tag = '') {
  const page = (c: number) => `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${c} 0 R >>`;
  return makePdf([
    '<< /Type /Catalog /Pages 2 0 R /Outlines 7 0 R /Names << /Dests << /Kids [<< /Limits [(ch2) (ch2)] /Names [(ch2) 13 0 R] >> << /Limits [(sec21) (sec21)] /Names [(sec21) [6 0 R /Fit]] >>] >> >> >>',
    '<< /Type /Pages /Kids [4 0 R 5 0 R 6 0 R] /Count 3 >>',
    HELV,
    page(14), page(15), page(16),
    '<< /Type /Outlines /First 8 0 R /Last 12 0 R /Count 4 >>',
    `<< /Title (${tag}Chapter 1) /Parent 7 0 R /Next 10 0 R /Dest [4 0 R /XYZ 0 792 0] /First 9 0 R /Last 9 0 R /Count 1 >>`,
    `<< /Title (${tag}Section 1.1) /Parent 8 0 R /A << /S /GoTo /D [5 0 R /Fit] >> >>`,
    `<< /Title (${tag}Chapter 2) /Parent 7 0 R /Prev 8 0 R /Next 12 0 R /Dest (ch2) /First 11 0 R /Last 11 0 R /Count -1 >>`,
    '<< /Title <FEFF06280627062800200662> /Parent 10 0 R /Dest /sec21 >>',
    `<< /Title (${tag}Website) /Parent 7 0 R /Prev 10 0 R /A << /S /URI /URI (https://example.com/) >> >>`,
    '[6 0 R /XYZ 0 500 0]',
    ...[1, 2, 3].map(n => stream('', `BT /F1 12 Tf 72 700 Td (${tag}P${n}) Tj ET`)),
  ]);
}
async function bookmarks(bytes: Uint8Array) {
  const doc = await open(bytes);
  try {
    // one at a time: PDF.js answers page lookups in turn
    const walk = async (items: any[] | null) => {
      const out: string[] = [];
      for (const it of items || []) {
        const d = typeof it.dest === 'string' ? await doc.getDestination(it.dest) : it.dest;
        const page = Array.isArray(d) && d[0] && typeof d[0] === 'object' ? await doc.getPageIndex(d[0]).then((i: number) => i + 1, () => 0) : null;
        const kids: string[] = await walk(it.items);
        out.push(`${it.title}${page !== null ? ` @${page}` : ''}${it.url ? ` ${it.url}` : ''}${it.count < 0 ? ' (closed)' : ''}${kids.length ? ` [${kids.join(', ')}]` : ''}`);
      }
      return out;
    };
    return await walk(await doc.getOutline());
  } finally { doc.destroy(); }
}
const BOOKMARKS = ['Chapter 1 @1 [Section 1.1 @2]', 'Chapter 2 @3 (closed) [باب ٢ @3]', 'Website https://example.com/'];

test('bookmarks survive Save and follow their pages when the owner reorders them', async () => {
  const src = outlinePdf();
  assert.deepEqual(await bookmarks(src), BOOKMARKS);
  assert.deepEqual(await bookmarks(await save([src], [0, 1, 2].map(index => ({ src: 0, index })))), BOOKMARKS);
  const out = await save([src], [2, 0, 1].map(index => ({ src: 0, index })));
  assert.deepEqual(await texts(out), ['P3', 'P1', 'P2']);
  assert.deepEqual(await bookmarks(out), ['Chapter 1 @2 [Section 1.1 @3]', 'Chapter 2 @1 (closed) [باب ٢ @1]', 'Website https://example.com/']);
});

test('a bookmark to a deleted page goes, and its sections move up into its place', async () => {
  const out = await save([outlinePdf()], [1, 2].map(index => ({ src: 0, index })));
  assert.deepEqual(await bookmarks(out), ['Section 1.1 @1', 'Chapter 2 @2 (closed) [باب ٢ @2]', 'Website https://example.com/']);
  const gone = await save([outlinePdf()], [{ src: 0, index: 0 }]);
  assert.deepEqual(await bookmarks(gone), ['Chapter 1 @1', 'Website https://example.com/']);
});

test('a merged file keeps its own bookmarks, after the first file\'s, pointing at its own pages', async () => {
  const out = await save([outlinePdf(), outlinePdf('B ')], [{ src: 1, index: 2 }, { src: 0, index: 0 }, { src: 0, index: 2 }, { src: 1, index: 0 }]);
  assert.deepEqual(await texts(out), ['B P3', 'P1', 'P3', 'B P1']);
  assert.deepEqual(await bookmarks(out), [
    'Chapter 1 @2', 'Chapter 2 @3 (closed) [باب ٢ @3]', 'Website https://example.com/',
    'B Chapter 1 @4', 'B Chapter 2 @1 (closed) [باب ٢ @1]', 'B Website https://example.com/',
  ]);
});

test('a closed bookmark counts every section that would show when it is opened, not only its own children', async () => {
  // Part (closed) > Chapter (open) > Section A, Section B: opening Part shows three bookmarks, so its /Count is -3 (PDF 12.3.3)
  const page = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents 9 0 R >>';
  const src = makePdf([
    '<< /Type /Catalog /Pages 2 0 R /Outlines 5 0 R >>',
    '<< /Type /Pages /Kids [4 0 R] /Count 1 >>',
    HELV,
    page,
    '<< /Type /Outlines /First 6 0 R /Last 6 0 R /Count 1 >>',
    '<< /Title (Part) /Parent 5 0 R /Dest [4 0 R /Fit] /First 7 0 R /Last 7 0 R /Count -3 >>',
    '<< /Title (Chapter) /Parent 6 0 R /Dest [4 0 R /Fit] /First 8 0 R /Last 10 0 R /Count 2 >>',
    '<< /Title (Section A) /Parent 7 0 R /Next 10 0 R /Dest [4 0 R /Fit] >>',
    stream('', 'BT /F1 12 Tf 72 700 Td (P1) Tj ET'),
    '<< /Title (Section B) /Parent 7 0 R /Prev 8 0 R /Dest [4 0 R /Fit] >>',
  ]);
  const counts = async (bytes: Uint8Array) => {
    const doc = await open(bytes);
    try {
      const [part] = await doc.getOutline();
      return [part.count, part.items[0].count];
    } finally { doc.destroy(); }
  };
  assert.deepEqual(await counts(src), [-3, 2]);
  assert.deepEqual(await counts(await save([src], [{ src: 0, index: 0 }])), [-3, 2]);
});

test('with a Black out box the saved file has no bookmarks (the catalog never reaches it)', async () => {
  const out = await save([outlinePdf()], [0, 1, 2].map(index => ({ src: 0, index })), { blackout: true });
  assert.deepEqual(await bookmarks(out), []);
});

// ---- drawing pages near the screen only ----
// 300 pages of 1000 px with 20 px gaps, on an 800 px screen scrolled to `y`
const column = (n: number, y: number) => Array.from({ length: n }, (_, i): [number, number] => [i * 1020 - y, i * 1020 + 1000 - y]);

test('opening a long file draws only the pages on and next to the screen, nearest first', () => {
  const plan = RP.paintPlan(column(300, 0), 0, 800, new Set());
  assert.deepEqual(plan, { paint: [0, 1], free: [] });
  // scrolled to page 150: it and its neighbours, the one on screen first
  const mid = RP.paintPlan(column(300, 150 * 1020 + 100), 0, 800, new Set([0, 1]));
  assert.deepEqual(mid.paint, [150, 149, 151]);
  assert.deepEqual(mid.free, [0, 1]);
});

test('drawn pages are freed only well away from the screen, so the edge does not flicker', () => {
  const y = 10 * 1020;
  // within three screens (pages 7 to 13): kept; farther: freed
  const plan = RP.paintPlan(column(20, y), 0, 800, new Set([6, 7, 8, 9, 10, 11, 12, 13, 14]));
  assert.deepEqual(plan.paint, []);
  assert.deepEqual(plan.free, [6, 14]);
  // already drawn pages are not drawn again
  assert.deepEqual(RP.paintPlan(column(20, y), 0, 800, new Set([9, 10, 11])), { paint: [], free: [] });
});

test('pages not laid out yet (empty boxes) are neither drawn nor freed, and an empty file is fine', () => {
  assert.deepEqual(RP.paintPlan(Array(50).fill([0, 0]), 0, 800, new Set([3])), { paint: [], free: [] });
  assert.deepEqual(RP.paintPlan([], 0, 800, new Set()), { paint: [], free: [] });
  // a screen of no height still draws the page under it
  assert.deepEqual(RP.paintPlan(column(3, 0), 0, 0, new Set()).paint, [0]);
});

test('core.js draws pages through paintPlan on scroll and frees deleted and replaced pages', () => {
  const core = read('./core.js');
  // opening builds each page without drawing it
  const build = /function buildPage\(pg, pdfPage\) \{[^]*?\n  \}\n/.exec(core)?.[0] ?? '';
  assert.match(build, /width: 0, height: 0/);
  assert.doesNotMatch(build, /\.render\(/);
  assert.match(core, /RP\.paintPlan\(pages\.map\(/);
  assert.match(core, /document\.addEventListener\('scroll', queuePaint, \{ capture: true, passive: true \}\);/);
  assert.match(core, /addEventListener\('resize', queuePaint\);/);
  assert.match(core, /unpaint\(pages\.splice\(n, 1\)\[0\]\)/);
  assert.match(core, /if \(!append\) \{ pages\.forEach\(unpaint\);/);
  assert.match(core, /refreshPaint\(\);\s+[^\n]*\n\s+requestAnimationFrame\(queuePaint\);\s+\}/);
});

// PDF.js and pdf-lib can count a broken file's pages differently: asking pdf-lib for a page it doesn't have was a
// TypeError, which Save showed only as "could not be written".
test('a page pdf-lib does not have is refused with a plain message, not a TypeError', async () => {
  const lib = await PDFLib.PDFDocument.create();
  lib.addPage([200, 200]);
  const out = await PDFLib.PDFDocument.create();
  const err = await RP.copyPagesLinked(out, lib, [0, 1]).then(() => null, (e: any) => e);
  assert.ok(err && !(err instanceof TypeError), String(err));
  assert.equal(err.pagesMismatch, true);
  assert.equal(require('./arabic-text.js').saveFailureMessage(err), "Save failed: this PDF's pages could not be read consistently. Save a copy of it in another app, then open the copy.");
});

// ---- Undo ----
test('Undo takes back the newest item on a page still in the file, skipping items on a page the owner deleted', () => {
  const p1 = { annots: [] as object[] }, p2 = { annots: [] as object[] };
  const a = {}, b = {}, c = {};
  p1.annots.push(a); p2.annots.push(b, c);
  const hist: [typeof p1, object][] = [[p1, a], [p2, b], [p2, c]];
  // the owner deletes page 2: the next Undo takes back the line on page 1, not an item no one can see
  assert.deepEqual(RP.undoTarget(hist, [p1]), [p1, a]);
  assert.equal(hist.length, 0);
  assert.equal(RP.undoTarget(hist, [p1]), null);
  // an item the owner already deleted is skipped too
  const h2: [typeof p1, object][] = [[p1, a], [p1, {}]];
  assert.deepEqual(RP.undoTarget(h2, [p1, p2]), [p1, a]);
});

test('core.js undoes through undoTarget', () => {
  assert.match(read('./core.js'), /function undo\(\) \{\s*const step = RP\.undoTarget\(hist, pages\);/);
});

// Phone check 2026-12-17: Nexus asked "Leave editor? Unsaved changes will be lost." after scrolling only.
test('docKey changes with every edit a save would write, and not with anything else', () => {
  const page = (index: number) => ({ src: 0, index, rot: 0, annots: [] as object[], text: { groups: [{ text: 'Total' }, { text: 'Due' }] as { text: string; newText?: string }[] }, frame: {}, painted: 1 });
  const fresh = () => [page(0), page(1)];
  const base = RP.docKey(1, fresh());
  const same = fresh() as any[];
  same[0].painted = 2; same[1].frame = { scrolled: true }; // drawing and scrolling touch other fields
  assert.equal(RP.docKey(1, same), base);
  const edits: [string, (p: any[]) => unknown][] = [
    ['an added box', p => p[0].annots.push({ type: 'rect', x: 1, y: 2, w: 3, h: 4 })],
    ['a turned page', p => { p[1].rot = 90; }],
    ['pages in a new order', p => p.reverse()],
    ['a deleted page', p => p.pop()],
    ['edited text', p => { p[0].text.groups[1].newText = 'Paid'; }],
  ];
  for (const [what, edit] of edits) {
    const p = fresh() as any[];
    edit(p);
    assert.notEqual(RP.docKey(1, p), base, what);
  }
  assert.notEqual(RP.docKey(2, fresh()), base, 'a merged file');
  const moved = fresh() as any[];
  moved[0].annots.push({ type: 'text', x: 1, y: 1, text: 'Hi' });
  const before = RP.docKey(1, moved);
  (moved[0].annots[0] as { x: number }).x = 9;
  assert.notEqual(RP.docKey(1, moved), before, 'a moved item');
  // core.js takes the key when a file opens (not on a merge) and after a save, and the phone reads __editorChanged.
  const core = read('./core.js');
  assert.match(core, /if \(!append\) markClean\(\);/);
  // the phone answers once it has written the file; the desktop's download has no answer, so there the save itself counts, as ever
  assert.match(core, /const id = A\.supports\.answersSave \? marks\.saving\(keyNow\(\)\) : 0;[^\n]*\n\s*A\.savePdf\(await buildPdf\(\), `\$\{fileName\}-edited\.pdf`, id\);\s*if \(!id\) markClean\(\);/);
  assert.match(core, /type === 'saved'\) \{\s*marks\.written\(payload\.id\);/);
  assert.match(read('./mobile.html'), /savePdf\(bytes, name, id\) \{ post\(\{ type: 'save', id, name,/);
  assert.match(read('./mobile.html'), /answersSave: true/);
  assert.doesNotMatch(read('./desktop.html'), /answersSave/);
  assert.match(core, /window\.__editorChanged = \(\) =>/);
});

test('edits count as saved only when the app says their file was written, and only the edits that were in it', () => {
  const marks = RP.saveMarks();
  assert.equal(marks.clean(), null, 'nothing opened yet');
  marks.opened('as opened');
  const first = marks.saving('signed');
  assert.ok(first, 'a real id, so the desktop\'s 0 stays apart');
  assert.equal(marks.clean(), 'as opened', 'still being written, or the write failed: Leave asks');
  const second = marks.saving('signed twice');
  assert.notEqual(second, first);
  marks.written(first);
  assert.equal(marks.clean(), 'signed', 'the second save is not written yet');
  marks.written(second);
  assert.equal(marks.clean(), 'signed twice');
  marks.written(99);
  assert.equal(marks.clean(), 'signed twice');
  const late = marks.saving('more');
  marks.opened('another file');
  marks.written(late);
  assert.equal(marks.clean(), 'another file', 'a late answer says nothing about a file opened since');
});
