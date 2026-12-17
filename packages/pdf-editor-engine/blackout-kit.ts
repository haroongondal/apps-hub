// Shared by blackout.test.ts and blackout-fuzz.test.ts: the vendored PDF.js and pdf-lib, textedit.js
// and redact.js loaded under node, a tiny PDF writer and `save`, which mirrors buildPdf in core.js
// (which needs a DOM). Each check reads the saved bytes, not only the plan.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const here = (f: string) => new URL(f, import.meta.url).pathname;
const G = globalThis as any;
G.PDFLib = require('./vendor/pdf-lib.min.js');
G.pdfjsLib = require('./vendor/pdf.min.js');
G.pdfjsLib.GlobalWorkerOptions.workerSrc = here('./vendor/pdf.worker.min.js');
// textedit.js is a classic script: its functions become globals, as in the page
vm.runInThisContext(fs.readFileSync(here('./textedit.js'), 'utf8'), { filename: 'textedit.js' });
const RD = require('./redact.js');
const RP = require('./pages.js');
const te = require('./textedit.js');
const { PDFLib, pdfjsLib, analyzePageText, rewritePageText } = G;
// node has no standard font files; PDF.js says so on every load and falls back to its metrics
const log = console.log;
console.log = (...a: unknown[]) => { if (!/^Warning: fetchStandardFontData/.test(String(a[0]))) log(...a); };

// ---- a tiny PDF writer: object i is number i + 1 ----
type Obj = string | Buffer;
const L = (s: string) => Buffer.from(s, 'latin1');
const stream = (dict: string, data: string | Buffer) => {
  const d = typeof data === 'string' ? L(data) : data;
  return Buffer.concat([L(`<< ${dict} /Length ${d.length} >>\nstream\n`), d, L('\nendstream')]);
};
function body(objs: Array<Obj | null>, firstNum = 1, startAt = 0) {
  const parts: Buffer[] = [], offs: Array<[number, number]> = [];
  let off = startAt;
  objs.forEach((o, i) => {
    if (o === null) return;
    const b = Buffer.concat([L(`${firstNum + i} 0 obj\n`), typeof o === 'string' ? L(o) : o, L('\nendobj\n')]);
    offs.push([firstNum + i, off]);
    parts.push(b);
    off += b.length;
  });
  return { bytes: Buffer.concat(parts), offs, end: off };
}
const xrefTable = (offs: Array<[number, number]>, size: number) => {
  const at = new Map(offs);
  let s = `xref\n0 ${size}\n0000000000 65535 f \n`;
  for (let n = 1; n < size; n++) s += at.has(n) ? `${String(at.get(n)).padStart(10, '0')} 00000 n \n` : '0000000000 00000 f \n';
  return s;
};
function makePdf(objs: Obj[], trailer = '/Root 1 0 R', { brokenXref = false } = {}) {
  const head = L('%PDF-1.7\n%\xe2\xe3\xcf\xd3\n');
  const b = body(objs, 1, head.length);
  // a broken xref points every object at offset 1 and startxref past the end
  const offs = brokenXref ? b.offs.map(([n]) => [n, 1] as [number, number]) : b.offs;
  const tail = `${xrefTable(offs, objs.length + 1)}trailer\n<< /Size ${objs.length + 1} ${trailer} >>\nstartxref\n${brokenXref ? b.end + 999 : b.end}\n%%EOF\n`;
  return new Uint8Array(Buffer.concat([head, b.bytes, L(tail)]));
}
// an incremental update that replaces (or adds) the given objects
function appendUpdate(base: Uint8Array, objs: Record<number, Obj>, size: number, trailer = '/Root 1 0 R') {
  const prev = Number(/startxref\s+(\d+)\s+%%EOF\s*$/.exec(Buffer.from(base).toString('latin1'))![1]);
  const parts: Buffer[] = [], offs: Array<[number, number]> = [];
  let off = base.length;
  for (const [n, o] of Object.entries(objs)) {
    const b = Buffer.concat([L(`${n} 0 obj\n`), typeof o === 'string' ? L(o) : o, L('\nendobj\n')]);
    offs.push([+n, off]); parts.push(b); off += b.length;
  }
  let x = 'xref\n';
  for (const [n, o] of offs) x += `${n} 1\n${String(o).padStart(10, '0')} 00000 n \n`;
  x += `trailer\n<< /Size ${size} ${trailer} /Prev ${prev} >>\nstartxref\n${off}\n%%EOF\n`;
  return new Uint8Array(Buffer.concat([Buffer.from(base), ...parts, L(x)]));
}

const HELV = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
// 1 catalog, 2 pages, 3 page, 4 content, 5 Helvetica, then `extra` from 6 on
function onePage(content: string, { res = '', page = '', pages = '', extra = [] as Obj[], catalog = '' } = {}) {
  return [
    `<< /Type /Catalog /Pages 2 0 R ${catalog} >>`,
    `<< /Type /Pages /Kids [3 0 R] /Count 1 ${pages} >>`,
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> ${res} >> /Contents 4 0 R ${page} >>`,
    stream('', content),
    HELV,
    ...extra,
  ];
}

// ---- the Save path of core.js (buildPdf), for one source document ----
type Box = [number, number, number, number]; // PDF user space of the source page
type Plan = { boxes?: Record<number, Box[]>; edits?: Array<[number, string, string]>; rot?: Record<number, number> };
async function save(src: Uint8Array, { boxes = {}, edits = [], rot = {} }: Plan = {}) {
  const doc = await pdfjsLib.getDocument({ data: src.slice(), isEvalSupported: false }).promise;
  try {
    const pages: any[] = [];
    for (let i = 0; i < doc.numPages; i++) {
      const pdfPage = await doc.getPage(i + 1);
      const vp = pdfPage.getViewport({ scale: 1 });
      // the owner draws a box on screen: its viewport rectangle
      const vb = (boxes[i] || []).map(([x0, y0, x1, y1]) => {
        const pts = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].map(([x, y]) => vp.convertToViewportPoint(x, y));
        const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
        return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys), blackout: true };
      });
      pages.push({ index: i, rot: rot[i] || 0, vp, pdfPage, annots: vb, text: null });
    }
    const s: any = { bytes: src, lib: null };
    for (const [i, from, to] of edits) {
      s.lib ??= await PDFLib.PDFDocument.load(s.bytes, { ignoreEncryption: true });
      // as analyzeAll does when the owner picks Edit text
      if (s.lib.isEncrypted) throw new Error('this PDF is protected');
      const pg = pages[i];
      pg.text ??= await analyzePageText(pg.pdfPage, s.lib, pg.index, pg.vp);
      const grp = pg.text.groups.find((g: any) => g.text === from);
      assert.ok(grp, `no line "${from}" on page ${i + 1}: ${pg.text.groups.map((g: any) => JSON.stringify(g.text)).join(', ')}`);
      grp.newText = to;
    }
    const blackout = pages.some(pg => pg.annots.some((a: any) => a.blackout));
    const out = await PDFLib.PDFDocument.create({ updateMetadata: !blackout });
    const checks: any[] = [];
    const fontCache = new Map();
    const lib = await PDFLib.PDFDocument.load(s.bytes, { ignoreEncryption: true });
    if (lib.isEncrypted) throw Object.assign(new Error('encrypted'), { encrypted: true });
    const cp = await RP.copyPagesLinked(out, lib, pages.map(p => p.index));
    for (const [n, pg] of pages.entries()) {
      const p = cp[n];
      out.addPage(p);
      RP.turnPage(p, pg.rot);
      const bx = pg.annots.filter((a: any) => a.blackout && a.w > 0 && a.h > 0).map((a: any) => [a.x, a.y, a.x + a.w, a.y + a.h]);
      let plan = null;
      if (bx.length) {
        s.lib ??= await PDFLib.PDFDocument.load(s.bytes, { ignoreEncryption: true });
        if (!pg.text) {
          try { pg.text = await analyzePageText(pg.pdfPage, s.lib, pg.index, pg.vp); } catch (err: any) { pg.text = { groups: [], error: err.message }; }
        }
        plan = RD.planPage(pg.text, s.lib, pg.index, pg.vp, bx, n + 1);
        RD.cleanPage(p, pg.vp, bx, plan);
      }
      if (plan || pg.text?.groups?.some((g: any) => g.newText !== undefined)) {
        const bytes = await rewritePageText(pg.text, out, p, fontCache, plan);
        const ref = out.context.register(out.context.flateStream(bytes));
        p.node.set(PDFLib.PDFName.of('Contents'), out.context.obj([ref]));
        if (plan) checks.push({ outIndex: n, rotation: pg.vp.rotation, boxes: bx, streamNumber: ref.objectNumber, pageNumber: n + 1 });
      }
      const P = (x: number, y: number) => pg.vp.convertToPdfPoint(x, y);
      for (const a of pg.annots) {
        const [x1, y1] = P(a.x, a.y), [x2, y2] = P(a.x + a.w, a.y + a.h);
        p.drawRectangle({ x: Math.min(x1, x2), y: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1), color: PDFLib.rgb(0, 0, 0), opacity: 1 });
      }
    }
    if (blackout) RD.scrub(out);
    const bytes = await out.save();
    await RD.verify(bytes, checks);
    return bytes as Uint8Array;
  } finally { doc.destroy(); }
}

async function pageText(bytes: Uint8Array, n = 1) {
  const doc = await pdfjsLib.getDocument({ data: bytes.slice(), isEvalSupported: false }).promise;
  try { return (await (await doc.getPage(n)).getTextContent()).items.map((i: any) => i.str).join('|'); } finally { doc.destroy(); }
}
// Everything a reader of the file could get at: the raw bytes, every stream decoded, every dictionary.
async function everything(bytes: Uint8Array) {
  const lib = await PDFLib.PDFDocument.load(bytes, { ignoreEncryption: true });
  const parts = [Buffer.from(bytes).toString('latin1')];
  for (const [, o] of lib.context.enumerateIndirectObjects()) {
    if (o instanceof PDFLib.PDFRawStream) {
      parts.push(o.dict.toString());
      try { parts.push(Buffer.from(PDFLib.decodePDFRawStream(o).decode()).toString('latin1')); } catch { /* not decodable */ }
    } else parts.push(o.toString());
  }
  return parts.join('\n');
}
// The decoded content streams of a page of the saved file.
async function contentOf(bytes: Uint8Array, n = 0) {
  const lib = await PDFLib.PDFDocument.load(bytes);
  const c = lib.getPage(n).node.Contents();
  const refs = c instanceof PDFLib.PDFArray ? c.asArray() : [c];
  return refs.map((r: any) => Buffer.from(PDFLib.decodePDFRawStream(lib.context.lookup(r)).decode()).toString('latin1')).join('\n');
}
const hex = (s: string) => Buffer.from(s, 'latin1').toString('hex');
async function assertGone(bytes: Uint8Array, secret: string, codesHex = hex(secret)) {
  const all = await everything(bytes);
  assert.ok(!all.includes(secret), `"${secret}" is still in the file`);
  assert.ok(!all.toLowerCase().includes(codesHex.toLowerCase()), `"${secret}" is still in the file as hex`);
}
const refuses = (kind: string) => (err: any) => { assert.equal(err?.blackOut, kind, String(err)); return true; };

// "Name: " is 37.2 wide in Helvetica 12 from x 72, so "Secret" spans about 109 to 146
const LINE = 'BT /F1 12 Tf 72 700 Td (Name: Secret) Tj ET BT /F1 12 Tf 72 650 Td (Keep this line) Tj ET';
const OVER_SECRET: Box = [110, 695, 160, 712];

export type { Obj, Box, Plan };
export { require, here, G, RD, RP, te, PDFLib, pdfjsLib, analyzePageText, rewritePageText, L, stream, body, xrefTable, makePdf, appendUpdate, HELV, onePage, save, pageText, everything, contentOf, hex, assertGone, refuses, LINE, OVER_SECRET };
