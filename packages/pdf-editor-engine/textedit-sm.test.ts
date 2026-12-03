// Text edits and Black out as a state machine over Save and reopen: seeded files with lines in the three standard fonts,
// drawn with Tj or with TJ and kerning, get random retypes (letters, digits, spaces, accents and the odd bracket or
// backslash) and Black out boxes over whole lines, then go through the Save path (blackout-kit.ts mirrors buildPdf) and are
// read back by PDF.js. Then the saved file is opened again and edited again. After each Save: every line reads as the model
// says, in order; a retyped line shows only its new text; a line under a box is gone from the whole file, old and new text
// alike (an edit on a covered line is dropped); nothing else is lost.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makePdf, stream, save, pdfjsLib, everything } from './blackout-kit.ts';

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

const FONTS = ['Helvetica', 'Times-Roman', 'Courier'];
const ESC = (s: string) => s.replace(/[\\()]/g, (c) => `\\${c}`);
type Line = { y: number; text: string };

// One page per entry; each line is unique (it carries its page and line number), 40 points apart.
function makeDoc(r: R, pages: Line[][]) {
  const fonts = FONTS.map((f) => `<< /Type /Font /Subtype /Type1 /BaseFont /${f} /Encoding /WinAnsiEncoding >>`);
  const objs: (string | Buffer)[] = ['<< /Type /Catalog /Pages 2 0 R >>', '', ...fonts];
  const kids: string[] = [];
  pages.forEach((lines) => {
    const num = objs.length + 1;
    kids.push(`${num} 0 R`);
    const content = lines.map((l) => {
      const f = `/F${1 + r.int(3)} 12 Tf`;
      if (r.chance(0.5)) return `BT ${f} 72 ${l.y} Td (${ESC(l.text)}) Tj ET`;
      // TJ with a kern inside, split at a random place
      const cut = 1 + r.int(Math.max(1, l.text.length - 1));
      return `BT ${f} 72 ${l.y} Td [(${ESC(l.text.slice(0, cut))}) ${r.pick([-20, 0, 15])} (${ESC(l.text.slice(cut))})] TJ ET`;
    }).join('\n');
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> >> /Contents ${num + 1} 0 R >>`);
    objs.push(stream('', content));
  });
  objs[1] = `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${pages.length} >>`;
  return makePdf(objs);
}

async function lineTexts(bytes: Uint8Array) {
  const doc = await pdfjsLib.getDocument({ data: bytes.slice(), isEvalSupported: false }).promise;
  try {
    const out: string[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const items = (await (await doc.getPage(n)).getTextContent()).items.filter((i: any) => typeof i.str === 'string');
      // one entry per baseline, top to bottom, the pieces joined left to right
      const rows = new Map<number, { x: number; s: string }[]>();
      for (const i of items as any[]) {
        const y = Math.round(i.transform[5]);
        if (!rows.has(y)) rows.set(y, []);
        rows.get(y)!.push({ x: i.transform[4], s: i.str });
      }
      out.push([...rows.entries()].sort((a, b) => b[0] - a[0]).map(([, parts]) => parts.sort((a, b) => a.x - b.x).map((p) => p.s).join('').replace(/\s+/g, ' ').trim()).filter((s) => s !== '').join(' / '));
    }
    return out;
  } finally { doc.destroy(); }
}

const CHARS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789      éüñ()\\';
const word = (r: R, n: number) => Array.from({ length: n }, () => r.pick([...CHARS])).join('').replace(/\s+/g, ' ').trim() || 'x';

const stats = { edits: 0, boxes: 0, checkedGone: 0 };
async function run(seed: number) {
  const r = rng(seed);
  // the model: each page's lines; `gone` lines were under a box
  const pages: { y: number; text: string; gone: boolean }[][] = Array.from({ length: 1 + r.int(2) }, (_, p) =>
    Array.from({ length: 2 + r.int(4) }, (_, k) => ({ y: 700 - 40 * k, text: `P${p}L${k} ${word(r, 3 + r.int(10))}`, gone: false })),
  );
  let bytes = makeDoc(r, pages.map((ls) => ls.map((l) => ({ y: l.y, text: l.text }))));
  const removed: string[] = [];
  for (let round = 0; round < 2; round++) {
    const edits: [number, string, string][] = [];
    const boxes: Record<number, [number, number, number, number][]> = {};
    const steps: string[] = [];
    pages.forEach((lines, p) => lines.forEach((l) => {
      if (l.gone) return;
      const box = r.chance(0.15);
      if (r.chance(0.4)) {
        const to = `${l.text.slice(0, 4)} ${word(r, 1 + r.int(14))}`;
        edits.push([p, l.text, to]);
        steps.push(`p${p} "${l.text}" -> "${to}"`);
        if (!box) l.text = to;
        else removed.push(to);
      }
      if (box) {
        (boxes[p] ??= []).push([60, l.y - 4, 600, l.y + 12]);
        steps.push(`box p${p} "${l.text}"`);
        removed.push(l.text);
        l.gone = true;
      }
    }));
    const label = `seed ${seed} round ${round}: ${steps.join('; ')}`;
    stats.edits += edits.length;
    stats.boxes += Object.values(boxes).flat().length;
    try {
      bytes = await save(bytes, { edits, boxes });
    } catch (e) {
      assert.fail(`${label}: Save failed: ${String(e)}`);
    }
    const want = pages.map((ls) => ls.filter((l) => !l.gone).map((l) => l.text.replace(/\s+/g, ' ').trim()).join(' / '));
    assert.deepEqual(await lineTexts(bytes), want, label);
    if (removed.length) {
      const all = await everything(bytes);
      // only the part after the line's own label: the label itself may still be on another line
      for (const t of removed) {
        // the longest run of letters and digits after the label (brackets and backslashes are escaped in the file)
        const tail = (t.slice(t.indexOf(' ') + 1).match(/[A-Za-z0-9]+/g) ?? []).sort((a, b) => b.length - a.length)[0] ?? '';
        if (tail.length < 4 || want.some((w) => w.includes(tail))) continue;
        stats.checkedGone++;
        assert.ok(!all.includes(tail), `${label}: "${tail}" is still in the file`);
      }
    }
  }
}

test('text edit state machine: retypes and Black out boxes survive Save, reopen and a second round', async () => {
  for (let seed = 1; seed <= 120; seed++) await run(seed);
  assert.ok(stats.edits > 200 && stats.boxes > 60 && stats.checkedGone > 60, JSON.stringify(stats));
});
