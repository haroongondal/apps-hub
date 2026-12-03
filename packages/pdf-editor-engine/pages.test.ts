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
function png() {
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const body = Buffer.concat([L(type), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.from([0, 0, 0, 2, 0, 0, 0, 1, 8, 2, 0, 0, 0]);
  const raw = Buffer.from([0, 255, 0, 0, 0, 0, 255]);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const PNG_URL = 'data:image/png;base64,' + png().toString('base64');

// ---- the Save path of core.js (buildPdf): pages in the owner's order, from one or more sources ----
type Page = { src: number; index: number; rot?: number; annots?: any[] };
async function save(sources: Uint8Array[], order: Page[]) {
  const docs = await Promise.all(sources.map(b => pdfjsLib.getDocument({ data: b.slice(), isEvalSupported: false }).promise));
  try {
    const out = await PDFLib.PDFDocument.create();
    const font = await out.embedFont(PDFLib.StandardFonts.Helvetica);
    const copied = await Promise.all(sources.map(async (bytes, src) => {
      const lib = await PDFLib.PDFDocument.load(bytes, { ignoreEncryption: true });
      const idx = order.filter(p => p.src === src).map(p => p.index);
      const cp = await RP.copyPagesLinked(out, lib, idx);
      return new Map(idx.map((i: number, k: number) => [i, cp[k]]));
    }));
    for (const pg of order) {
      const p = copied[pg.src].get(pg.index);
      out.addPage(p);
      RP.turnPage(p, pg.rot || 0);
      const vp = (await docs[pg.src].getPage(pg.index + 1)).getViewport({ scale: 1 });
      const P = (x: number, y: number) => vp.convertToPdfPoint(x, y);
      for (const a of pg.annots || []) {
        const [x1, y1] = P(a.x, a.y), [x2, y2] = P(a.x + a.w, a.y + a.h);
        const box = { x: Math.min(x1, x2), y: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) };
        if (a.type === 'image') p.drawImage(await out.embedPng(await (await fetch(a.data)).arrayBuffer()), box);
        if (a.type === 'text') a.text.split('\n').forEach((line: string, i: number) => {
          const [x, y] = P(a.x, a.y + a.size * (0.9 + 1.2 * i));
          p.drawText(line, { x, y, size: a.size, font, color: PDFLib.rgb(0, 0, 0) });
        });
        if (a.type === 'draw') for (let i = 1; i < a.pts.length; i++) {
          const [sx, sy] = P(...(a.pts[i - 1] as [number, number])), [ex, ey] = P(...(a.pts[i] as [number, number]));
          p.drawLine({ start: { x: sx, y: sy }, end: { x: ex, y: ey }, thickness: a.size, color: PDFLib.rgb(0, 0, 0) });
        }
      }
    }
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
  assert.match(core, /const cp = await RP\.copyPagesLinked\(out, lib, idx\);/);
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
