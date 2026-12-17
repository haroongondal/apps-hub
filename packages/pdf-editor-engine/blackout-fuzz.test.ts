// Fuzzing Save with a Black out box: hand-made PDFs from blackout-kit.ts, mutated with a fixed seed
// (flip, cut, repeat or insert bytes, splice two files). Every input must either save and reopen with
// no text left under the box, or be refused with an Error (a Black out refusal, or one the editor shows
// through saveFailureMessage). It must never hang, and never keep the secret it showed under the box.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  require, RD, te, PDFLib, pdfjsLib, makePdf, onePage, save, contentOf, LINE, OVER_SECRET,
} from './blackout-kit.ts';
import type { Box } from './blackout-kit.ts';

const AR = require('./arabic-text.js');

// mulberry32: small, fixed and the same on every machine
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TOKENS = ['0', '-1', '999999999', '1e308', '/F1', '/Rotate 90', 'BT', 'ET', 'Tj', 'TJ', '[', ']', '(', ')', '<', '>',
  '<<', '>>', 'R', 'obj', 'endobj', 'stream', 'endstream', 'xref', 'trailer', 'startxref', '%%EOF', 'q', 'Q', 'cm',
  '12 Tf', '3 Tr', '(Secret)', '\\', '\n', '\r', ' ', '/Length 0', '/Filter /FlateDecode', '1 0 R', '4 0 R', 'null'];

function mutate(src: Uint8Array, other: Uint8Array, r: () => number): Uint8Array {
  const b = Buffer.from(src);
  const at = (n: number) => Math.floor(r() * n);
  const rounds = 1 + at(3);
  let out = b;
  for (let k = 0; k < rounds; k++) {
    const n = out.length;
    const i = at(n), len = 1 + at(Math.min(64, n - i));
    switch (at(6)) {
      case 0: { const c = Buffer.from(out); c[i] ^= 1 << at(8); out = c; break; } // flip a bit
      case 1: out = Buffer.concat([out.subarray(0, i), out.subarray(i + len)]); break; // cut
      case 2: out = Buffer.concat([out.subarray(0, i + len), out.subarray(i, i + len), out.subarray(i + len)]); break; // repeat
      case 3: out = Buffer.concat([out.subarray(0, i), Buffer.from(TOKENS[at(TOKENS.length)], 'latin1'), out.subarray(i)]); break; // insert a token
      case 4: { const c = Buffer.from(out); for (let j = 0; j < len && i + j < n; j++) c[i + j] = at(256); out = c; break; } // random bytes
      default: { const o = Buffer.from(other); const j = at(o.length); out = Buffer.concat([out.subarray(0, i), o.subarray(j)]); } // splice
    }
  }
  return new Uint8Array(out);
}

// The text PDF.js reads on page 1, with the user-space corners of each item.
async function items(bytes: Uint8Array) {
  const doc = await pdfjsLib.getDocument({ data: bytes.slice(), isEvalSupported: false }).promise;
  try {
    const page = await doc.getPage(1);
    const tc = await page.getTextContent();
    return tc.items.filter((i: any) => typeof i.str === 'string').map((i: any) => {
      const [a, b, c, d, e, f] = i.transform as number[];
      const na = Math.hypot(a, b) || 1, nc = Math.hypot(c, d) || 1;
      const dx = [a / na, b / na], up = [c / nc, d / nc];
      const pts = [[0, 0], [i.width, 0], [0, i.height], [i.width, i.height]].map(([w, h]) => [e + dx[0] * w + up[0] * h, f + dx[1] * w + up[1] * h]);
      const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
      return { str: i.str as string, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] as Box };
    });
  } finally { doc.destroy(); }
}
const inside = (r: Box, box: Box, e = 0.5) =>
  [...r, ...box].every(Number.isFinite) && r[0] < box[2] - e && r[2] > box[0] + e && r[1] < box[3] - e && r[3] > box[1] + e;

const within = <T,>(p: Promise<T>, ms: number) => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([p, new Promise<T>((_, no) => { timer = setTimeout(() => no(Object.assign(new Error('hung'), { hung: true })), ms); })]).finally(() => clearTimeout(timer));
};

type Outcome = { saved: boolean; kind: string };
async function check(src: Uint8Array, box: Box, label: string, { secret = true, slack = 0.5 } = {}): Promise<Outcome> {
  // what the source shows under the box (when PDF.js can read it at all)
  let shown: Array<{ str: string; box: Box }> = [];
  try { shown = await within(items(src), 5000); } catch (err: any) { if (err?.hung) assert.fail(`${label}: reading the source hung`); }
  const secretUnder = shown.some(i => /Secret|ecre/.test(i.str) && inside(i.box, box)) && shown.every(i => !/Secret|ecre/.test(i.str) || inside(i.box, box));
  let out: Uint8Array;
  try {
    out = await within(save(src, { boxes: { 0: [box] } }), 5000);
  } catch (err: any) {
    assert.ok(!err?.hung, `${label}: Save hung`);
    assert.ok(err instanceof Error, `${label}: Save threw a non-Error ${String(err)}`);
    if (err.blackOut) {
      assert.equal(err.message, RD.MESSAGES[err.blackOut], `${label}: refusal without its message`);
      return { saved: false, kind: `blackOut:${err.blackOut}` };
    }
    // the editor shows only a plain message; the raw text never reaches the owner
    assert.match(AR.saveFailureMessage(err), /^Save failed: /);
    // a slip in Black out's own code is a bug, not a refusal of a bad file
    const top = String(err.stack).split('\n').find(l => /^\s+at /.test(l)) ?? '';
    assert.ok(!(err instanceof TypeError || err instanceof RangeError) || !/(redact|textedit)\.js:\d+/.test(top), `${label}: crash in Black out: ${err.stack}`);
    return { saved: false, kind: err.constructor?.name ?? 'Error' };
  }
  // it saved: it must reopen, and nothing PDF.js reads may sit under the box
  const after = await within(items(out), 5000);
  await PDFLib.PDFDocument.load(out);
  const left = after.filter(i => i.str.trim() && inside(i.box, box, slack));
  assert.deepEqual(left.map(i => i.str), [], `${label}: text left under the box`);
  if (secret && secretUnder) {
    // no text operator of the saved page still shows it (bytes no operator shows, such as an unterminated
    // string at the end of a broken stream, are not text)
    const ops = te.lexContent(new Uint8Array(Buffer.from(await contentOf(out), 'latin1')));
    const shown = ops.filter((o: any) => ['Tj', 'TJ', "'", '"'].includes(o.op))
      .map((o: any) => o.args.flat().filter((a: any) => a?.str).map((a: any) => Buffer.from(a.str).toString('latin1')).join(''));
    assert.deepEqual(shown.filter((t: string) => /Secret|ecre/.test(t)), [], `${label}: the secret shown under the box is still drawn in the file`);
  }
  return { saved: true, kind: 'saved' };
}

const BASES: Array<[string, () => Promise<Uint8Array>]> = [
  ['plain', async () => makePdf(onePage(LINE))],
  ['kerned', async () => makePdf(onePage('BT /F1 12 Tf 72 700 Td [(Name: ) -20 (Se) 15 (c) -5.5 (r) 30 (et)] TJ ET BT /F1 12 Tf 72 650 Td (Keep) Tj ET'))],
  ['broken xref', async () => makePdf(onePage(LINE), '/Root 1 0 R', { brokenXref: true })],
  ['object streams', async () => (await PDFLib.PDFDocument.load(makePdf(onePage(LINE)))).save({ useObjectStreams: true })],
  ['flate', async () => { const d = await PDFLib.PDFDocument.load(makePdf(onePage(LINE))); return d.save(); }],
];

test('Save with a Black out box on mutated PDFs saves cleanly or refuses, and never hangs or keeps the secret', async () => {
  const quiet = { log: console.log, warn: console.warn, error: console.error };
  console.log = console.warn = console.error = () => {};
  const tally = new Map<string, number>();
  try {
    const bases = await Promise.all(BASES.map(async ([n, f]) => [n, await f()] as const));
    const r = rng(0x16f2);
    const started = Date.now();
    const N = 900;
    for (let k = 0; k < N; k++) {
      const [name, base] = bases[k % bases.length];
      const other = bases[Math.floor(r() * bases.length)][1];
      const src = mutate(base, other, r);
      const o = await check(src, OVER_SECRET, `#${k} (${name}, seed 0x16f2)`);
      tally.set(o.kind, (tally.get(o.kind) ?? 0) + 1);
    }
    assert.ok(Date.now() - started < 60000, 'the run stays bounded');
  } finally { Object.assign(console, quiet); }
  // the mutations reach both sides: some files still save, some are refused
  assert.ok((tally.get('saved') ?? 0) > 20, JSON.stringify([...tally]));
  assert.ok(tally.size > 1, JSON.stringify([...tally]));
});

// Content streams built from the grammar of text operators, around the box: odd sizes, spacing, rise,
// render modes and kerning, and now and then an operand too many or too few. Where PDF.js puts a glyph
// and where Black out thinks it is must agree, or Save refuses. Left out, as blackout.test.ts covers them:
// text that is scaled or turned (cm, Tm, Tz) or has a negative size. There PDF.js's text positions do not
// scale or turn character and word spacing, unlike the PDF rules that Black out follows (so Black out refuses
// Tz, scaled spacing and a negative size under the box), and each text item gets one upright box, too coarse
// for turned text. Even upright, its spacing can be a point off
// the rules, so a glyph may reach 2 points into the box.
function contentFrom(r: () => number) {
  const at = (n: number) => Math.floor(r() * n);
  const pick = <T,>(xs: T[]) => xs[at(xs.length)];
  const num = () => pick([0, 1, -1, 0.5, 2, 12, 100, 110, 700, -700, 1e-3, 3.25]);
  const str = () => pick(['(Secret)', '(Name: )', '(x)', '(W W)', '(\\(S\\))', '(\\123ecret)', '<536563726574>', '()', '(Se\\\ncret)']);
  const parts: string[] = [];
  let depth = 0;
  for (let k = 0, n = 2 + at(6); k < n; k++) {
    if (r() < 0.2) { parts.push('q'); depth++; }
    if (r() < 0.2) parts.push(`1 0 0 1 ${pick([0, -36, 10])} ${pick([0, -50, 5])} cm`);
    parts.push('BT', `/F1 ${pick([12, 12, 12, 0, 1, 6, 30])} Tf`);
    for (let j = 0, m = 1 + at(5); j < m; j++) {
      const op = at(12);
      if (op === 0) parts.push(`${pick([60, 72, 100, 110, 130])} ${pick([690, 700, 705, 650])} Td`);
      else if (op === 1) parts.push(`1 0 0 1 ${pick([72, 110, 140])} ${pick([700, 698])} Tm`);
      else if (op === 2) parts.push(`${num()} ${pick(['Tc', 'Tw', 'Ts', 'TL'])}`);
      else if (op === 4) parts.push(`${at(8)} Tr`);
      else if (op === 5) parts.push(`[${str()} ${num() * 10} ${str()} ${pick(['', '-250 ', '1000 '])}${str()}] TJ`);
      else if (op === 6) parts.push(`${str()} '`, 'T*');
      else if (op === 7) parts.push(`${num()} ${num()} ${str()} "`);
      else if (op === 8) parts.push(`${pick([0, 12, -14])} ${pick([0, 14, -14])} TD`);
      else parts.push(`${str()} Tj`);
      // now and then an operand too many or too few
      if (r() < 0.03) { const i = parts.length - 1; parts[i] = r() < 0.5 ? `${num()} ${parts[i]}` : parts[i].replace(/^\S+ /, ''); }
    }
    parts.push('ET');
    if (depth && r() < 0.5) { parts.push('Q'); depth--; }
  }
  while (depth--) parts.push('Q');
  return parts.join('\n');
}

test('Save with a Black out box on generated text operators leaves nothing PDF.js draws under the box', async () => {
  const quiet = { log: console.log, warn: console.warn, error: console.error };
  console.log = console.warn = console.error = () => {};
  const tally = new Map<string, number>();
  try {
    const r = rng(0x5ec2e7);
    for (let k = 0; k < 300; k++) {
      const c = contentFrom(r);
      const box: Box = r() < 0.5 ? OVER_SECRET : [90 + Math.floor(r() * 60), 680 + Math.floor(r() * 20), 160 + Math.floor(r() * 100), 712 + Math.floor(r() * 30)];
      const o = await check(makePdf(onePage(c)), box, `#${k} ${JSON.stringify(c)} box ${box}`, { secret: false, slack: 2 });
      tally.set(o.kind, (tally.get(o.kind) ?? 0) + 1);
    }
  } finally { Object.assign(console, quiet); }
  assert.ok((tally.get('saved') ?? 0) > 100, JSON.stringify([...tally]));
});
