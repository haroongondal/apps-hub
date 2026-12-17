// Page edits as a state machine: seeded random files (links between their pages, nested bookmarks open and closed, a page's
// own /Rotate, some not a multiple of 90) go through random owner steps (move up or down, turn left or right, delete,
// merge another file, open a new one), then the Save path of core.js (buildPdf, mirrored as in pages.test.ts) and a read
// back through PDF.js. After every Save: the pages are the model's, in its order, turned as the model says; every link
// lands on the copy of its page or is gone with it; bookmarks follow their pages, a deleted page's bookmark gives way to its
// sections, and each /Count is what the PDF spec says; no deleted page is left in the file. Saving the saved file again
// with no edits changes nothing (the round trip).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const here = (f: string) => new URL(f, import.meta.url).pathname;
const G = globalThis as any;
G.PDFLib ??= require('./vendor/pdf-lib.min.js');
G.pdfjsLib ??= require('./vendor/pdf.min.js');
G.pdfjsLib.GlobalWorkerOptions.workerSrc = here('./vendor/pdf.worker.min.js');
const { PDFLib, pdfjsLib } = G;
const RP = require('./pages.js');
const log = console.log;
console.log = (...a: unknown[]) => { if (!/^Warning: /.test(String(a[0]))) log(...a); };

function rng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { int: (n: number) => Math.floor(next() * n), pick: <T>(xs: readonly T[]) => xs[Math.floor(next() * xs.length)], chance: (p: number) => next() < p };
}
type R = ReturnType<typeof rng>;

// ---- a random source file: object numbers are assigned up front so links and bookmarks can point anywhere ----
type Mark = { title: string; page: number | null; open: boolean; kids: Mark[] };
type Source = { bytes: Uint8Array; tag: string; pages: number; own: number[]; links: number[][]; marks: Mark[] };

function makeSource(r: R, tag: string): Source {
  const n = 1 + r.int(5);
  const own = Array.from({ length: n }, () => r.pick([0, 0, 0, 90, 180, 270, -90, 450, 45]));
  const links = Array.from({ length: n }, () => Array.from({ length: r.int(3) }, () => r.int(n)));
  let k = 0;
  const tree = (depth: number): Mark[] =>
    Array.from({ length: depth === 0 ? 1 + r.int(3) : r.chance(0.5) ? r.int(3) : 0 }, () => ({
      title: `${tag}.${k++}`,
      page: r.chance(0.1) ? null : r.int(n),
      open: r.chance(0.5),
      kids: depth < 2 ? tree(depth + 1) : [],
    }));
  const marks = r.chance(0.8) ? tree(0) : [];
  // 1 catalog, 2 pages, 3 font, 4 outline root, then page i at 5 + 2i and its content after it, then links, then bookmarks
  const pageObj = (i: number) => 5 + 2 * i;
  const objs: string[] = [];
  const linkObjs: string[] = [];
  const markObjs = new Map<number, string>();
  const firstLink = 5 + 2 * n;
  const linkCount = links.reduce((s, l) => s + l.length, 0);
  let nextMark = firstLink + linkCount;
  const pageLinks: number[][] = links.map((list) =>
    list.map((to, j) => {
      const num = firstLink + linkObjs.length;
      linkObjs.push(
        j % 2 === 0
          ? `<< /Type /Annot /Subtype /Link /Rect [72 ${100 + 30 * j} 200 ${120 + 30 * j}] /Border [0 0 0] /Dest [${pageObj(to)} 0 R /XYZ 0 792 0] >>`
          : `<< /Type /Annot /Subtype /Link /Rect [72 ${100 + 30 * j} 200 ${120 + 30 * j}] /A << /S /GoTo /D [${pageObj(to)} 0 R /Fit] >> >>`,
      );
      return num;
    }),
  );
  const visibleOf = (m: Mark): number => m.kids.reduce((s, c) => s + 1 + (c.open ? visibleOf(c) : 0), 0);
  // Writes a list of bookmarks under `parent`, returning their object numbers.
  const writeMarks = (list: Mark[], parent: number): number[] => {
    const nums = list.map(() => nextMark++);
    list.forEach((m, i) => {
      const kids = writeMarks(m.kids, nums[i]);
      const parts = [`/Title (${m.title})`, `/Parent ${parent} 0 R`];
      if (i > 0) parts.push(`/Prev ${nums[i - 1]} 0 R`);
      if (i < nums.length - 1) parts.push(`/Next ${nums[i + 1]} 0 R`);
      parts.push(m.page === null ? '/A << /S /URI /URI (https://example.com/) >>' : `/Dest [${pageObj(m.page)} 0 R /Fit]`);
      if (kids.length) parts.push(`/First ${kids[0]} 0 R /Last ${kids[kids.length - 1]} 0 R /Count ${m.open ? visibleOf(m) : -visibleOf(m)}`);
      markObjs.set(nums[i], `<< ${parts.join(' ')} >>`);
    });
    return nums;
  };
  const top = writeMarks(marks, 4);
  objs.push(`<< /Type /Catalog /Pages 2 0 R ${top.length ? '/Outlines 4 0 R' : ''} >>`);
  objs.push(`<< /Type /Pages /Kids [${Array.from({ length: n }, (_, i) => `${pageObj(i)} 0 R`).join(' ')}] /Count ${n} >>`);
  objs.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const topVisible = marks.reduce((s, m) => s + 1 + (m.open ? visibleOf(m) : 0), 0);
  objs.push(top.length ? `<< /Type /Outlines /First ${top[0]} 0 R /Last ${top[top.length - 1]} 0 R /Count ${topVisible} >>` : '<< >>');
  for (let i = 0; i < n; i++) {
    const annots = pageLinks[i].length ? `/Annots [${pageLinks[i].map((x) => `${x} 0 R`).join(' ')}]` : '';
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Rotate ${own[i]} /Resources << /Font << /F1 3 0 R >> >> /Contents ${pageObj(i) + 1} 0 R ${annots} >>`);
    const data = `BT /F1 12 Tf 72 700 Td (${tag}P${i}) Tj ET`;
    objs.push(`<< /Length ${data.length} >>\nstream\n${data}\nendstream`);
  }
  const all = [...objs, ...linkObjs, ...[...markObjs.keys()].sort((a, b) => a - b).map((k) => markObjs.get(k)!)];
  assert.equal(all.length, nextMark - 1);
  let s = '%PDF-1.7\n';
  const offs = all.map((o, i) => {
    const at = s.length;
    s += `${i + 1} 0 obj\n${o}\nendobj\n`;
    return at;
  });
  const x = s.length;
  s += `xref\n0 ${all.length + 1}\n0000000000 65535 f \n${offs.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  s += `trailer\n<< /Size ${all.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`;
  return { bytes: new Uint8Array(Buffer.from(s, 'latin1')), tag, pages: n, own, links, marks };
}

// ---- the Save path of core.js (buildPdf) for page edits ----
type Pg = { src: number; index: number; rot: number };
async function save(sources: Uint8Array[], order: Pg[]) {
  const out = await PDFLib.PDFDocument.create();
  const forms: any[] = [], outlines: any[] = [];
  const copied = await Promise.all(sources.map(async (bytes, src) => {
    const lib = await PDFLib.PDFDocument.load(bytes, { ignoreEncryption: true });
    const idx = order.filter((p) => p.src === src).map((p) => p.index);
    const cp = await RP.copyPagesLinked(out, lib, idx, { form: true, outline: true });
    forms[src] = cp.form;
    outlines[src] = cp.outline;
    return new Map(idx.map((i: number, k: number) => [i, cp[k]]));
  }));
  for (const pg of order) {
    const p = copied[pg.src].get(pg.index);
    out.addPage(p);
    RP.turnPage(p, pg.rot);
  }
  RP.addForm(out, forms);
  RP.addOutline(out, outlines);
  return (await out.save()) as Uint8Array;
}

// ---- what the saved file says, read by PDF.js ----
type Read = { texts: string[]; rotations: number[]; links: (number | null)[][]; marks: string[]; counts: string[]; pageObjects: number };
async function readBack(bytes: Uint8Array): Promise<Read> {
  const doc = await pdfjsLib.getDocument({ data: bytes.slice(), isEvalSupported: false }).promise;
  try {
    const texts: string[] = [], rotations: number[] = [], links: (number | null)[][] = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      texts.push((await page.getTextContent()).items.map((t: any) => t.str).join(''));
      rotations.push(page.rotate);
      const annots = (await page.getAnnotations()).filter((a: any) => a.subtype === 'Link');
      links.push(await Promise.all(annots.map(async (a: any) => {
        const dest = Array.isArray(a.dest) ? a.dest : null;
        if (!dest || !dest[0] || typeof dest[0] !== 'object') return null;
        try { return (await doc.getPageIndex(dest[0])) + 1; } catch { return null; }
      })));
    }
    const marks: string[] = [], counts: string[] = [];
    const walk = async (items: any[] | null, depth: number) => {
      for (const it of items ?? []) {
        let page: number | null = null;
        if (Array.isArray(it.dest) && it.dest[0] && typeof it.dest[0] === 'object') page = (await doc.getPageIndex(it.dest[0])) + 1;
        marks.push(`${'  '.repeat(depth)}${it.title}${page !== null ? ` @${page}` : ''}${it.url ? ' url' : ''}`);
        const visible = (list: any[]): number => list.reduce((s, c) => s + 1 + (c.count > 0 ? visible(c.items) : 0), 0);
        if (it.items.length) counts.push(`${it.title} ${it.count} ${it.count > 0 ? '' : '-'}${visible(it.items)}`);
        await walk(it.items, depth + 1);
      }
    };
    await walk(await doc.getOutline(), 0);
    const lib = await PDFLib.PDFDocument.load(bytes);
    let pageObjects = 0;
    for (const [, o] of lib.context.enumerateIndirectObjects()) {
      if (o instanceof PDFLib.PDFDict && o.get(PDFLib.PDFName.of('Type')) === PDFLib.PDFName.of('Page')) pageObjects++;
    }
    return { texts, rotations, links, marks, counts, pageObjects };
  } finally { doc.destroy(); }
}

// ---- what the model says the saved file holds ----
const base = (own: number) => (own % 90 === 0 ? ((own % 360) + 360) % 360 : 0);
function expected(sources: Source[], order: Pg[]): Omit<Read, 'counts'> {
  const at = new Map(order.map((p, k) => [`${p.src}/${p.index}`, k + 1]));
  const marks: string[] = [];
  const walk = (list: Mark[], src: number, depth: number) => {
    for (const m of list) {
      const page = m.page === null ? null : at.get(`${src}/${m.page}`);
      if (page === undefined) { walk(m.kids, src, depth); continue; }
      marks.push(`${'  '.repeat(depth)}${m.title}${page !== null ? ` @${page}` : ' url'}`);
      walk(m.kids, src, depth + 1);
    }
  };
  sources.forEach((s, src) => walk(s.marks, src, 0));
  return {
    texts: order.map((p) => `${sources[p.src].tag}P${p.index}`),
    rotations: order.map((p) => (base(sources[p.src].own[p.index]) + p.rot) % 360),
    links: order.map((p) => sources[p.src].links[p.index].map((to) => at.get(`${p.src}/${to}`) ?? null)),
    marks,
    pageObjects: order.length,
  };
}

// A closed bookmark's /Count is minus the number of its descendants that would show if it were opened (PDF 2.0 12.3.3).
const countsOk = (r: Read) => r.counts.filter((c) => {
  const [, count, want] = c.split(' ');
  return Number(count) !== Number(want);
});

const stats = { saves: 0, links: 0 };
async function run(seed: number) {
  const r = rng(seed);
  let tags = 0;
  const fresh = () => makeSource(r, String.fromCharCode(65 + (tags++ % 26)));
  let sources: Source[] = [fresh()];
  let order: Pg[] = Array.from({ length: sources[0].pages }, (_, index) => ({ src: 0, index, rot: 0 }));
  const steps: string[] = [];
  for (let step = 0; step < 8; step++) {
    const op = r.int(10);
    const n = r.int(order.length);
    if (op <= 1 && n > 0) { [order[n - 1], order[n]] = [order[n], order[n - 1]]; steps.push(`up ${n}`); }
    else if (op === 2 && n < order.length - 1) { [order[n], order[n + 1]] = [order[n + 1], order[n]]; steps.push(`down ${n}`); }
    else if (op === 3) { order[n].rot = (order[n].rot + 90) % 360; steps.push(`right ${n}`); }
    else if (op === 4) { order[n].rot = (order[n].rot + 270) % 360; steps.push(`left ${n}`); }
    else if (op <= 6 && order.length > 1) { order.splice(n, 1); steps.push(`delete ${n}`); }
    else if (op === 7 && sources.length < 3) {
      const s = fresh();
      sources.push(s);
      order.push(...Array.from({ length: s.pages }, (_, index) => ({ src: sources.length - 1, index, rot: 0 })));
      steps.push('merge');
    } else if (op === 8 && r.chance(0.3)) {
      sources = [fresh()];
      order = Array.from({ length: sources[0].pages }, (_, index) => ({ src: 0, index, rot: 0 }));
      steps.push('open');
    } else continue;
    if (!r.chance(0.35) && step < 7) continue;
    const label = `seed ${seed} after ${steps.join(', ')}`;
    stats.saves++;
    stats.links += order.reduce((n, p) => n + sources[p.src].links[p.index].length, 0);
    const bytes = await save(sources.map((s) => s.bytes), order);
    const got = await readBack(bytes);
    const want = expected(sources, order);
    assert.deepEqual({ ...got, counts: undefined }, { ...want, counts: undefined }, label);
    assert.deepEqual(countsOk(got), [], `${label}: bookmark counts`);
    // the round trip: the saved file, opened and saved with no edits, is the same document
    const again = await readBack(await save([bytes], order.map((_, index) => ({ src: 0, index, rot: 0 }))));
    assert.deepEqual(again, got, `${label}: saved again`);
  }
}

test('page edits state machine: order, turns, links, bookmarks and their counts survive Save and a second Save', async () => {
  for (let seed = 1; seed <= 200; seed++) await run(seed);
  assert.ok(stats.saves > 300 && stats.links > 1000, JSON.stringify(stats));
});

// Undo as core.js does it (add pushes [page, item]; Delete and a page delete leave hist alone), against a model that keeps
// every added item in order: an Undo takes back the newest item the owner can still see, or does nothing.
test('undo state machine: each Undo takes back the newest visible item, whatever was deleted or moved in between', () => {
  for (let seed = 1; seed <= 500; seed++) {
    const r = rng(seed);
    type P = { id: number; annots: object[] };
    const pages: P[] = Array.from({ length: 1 + r.int(4) }, (_, id) => ({ id, annots: [] }));
    const hist: [P, object][] = [];
    const added: { pg: P; a: object }[] = [];
    for (let step = 0; step < 40; step++) {
      const op = r.int(10);
      if (op <= 3) {
        const pg = r.pick(pages), a = { step };
        pg.annots.push(a); hist.push([pg, a]); added.push({ pg, a });
      } else if (op === 4) {
        const pg = r.pick(pages);
        if (pg.annots.length) { const a = r.pick(pg.annots); pg.annots = pg.annots.filter((x) => x !== a); }
      } else if (op === 5 && pages.length > 1) {
        pages.splice(r.int(pages.length), 1);
      } else if (op === 6 && pages.length > 1) {
        const n = 1 + r.int(pages.length - 1);
        [pages[n - 1], pages[n]] = [pages[n], pages[n - 1]];
      } else {
        const visible = added.filter(({ pg, a }) => pages.includes(pg) && pg.annots.includes(a));
        const want = visible[visible.length - 1] ?? null;
        const step2 = RP.undoTarget(hist, pages);
        assert.deepEqual(step2 && { pg: step2[0], a: step2[1] }, want, `seed ${seed} step ${step}`);
        if (step2) step2[0].annots = step2[0].annots.filter((x: object) => x !== step2[1]);
      }
    }
  }
});
