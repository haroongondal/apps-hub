// Black out and text editing end to end under node: the vendored PDF.js and pdf-lib, textedit.js
// and redact.js run on hand-made PDFs through the same steps as buildPdf in core.js (blackout-kit.ts
// mirrors it). Each test checks the saved bytes, not only the plan.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import {
  require, here, G, RD, RP, te, PDFLib, pdfjsLib, analyzePageText, rewritePageText, L, stream, body, makePdf, appendUpdate,
  HELV, onePage, save, pageText, everything, contentOf, hex, assertGone, refuses, LINE, OVER_SECRET,
} from './blackout-kit.ts';
import type { Obj, Box } from './blackout-kit.ts';


test('a Tj under the box loses only the covered glyphs, in the file as well as on the page', async () => {
  const out = await save(makePdf(onePage(LINE)), { boxes: { 0: [OVER_SECRET] } });
  const text = await pageText(out);
  assert.match(text, /Name:/);
  assert.match(text, /Keep this line/);
  assert.doesNotMatch(text, /Secret|ecre/);
  await assertGone(out, 'Secret');
});

test('a TJ with kerning between the letters of the secret loses them all', async () => {
  const c = 'BT /F1 12 Tf 72 700 Td [(Name: ) -20 (Se) 15 (c) -5.5 (r) 30 (et)] TJ ET BT /F1 12 Tf 72 650 Td (Keep) Tj ET';
  const out = await save(makePdf(onePage(c)), { boxes: { 0: [OVER_SECRET] } });
  assert.doesNotMatch(await pageText(out), /S|c|r|t/);
  const content = await contentOf(out);
  for (const piece of ['(Se)', '(et)', '(c)', '(r)', hex('Se'), hex('et')]) assert.ok(!content.includes(piece), piece);
  await assertGone(out, 'Secret');
});

test("' and \" with spacing, Ts and invisible (OCR) text are all removed (Tz under the box is refused, below)", async () => {
  const c = [
    'BT /F1 12 Tf 14 TL 72 714 Td (x) Tj (Name: Secret) \' ET',
    'BT /F1 12 Tf 14 TL 72 664 Td 1 0.5 (Name: Secret2) " ET',
    'BT /F1 12 Tf 2 Ts 72 600 Td (Name: Secret3) Tj ET',
    'BT 3 Tr /F1 12 Tf 72 550 Td (Name: Secret4) Tj ET',
  ].join('\n');
  // text state outlives ET, so lines 3 and 4 keep line 2's Tc 0.5: "Name:" ends near 110 on lines 2 to 4
  const boxes: Box[] = [[108, 690, 200, 716], [110.5, 640, 220, 666], [113.5, 595, 230, 616], [113.5, 545, 230, 564]];
  const out = await save(makePdf(onePage(c)), { boxes: { 0: boxes } });
  const text = await pageText(out);
  assert.equal((text.match(/Name:/g) || []).length, 4, text);
  await assertGone(out, 'Secret');
  await assertGone(out, 'cret');
});

// A composite (Type0, Identity-H) font: two bytes per glyph, text read through ToUnicode.
const TOUNICODE = stream('', `/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /U def
1 begincodespacerange <0000> <FFFF> endcodespacerange
1 beginbfrange <0020> <007E> <0020> endbfrange
endcmap CMapName currentdict /CMap defineresource pop end end`);
const TYPE0 = [
  '<< /Type /Font /Subtype /Type0 /BaseFont /CidSans /Encoding /Identity-H /DescendantFonts [7 0 R] /ToUnicode 8 0 R >>',
  '<< /Type /Font /Subtype /CIDFontType2 /BaseFont /CidSans /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor 9 0 R /DW 600 /CIDToGIDMap /Identity >>',
  TOUNICODE,
  '<< /Type /FontDescriptor /FontName /CidSans /Flags 32 /FontBBox [0 -200 1000 900] /ItalicAngle 0 /Ascent 900 /Descent -200 /CapHeight 700 /StemV 80 >>',
];
const cid = (s: string) => [...s].map(c => c.charCodeAt(0).toString(16).padStart(4, '0')).join('');

test('a Type0 font with two-byte codes loses the covered glyphs and keeps the rest', async () => {
  // 600 units at 12 pt is 7.2 per glyph: "Name: " ends at 115.2, "Secret" at 158.4
  const c = `BT /F2 12 Tf 72 700 Td [<${cid('Name: ')}> -10 <${cid('Secret')}>] TJ ET BT /F2 12 Tf 72 650 Td <${cid('Keep')}> Tj ET`;
  const out = await save(makePdf(onePage(c, { res: '/Font << /F1 5 0 R /F2 6 0 R >>', extra: TYPE0 }).map((o, i) => (i === 2 ? (o as string).replace('/Font << /F1 5 0 R >> ', '') : o))), { boxes: { 0: [[116, 695, 170, 712]] } });
  const text = await pageText(out);
  assert.match(text, /Name:/);
  assert.match(text, /Keep/);
  assert.doesNotMatch(text, /Secret|ecr|cret/);
  await assertGone(out, 'Secret', cid('Secret'));
  const content = await contentOf(out);
  // the kerning before the secret and its six 600-unit glyphs become one move
  assert.ok(content.includes(`[<${cid('Name: ')}> -3610] TJ`), content);
});

test('text at size 0 under the box is removed whole and Save goes through', async () => {
  // size 0 draws nothing but the text is still in the file; with no size it can't be split, so it goes whole
  const c = 'BT /F1 0 Tf 72 700 Td (Hidden Secret) Tj ET BT /F1 12 Tf 72 650 Td (Keep this line) Tj ET';
  const out = await save(makePdf(onePage(c)), { boxes: { 0: [[60, 690, 300, 715]] } });
  assert.equal(await pageText(out), 'Keep this line');
  await assertGone(out, 'Secret');
  // the read-back does not count a show with no bytes left as text under the box
  assert.equal(RD.runHits({ locked: true, box: [0, 0, 0, 0], items: [-1000], nBytes: 0 }, [[-1, -1, 1, 1]], (x: number, y: number) => [x, y]).some(Boolean), false);
  assert.deepEqual(RD.runHits({ locked: true, box: [0, 0, 0, 0], items: [], nBytes: 3 }, [[-1, -1, 1, 1]], (x: number, y: number) => [x, y]), [true]);
});

test('text at size 0 spread by character spacing under the box is removed', async () => {
  // at size 0 the glyphs have no width, but Tc still moves each one 12 to the right: 100, 112, ... 160
  const out = await save(makePdf(onePage('BT /F1 0 Tf 12 Tc 100 705 Td (Secret) Tj ET BT /F1 12 Tf 0 Tc 72 650 Td (Keep this line) Tj ET')), { boxes: { 0: [OVER_SECRET] } });
  assert.equal(await pageText(out), 'Keep this line');
  await assertGone(out, 'Secret');
});

test('a rotated page (/Rotate 90) is redacted where the owner drew the box', async () => {
  const objs = onePage(LINE, { page: '/Rotate 90' });
  const out = await save(makePdf(objs), { boxes: { 0: [OVER_SECRET] } });
  assert.match(await pageText(out), /Name:.*Keep this line/);
  await assertGone(out, 'Secret');
  // and a page the owner rotated in the editor
  const out2 = await save(makePdf(onePage(LINE)), { boxes: { 0: [OVER_SECRET] }, rot: { 0: 270 } });
  assert.equal((await PDFLib.PDFDocument.load(out2)).getPage(0).getRotation().angle, 270);
  await assertGone(out2, 'Secret');
});

test('text in a grouped drawing under the box stops Save; one away from the box does not', async () => {
  const form = stream('/Type /XObject /Subtype /Form /BBox [0 0 200 40] /Resources << /Font << /F1 5 0 R >> >>', 'BT /F1 12 Tf 0 10 Td (FormSecret) Tj ET');
  const under = onePage('q 1 0 0 1 72 690 cm /Fm0 Do Q BT /F1 12 Tf 72 650 Td (Keep) Tj ET', { res: '/XObject << /Fm0 6 0 R >>', extra: [form] });
  await assert.rejects(save(makePdf(under), { boxes: { 0: [[100, 695, 160, 712]] } }), refuses('grouped'));
  const away = onePage('q 1 0 0 1 72 300 cm /Fm0 Do Q BT /F1 12 Tf 72 700 Td (Name: Secret) Tj ET', { res: '/XObject << /Fm0 6 0 R >>', extra: [form] });
  const out = await save(makePdf(away), { boxes: { 0: [OVER_SECRET] } });
  assert.match(await pageText(out), /FormSecret/);
  await assertGone(out, 'Name: Secret');
  // resources inherited from the page tree count too
  const inherited = onePage('q 1 0 0 1 72 690 cm /Fm0 Do Q', { pages: '/Resources << /XObject << /Fm0 6 0 R >> /Font << /F1 5 0 R >> >>', extra: [form] })
    .map((o, i) => (i === 2 ? '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R >>' : o));
  await assert.rejects(save(makePdf(inherited), { boxes: { 0: [[100, 695, 160, 712]] } }), refuses('grouped'));
});

test('a picture under the box stops Save, inline or as an XObject', async () => {
  const img = stream('/Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 8', '\x80');
  await assert.rejects(save(makePdf(onePage('q 100 0 0 30 90 690 cm /Im0 Do Q', { res: '/XObject << /Im0 6 0 R >>', extra: [img] })), { boxes: { 0: [OVER_SECRET] } }), refuses('picture'));
  await assert.rejects(save(makePdf(onePage('q 100 0 0 30 90 690 cm BI /W 1 /H 1 /CS /G /BPC 8 ID \x80 EI Q')), { boxes: { 0: [OVER_SECRET] } }), refuses('picture'));
});

test('top-to-bottom text, a drawn (Type3) font or a tiling-pattern fill under the box stops Save', async () => {
  const vert = TYPE0.slice();
  vert[0] = (vert[0] as string).replace('Identity-H', 'Identity-V');
  const v = onePage(`BT /F2 12 Tf 400 700 Td <${cid('Vert')}> Tj ET ${LINE}`, { extra: vert }).map((o, i) => (i === 2 ? (o as string).replace('/F1 5 0 R', '/F1 5 0 R /F2 6 0 R') : o));
  await assert.rejects(save(makePdf(v), { boxes: { 0: [OVER_SECRET] } }), refuses('vertical'));
  const t3 = [
    '<< /Type /Font /Subtype /Type3 /FontBBox [0 0 1000 1000] /FontMatrix [0.001 0 0 0.001 0 0] /CharProcs << /a 7 0 R >> /Encoding << /Type /Encoding /Differences [97 /a] >> /FirstChar 97 /LastChar 97 /Widths [1000] /Resources << >> >>',
    stream('', '1000 0 0 0 1000 1000 d1 0 0 1000 1000 re f'),
  ];
  const t = onePage('BT /F3 12 Tf 120 700 Td (aaa) Tj ET', { extra: t3 }).map((o, i) => (i === 2 ? (o as string).replace('/F1 5 0 R', '/F3 6 0 R') : o));
  await assert.rejects(save(makePdf(t), { boxes: { 0: [OVER_SECRET] } }), refuses('type3'));
  const pat = [stream('/PatternType 1 /PaintType 1 /TilingType 1 /BBox [0 0 50 20] /XStep 50 /YStep 20 /Resources << /Font << /F1 5 0 R >> >>', 'BT /F1 8 Tf 0 5 Td (PatSecret) Tj ET')];
  await assert.rejects(save(makePdf(onePage('/Pattern cs /P0 scn 100 690 80 25 re f', { res: '/Pattern << /P0 6 0 R >>', extra: pat })), { boxes: { 0: [OVER_SECRET] } }), refuses('pattern'));
});

test('text under the box drawn with a tiling pattern (whose cell can hold text) stops Save', async () => {
  const pat = [stream('/PatternType 1 /PaintType 1 /TilingType 1 /BBox [0 0 50 20] /XStep 50 /YStep 20 /Resources << /Font << /F1 5 0 R >> >>', 'BT /F1 8 Tf 0 5 Td (PatSecret) Tj ET')];
  const fill = onePage('/Pattern cs /P0 scn BT /F1 40 Tf 110 690 Td (WWW) Tj ET', { res: '/Pattern << /P0 6 0 R >>', extra: pat });
  await assert.rejects(save(makePdf(fill), { boxes: { 0: [[100, 680, 250, 740]] } }), refuses('pattern'));
  const strokeInQ = onePage('q /Pattern CS /P0 SCN BT 1 Tr /F1 40 Tf 110 690 Td (WWW) Tj ET Q', { res: '/Pattern << /P0 6 0 R >>', extra: pat });
  await assert.rejects(save(makePdf(strokeInQ), { boxes: { 0: [[100, 680, 250, 740]] } }), refuses('pattern'));
  // the same text away from the box, or a plain colour after Q, is fine
  const away = onePage('q /Pattern cs /P0 scn BT /F1 12 Tf 72 300 Td (Far away) Tj ET Q BT /F1 12 Tf 72 700 Td (Name: Secret) Tj ET', { res: '/Pattern << /P0 6 0 R >>', extra: pat });
  await assertGone(await save(makePdf(away), { boxes: { 0: [OVER_SECRET] } }), 'Name: Secret', hex('Secret'));
  assert.deepEqual(RD.textPatterns(te.lexContent(new TextEncoder().encode('/Pattern cs /P0 scn (a) Tj q 0 g /P1 SCN (b) Tj Q (c) Tj'))).map((t: any) => [t.fill, t.stroke]), [['P0', null], [null, 'P1'], ['P0', null]]);
});

test('a soft mask whose drawing holds text stops Save', async () => {
  const mask = (body: string, res = '/Font << /F1 5 0 R >>') => stream(`/Type /XObject /Subtype /Form /BBox [0 0 612 792] /Group << /S /Transparency /CS /DeviceGray >> /Resources << ${res} >>`, body);
  const page = (extra: Obj[]) => onePage('/GS1 gs 0 g 100 690 80 25 re f', { res: '/ExtGState << /GS1 << /SMask << /S /Luminosity /G 6 0 R >> >> >>', extra });
  await assert.rejects(save(makePdf(page([mask('1 g BT /F1 12 Tf 110 700 Td (MaskSecret) Tj ET')])), { boxes: { 0: [OVER_SECRET] } }), refuses('grouped'));
  // text two levels down, after a picture, still counts
  const img = stream('/Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 8', '\x80');
  const inner = stream('/Type /XObject /Subtype /Form /BBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >>', 'BT /F1 12 Tf 110 700 Td (MaskSecret) Tj ET');
  await assert.rejects(save(makePdf(page([mask('/Im0 Do /Fm1 Do', '/XObject << /Im0 7 0 R /Fm1 8 0 R >>'), img, inner])), { boxes: { 0: [OVER_SECRET] } }), refuses('grouped'));
  // a mask of shapes only is fine
  await assertGone(await save(makePdf(onePage(`/GS1 gs ${LINE}`, { res: '/ExtGState << /GS1 << /SMask << /S /Luminosity /G 6 0 R >> >> >>', extra: [mask('1 g 0 0 612 792 re f')] })), { boxes: { 0: [OVER_SECRET] } }), 'Secret');
  // and a grouped drawing under the box whose own soft mask holds text
  const form = stream('/Type /XObject /Subtype /Form /BBox [0 0 200 40] /Resources << /ExtGState << /GS1 << /SMask << /S /Luminosity /G 7 0 R >> >> >> >>', '/GS1 gs 0 0 100 20 re f');
  await assert.rejects(save(makePdf(onePage('q 1 0 0 1 100 690 cm /Fm0 Do Q', { res: '/XObject << /Fm0 6 0 R >>', extra: [form, mask('BT /F1 12 Tf 0 0 Td (MaskSecret) Tj ET')] })), { boxes: { 0: [OVER_SECRET] } }), refuses('grouped'));
});

// PDF.js skips an operator with too few operands and takes the last ones when there are more; read as
// written, these placed "Secret" away from where it is drawn, and Save kept it under the box
test('a text operator with too many, too few or the wrong operands makes the page unreadable instead of keeping the text', async () => {
  for (const c of [
    'BT /F1 12 Tf 5 5 72 700 Td (Name: Secret) Tj ET',
    'BT /F1 12 Tf 72 700 Td 9 Td (Name: Secret) Tj ET',
    'BT /F1 12 Tf 72 700 Td junk Td (Name: Secret) Tj ET',
    'BT 7 /F1 12 Tf 72 700 Td (Name: Secret) Tj ET',
    'BT /F1 12 Tf 0 0 1 0 0 1 72 700 Tm (Name: Secret) Tj ET',
    'q 2 1 0 0 1 0 0 cm BT /F1 12 Tf 72 700 Td (Name: Secret) Tj ET Q',
    'BT /F1 12 Tf 72 700 Td /X Tc (Name: Secret) Tj ET',
    'BT /F1 12 Tf 72 700 Td (x) 5 Tc (Name: Secret) Tj ET',
  ]) await assert.rejects(save(makePdf(onePage(c)), { boxes: { 0: [OVER_SECRET] } }), refuses('unreadable'), c);
  // the same lines written properly are still redacted
  await assertGone(await save(makePdf(onePage('q 1 0 0 1 0 0 cm BT /F1 12 Tf 1 0 0 1 0 0 Tm 72 700 Td 0 Tc (Name: Secret) Tj ET Q')), { boxes: { 0: [OVER_SECRET] } }), 'Secret');
});

// Negative character spacing moves the next glyph left, but each glyph is still drawn its own width to the
// right: its box was taken from the advance alone, so a glyph under the box could be judged outside it
test('with negative character spacing a glyph under the box still goes', async () => {
  // -20 Tc walks right to left: "S" is drawn from 150 to 158 and its advance points back to 138
  const back = await save(makePdf(onePage('BT /F1 12 Tf -20 Tc 150 700 Td (Secret) Tj ET BT /F1 12 Tf 0 Tc 72 650 Td (Keep this line) Tj ET')), { boxes: { 0: [[150.5, 695, 157.5, 712]] } });
  assert.doesNotMatch(await pageText(back), /S/);
  assert.match(await pageText(back), /Keep this line/);
  // -1 Tc: "S" is drawn from 103 to 111, one point into a box that starts at 110
  const tight = await save(makePdf(onePage('BT /F1 12 Tf 100 690 Td -1 Tc (\\(S\\)) Tj ET')), { boxes: { 0: [OVER_SECRET] } });
  assert.equal(await pageText(tight), '(');
});

// PDF.js places text that is scaled by Tz, scaled with spacing, or set at a negative size by other rules than the PDF ones
// Black out follows, so the two can disagree on which glyphs sit under the box: such a run under the box is not modelled
test('text under the box with horizontal scaling, scaled spacing or a negative size is refused', async () => {
  for (const c of [
    'BT /F1 12 Tf 150 Tz 72 700 Td (Name: Secret) Tj ET',
    'BT /F1 12 Tf 1 Tc 1.5 0 0 1 72 700 Tm (Name: Secret) Tj ET',
    'q 1 0 0 2 0 -700 cm BT /F1 12 Tf 2 Tw 72 700 Td (Name: Secret) Tj ET Q',
    'BT /F1 -12 Tf 160 700 Td (Name: Secret) Tj ET',
  ]) await assert.rejects(save(makePdf(onePage(c)), { boxes: { 0: [OVER_SECRET] } }), refuses('unreadable'), c);
  // away from the box such text stays; scaled text with no spacing, or spacing on unscaled text, is still redacted
  const away = await save(makePdf(onePage(`BT /F1 12 Tf 150 Tz 72 300 Td (Far away) Tj ET BT /F1 12 Tf 100 Tz ${LINE.slice(3)}`)), { boxes: { 0: [OVER_SECRET] } });
  assert.match(await pageText(away), /Far away/);
  await assertGone(away, 'Secret');
  await assertGone(await save(makePdf(onePage('BT /F1 12 Tf 1.2 0 0 1.2 72 700 Tm (Name: Secret) Tj ET')), { boxes: { 0: [[118, 695, 200, 716]] } }), 'Secret');
  await assertGone(await save(makePdf(onePage('BT /F1 12 Tf 0.5 Tc 72 700 Td (Name: Secret) Tj ET')), { boxes: { 0: [[113, 695, 200, 716]] } }), 'Secret');
});

// PDF.js saves and restores the text position with q and Q, which this reader did not, so "Secret" drawn at 72 700 was
// placed elsewhere in the model, missed the box and was saved (security review probe)
test('q, Q, cm or a second BT inside a text object makes the page unreadable', async () => {
  const B: Box = [60, 690, 160, 715];
  for (const c of [
    'BT /F1 12 Tf 72 700 Td q 300 0 Td Q (Secret) Tj ET',
    'BT /F1 12 Tf 72 700 Td q 1 0 0 1 400 100 Tm Q (Secret) Tj ET',
    'BT /F1 12 Tf 72 700 Td q 0 -650 Td Q (Secret) Tj ET',
    'BT /F1 12 Tf 72 700 Td 1 0 0 1 0 0 cm (Secret) Tj ET',
    'BT /F1 12 Tf 300 300 Td BT /F1 12 Tf 72 700 Td (Secret) Tj',
    // a text object left open by Q (this was read, and redacted, before)
    'q BT /F1 12 Tf 72 700 Td (Name: ) Tj Q q BT /F1 12 Tf 109.2 700 Td (Secret) Tj ET Q',
  ]) await assert.rejects(save(makePdf(onePage(c)), { boxes: { 0: [B] } }), refuses('unreadable'), c);
  // only Black out refuses: an edit on such a page, and a save with no box, still go through
  const qInText = makePdf(onePage('BT /F1 12 Tf 72 700 Td (Hello) Tj q Q ET BT /F1 12 Tf 72 650 Td (Keep) Tj ET'));
  assert.match(await pageText(await save(qInText, { edits: [[0, 'Keep', 'Kept']] })), /Kept/);
  assert.match(await pageText(await save(qInText)), /Hello/);
  // q, Q and cm outside the text object are fine
  await assertGone(await save(makePdf(onePage('q 1 0 0 1 0 0 cm BT /F1 12 Tf 72 700 Td (Secret) Tj ET Q')), { boxes: { 0: [B] } }), 'Secret');
});

// The reader ends inline image data only at whitespace EI whitespace, while PDF.js ends AHx data at '>' (and DCT data at
// FFD9), so text after an inline image could be hidden from the model and saved under the box (security review probe)
test('a page with an inline image anywhere is unreadable for Black out', async () => {
  const B: Box = [60, 690, 160, 715];
  const desync = 'BI /W 1 /H 1 /BPC 8 /CS /G /F /AHx ID 00>EI\nBT /F1 12 Tf 72 700 Td (Secret) Tj ET\nBI /W 1 /H 1 /BPC 8 /CS /G /F /AHx ID 0 EI BT /F1 12 Tf 400 100 Td (Decoy!) Tj ET 0>\nEI';
  await assert.rejects(save(makePdf(onePage(desync)), { boxes: { 0: [B] } }), refuses('unreadable'));
  // an inline image far from the box counts too
  await assert.rejects(save(makePdf(onePage(`q 10 0 0 10 400 100 cm BI /W 1 /H 1 /CS /G /BPC 8 ID \x80 EI Q ${LINE}`)), { boxes: { 0: [OVER_SECRET] } }), refuses('unreadable'));
  // with no box, the page saves as before, edits included
  const withImage = makePdf(onePage(`q 10 0 0 10 400 100 cm BI /W 1 /H 1 /CS /G /BPC 8 ID \x80 EI Q ${LINE}`));
  assert.match(await pageText(await save(withImage)), /Name: Secret/);
  assert.match(await pageText(await save(withImage, { edits: [[0, 'Keep this line', 'Kept']] })), /Name: Secret.*Kept/);
});

// A Type3 glyph is drawn by its own procedure, which can paint anywhere: one drawn 5 em above its baseline landed under the
// box while the run sat outside the one-em margin, and was saved (security review probe)
test('Type3 text anywhere on a page with a box stops Save', async () => {
  const t3 = (content: string) => onePage(content, { extra: [
    '<< /Type /Font /Subtype /Type3 /FontBBox [0 0 1000 1000] /FontMatrix [0.001 0 0 0.001 0 0] /CharProcs << /a 7 0 R >> /Encoding << /Type /Encoding /Differences [97 /a] >> /FirstChar 97 /LastChar 97 /Widths [1000] /Resources << >> >>',
    stream('', '1000 0 d0 0 5000 1000 6000 re f'),
  ] }).map((o, i) => (i === 2 ? (o as string).replace('/F1 5 0 R', '/F1 5 0 R /T3 6 0 R') : o));
  // the glyph squares are drawn at y 660 to 672, under the box; the run itself sits at 600
  await assert.rejects(save(makePdf(t3('BT /T3 12 Tf 72 600 Td (aaaa) Tj ET')), { boxes: { 0: [[70, 655, 125, 675]] } }), refuses('type3'));
  await assert.rejects(save(makePdf(t3(`BT /T3 12 Tf 400 100 Td (aaaa) Tj ET ${LINE}`)), { boxes: { 0: [OVER_SECRET] } }), refuses('type3'));
});

test('a font set through a graphics state (ExtGState /Font) makes the page unreadable, and Save neither hangs nor keeps the text', async () => {
  const within = <T,>(p: Promise<T>) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    return Promise.race([p, new Promise<T>((_, no) => { timer = setTimeout(() => no(new Error('Save hung')), 20000); })]).finally(() => clearTimeout(timer));
  };
  const res = '/ExtGState << /GS1 << /Font [5 0 R 12] >> >>';
  // no Tf at all: PDF.js names no font for the show, and waiting for one never ended
  await assert.rejects(within(save(makePdf(onePage('/GS1 gs BT 72 700 Td (Name: Secret) Tj ET', { res })), { boxes: { 0: [OVER_SECRET] } })), refuses('unreadable'));
  // Tf 1, then the graphics state sets 12: the glyphs were measured 12 times too small and missed the box
  await assert.rejects(within(save(makePdf(onePage('BT /F1 1 Tf /GS1 gs 72 700 Td (Name: Secret) Tj ET', { res })), { boxes: { 0: [OVER_SECRET] } })), refuses('unreadable'));
  // a graphics state without /Font is fine
  await assertGone(await save(makePdf(onePage(`/GS1 gs ${LINE}`, { res: '/ExtGState << /GS1 << /CA 1 >> >>' })), { boxes: { 0: [OVER_SECRET] } }), 'Secret');
});

test('text split oddly in the stream (octal escapes, CR LF in a string, hex with spaces, no BT, drawn twice) is removed', async () => {
  for (const c of [
    'BT /F1 12 Tf 72 700 Td (Name: \\123ecret) Tj ET',
    'BT /F1 12 Tf 72 700 Td (Name: Sec\r\nret) Tj ET',
    'BT /F1 12 Tf 72 700 Td <4e616d653a20 53 65 63 72 65 74> Tj ET',
    '/F1 12 Tf 1 0 0 1 72 700 Tm (Name: Secret) Tj',
    'BT /F1 12 Tf 72 700 Td (Name: Secret) Tj ET BT /F1 12 Tf 72.4 700 Td (Name: Secret) Tj ET',
  ]) {
    const out = await save(makePdf(onePage(c)), { boxes: { 0: [OVER_SECRET] } });
    assert.match(await pageText(out), /^Name:/, c);
    await assertGone(out, 'ecret');
  }
});

test('a note under the box goes with its popup and replies; their text leaves the file', async () => {
  const extra = [
    '<< /Type /Annot /Subtype /Text /Rect [120 690 140 710] /Contents (NoteSecret) /T (Author) /Popup 7 0 R >>',
    '<< /Type /Annot /Subtype /Popup /Rect [300 600 400 700] /Parent 6 0 R >>',
    '<< /Type /Annot /Subtype /Text /Rect [400 100 420 120] /Contents (ReplySecret) /IRT 6 0 R >>',
    '<< /Type /Annot /Subtype /Text /Rect [400 300 420 320] /Contents (Unrelated note) >>',
    '<< /Type /Annot /Subtype /FreeText /Rect [100 690 200 712] /Contents (FreeSecret) /DA (/F1 12 Tf 0 g) >>',
  ];
  const out = await save(makePdf(onePage(LINE, { page: '/Annots [6 0 R 7 0 R 8 0 R 9 0 R 10 0 R]', extra })), { boxes: { 0: [OVER_SECRET] } });
  const all = await everything(out);
  for (const s of ['NoteSecret', 'ReplySecret', 'FreeSecret']) assert.ok(!all.includes(s), s);
  assert.ok(all.includes('Unrelated note'));
  await assertGone(out, 'Secret');
});

test('a form field under the box leaves the file even when a kept field shares its parent', async () => {
  const ap = (t: string) => stream('/Type /XObject /Subtype /Form /BBox [0 0 100 20] /Resources << /Font << /F1 5 0 R >> >>', `/Tx BMC BT /F1 12 Tf 2 5 Td (${t}) Tj ET EMC`);
  // person.ssn and person.name, each a field merged with its widget (as Acrobat writes them)
  const flat = [
    '<< /T (person) /Kids [7 0 R 8 0 R] >>',
    '<< /Type /Annot /Subtype /Widget /FT /Tx /T (ssn) /V (123-45-6789) /Rect [110 690 200 710] /Parent 6 0 R /AP << /N 9 0 R >> >>',
    '<< /Type /Annot /Subtype /Widget /FT /Tx /T (name) /V (Alice Example) /Rect [110 100 200 120] /Parent 6 0 R /AP << /N 10 0 R >> >>',
    ap('123-45-6789'),
    ap('Alice Example'),
  ];
  const out = await save(makePdf(onePage(LINE, { page: '/Annots [7 0 R 8 0 R]', catalog: '/AcroForm << /Fields [6 0 R] >>', extra: flat })), { boxes: { 0: [OVER_SECRET] } });
  await assertGone(out, '123-45-6789');
  assert.ok((await everything(out)).includes('Alice Example'));
  // person.ssn with two widgets, both under the box: the field itself goes too
  const deep = [
    '<< /T (person) /Kids [7 0 R 8 0 R] >>',
    '<< /FT /Tx /T (ssn) /V (987-65-4321) /Parent 6 0 R /Kids [9 0 R 10 0 R] >>',
    '<< /Type /Annot /Subtype /Widget /FT /Tx /T (name) /V (Alice Example) /Rect [110 100 200 120] /Parent 6 0 R >>',
    '<< /Type /Annot /Subtype /Widget /Rect [110 690 150 710] /Parent 7 0 R /AP << /N 11 0 R >> >>',
    '<< /Type /Annot /Subtype /Widget /Rect [150 690 200 710] /Parent 7 0 R /AP << /N 11 0 R >> >>',
    ap('987-65-4321'),
  ];
  const out2 = await save(makePdf(onePage(LINE, { page: '/Annots [8 0 R 9 0 R 10 0 R]', catalog: '/AcroForm << /Fields [6 0 R] >>', extra: deep })), { boxes: { 0: [OVER_SECRET] } });
  await assertGone(out2, '987-65-4321');
  assert.ok((await everything(out2)).includes('Alice Example'));
  // a broken field tree whose parents point at each other does not hang Save
  const loop = [
    '<< /T (a) /Parent 7 0 R /Kids [8 0 R] >>',
    '<< /T (b) /Parent 6 0 R /Kids [6 0 R] >>',
    '<< /Type /Annot /Subtype /Widget /FT /Tx /T (c) /V (LoopSecret) /Rect [110 690 200 710] /Parent 6 0 R >>',
  ];
  await assertGone(await save(makePdf(onePage(LINE, { page: '/Annots [8 0 R]', extra: loop })), { boxes: { 0: [OVER_SECRET] } }), 'LoopSecret');
});

async function leaks(bytes: Uint8Array, s: string) { return (await everything(bytes)).includes(s); }
function twoPages(c1: string, c2: string, { p1 = '', p2 = '', extra = [] as Obj[], catalog = '' } = {}) {
  return [
    `<< /Type /Catalog /Pages 2 0 R ${catalog} >>`,
    '<< /Type /Pages /Kids [3 0 R 6 0 R] /Count 2 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R ${p1} >>`,
    stream('', c1), HELV,
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 7 0 R ${p2} >>`,
    stream('', c2), ...extra,
  ];
}

test('a dropped note answered from another page, or a dropped field named by a kept button, leaves the file', async () => {
  const notes = [
    '<< /Type /Annot /Subtype /FreeText /Rect [100 690 200 712] /Contents (NoteSecret) /DA (/F1 12 Tf 0 g) >>', // 8
    '<< /Type /Annot /Subtype /Text /Rect [400 100 420 120] /Contents (reply) /IRT 8 0 R >>', // 9, on page 2
  ];
  const out = await save(makePdf(twoPages(LINE, 'BT /F1 12 Tf 72 700 Td (p2) Tj ET', { p1: '/Annots [8 0 R]', p2: '/Annots [9 0 R]', extra: notes })), { boxes: { 0: [OVER_SECRET] } });
  assert.equal(await leaks(out, 'NoteSecret'), false);
  assert.equal(await leaks(out, '(reply)'), true);
  const fields = [
    '<< /Type /Annot /Subtype /Widget /FT /Tx /T (ssn) /V (123-45-6789) /Rect [110 690 200 710] >>', // 6
    '<< /Type /Annot /Subtype /Widget /FT /Btn /Ff 65536 /T (clear) /Rect [400 100 450 120] /A << /S /ResetForm /Fields [6 0 R] /Next << /S /SubmitForm /F (x) /Fields [6 0 R] >> >> /AA << /U << /S /ResetForm /Fields [6 0 R] >> >> >>', // 7
  ];
  const out2 = await save(makePdf(onePage(LINE, { page: '/Annots [6 0 R 7 0 R]', catalog: '/AcroForm << /Fields [6 0 R 7 0 R] >>', extra: fields })), { boxes: { 0: [OVER_SECRET] } });
  assert.equal(await leaks(out2, '123-45-6789'), false);
  // the button stays, and no longer names the field
  const lib = await PDFLib.PDFDocument.load(out2);
  const btn = lib.getPage(0).node.Annots().lookup(0);
  assert.equal(btn.lookup(PDFLib.PDFName.of('T')).decodeText(), 'clear');
  const A = btn.lookup(PDFLib.PDFName.of('A'));
  assert.equal(A.lookup(PDFLib.PDFName.of('Fields')).size(), 0);
  assert.equal(A.lookup(PDFLib.PDFName.of('Next')).lookup(PDFLib.PDFName.of('Fields')).size(), 0);
  assert.equal(btn.lookup(PDFLib.PDFName.of('AA')).lookup(PDFLib.PDFName.of('U')).lookup(PDFLib.PDFName.of('Fields')).size(), 0);
});

test('text in a hidden layer under the box is removed too', async () => {
  const out = await save(makePdf(onePage('/OC /oc1 BDC BT /F1 12 Tf 72 700 Td (Name: Secret) Tj ET EMC', { res: '/Properties << /oc1 6 0 R >>', catalog: '/OCProperties << /OCGs [6 0 R] /D << /OFF [6 0 R] >> >>', extra: ['<< /Type /OCG /Name (Hidden) >>'] })), { boxes: { 0: [OVER_SECRET] } });
  await assertGone(out, 'ecret');
});

test('the catalog (XFA, document scripts, named destinations, form defaults) does not reach the saved file', async () => {
  const extra = [stream('', '<xdp>XfaSecret</xdp>'), '<< /Type /Annot /Subtype /Link /Rect [0 0 10 10] /A << /S /JavaScript /JS (app.alert\\("LinkJs"\\)) >> >>'];
  const catalog = '/AcroForm << /Fields [] /XFA 6 0 R /NeedAppearances true /DR << /Font << /F1 5 0 R >> >> >> /Names << /JavaScript << /Names [(a) << /S /JavaScript /JS (DocJsSecret) >>] >> /Dests << /Names [(DestSecret) [3 0 R /Fit]] >> >>';
  const out = await save(makePdf(onePage(LINE, { page: '/Annots [7 0 R] /AA << /O << /S /JavaScript /JS (PageJs) >> >>', catalog, extra })), { boxes: { 0: [OVER_SECRET] } });
  for (const s of ['XfaSecret', 'DocJsSecret', 'DestSecret', 'NeedAppearances']) assert.equal(await leaks(out, s), false, s);
  // ruling: the page's own scripts (/AA, a link's JavaScript) are the author's and stay
  assert.equal(await leaks(out, 'PageJs'), true);
});

test('an older revision of the page (incremental update) does not reach the saved file', async () => {
  const base = makePdf(onePage('BT /F1 12 Tf 72 700 Td (Name: OldSecret) Tj ET', { extra: ['<< /Title (TitleSecret) /Author (AuthorSecret) >>'] }), '/Root 1 0 R /Info 6 0 R');
  const upd = appendUpdate(base, { 4: stream('', LINE) }, 7, '/Root 1 0 R /Info 6 0 R');
  assert.match(await pageText(upd), /Name: Secret/);
  const out = await save(upd, { boxes: { 0: [OVER_SECRET] } });
  for (const s of ['OldSecret', 'Secret', 'TitleSecret', 'AuthorSecret']) await assertGone(out, s);
  assert.match(await pageText(out), /Name:/);
});

test('metadata, XMP, thumbnails, PieceInfo and ActualText go', async () => {
  const xmp = stream('/Type /Metadata /Subtype /XML', '<x:xmpmeta><dc:title>XmpSecret</dc:title></x:xmpmeta>');
  const thumb = stream('/Width 1 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 8', 'T');
  const c = '/Span <</ActualText (ActualSecret)>> BDC BT /F1 12 Tf 72 700 Td (Name: Secret) Tj ET EMC /P /MC0 BDC EMC';
  const objs = onePage(c, {
    page: '/Metadata 6 0 R /Thumb 7 0 R /PieceInfo << /App << /Private (PieceSecret) >> >>',
    res: '/Properties << /MC0 << /Alt (AltSecret) >> >>',
    catalog: '/Metadata 6 0 R',
    extra: [xmp, thumb, '<< /Title (TitleSecret) /Subject (SubjectSecret) /Keywords (KeySecret) /Producer (ProdSecret) >>'],
  });
  const out = await save(makePdf(objs, '/Root 1 0 R /Info 8 0 R'), { boxes: { 0: [OVER_SECRET] } });
  for (const s of ['XmpSecret', 'ActualSecret', 'AltSecret', 'PieceSecret', 'TitleSecret', 'SubjectSecret', 'KeySecret', 'ProdSecret', 'Secret']) await assertGone(out, s);
  const lib = await PDFLib.PDFDocument.load(out);
  assert.equal(lib.getTitle(), undefined);
  assert.equal(lib.getPage(0).node.get(PDFLib.PDFName.of('Thumb')), undefined);
});

test('a link to another page does not bring that page\'s text into the file', async () => {
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R 6 0 R] /Count 2 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R /Annots [8 0 R 9 0 R] >>',
    stream('', LINE),
    HELV,
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 7 0 R >>',
    stream('', 'BT /F1 12 Tf 72 700 Td (OtherPageSecret) Tj ET'),
    '<< /Type /Annot /Subtype /Link /Rect [72 100 200 120] /Dest [6 0 R /XYZ 0 792 0] >>',
    '<< /Type /Annot /Subtype /Link /Rect [72 200 200 220] /Dest [3 0 R /XYZ 0 792 0] >>',
  ];
  // only page 1 is kept (the owner deleted page 2) and it has a box
  const src = makePdf(objs);
  const doc = await pdfjsLib.getDocument({ data: src.slice(), isEvalSupported: false }).promise;
  assert.equal(doc.numPages, 2);
  doc.destroy();
  const out = await saveKept(src, [0], { 0: [OVER_SECRET] });
  for (const s of ['OtherPageSecret', 'Secret']) await assertGone(out, s);
});

// save() with only some source pages kept (the owner deleted the others), in order
async function saveKept(src: Uint8Array, keep: number[], boxes: Record<number, Box[]>) {
  // same steps as save(), with page deletion
  const doc = await pdfjsLib.getDocument({ data: src.slice(), isEvalSupported: false }).promise;
  try {
    const s: any = { bytes: src, lib: await PDFLib.PDFDocument.load(src, { ignoreEncryption: true }) };
    const out = await PDFLib.PDFDocument.create({ updateMetadata: false });
    const lib = await PDFLib.PDFDocument.load(src, { ignoreEncryption: true });
    const cp = await RP.copyPagesLinked(out, lib, keep);
    const checks: any[] = [];
    for (const [n, index] of keep.entries()) {
      const pdfPage = await doc.getPage(index + 1), vp = pdfPage.getViewport({ scale: 1 }), p = cp[n];
      out.addPage(p);
      const bx = (boxes[index] || []).map(([x0, y0, x1, y1]) => { const a = vp.convertToViewportPoint(x0, y1), b = vp.convertToViewportPoint(x1, y0); return [a[0], a[1], b[0], b[1]]; });
      if (!bx.length) continue;
      const info = await analyzePageText(pdfPage, s.lib, index, vp);
      const plan = RD.planPage(info, s.lib, index, vp, bx, n + 1);
      RD.cleanPage(p, vp, bx, plan);
      const ref = out.context.register(out.context.flateStream(await rewritePageText(info, out, p, new Map(), plan)));
      p.node.set(PDFLib.PDFName.of('Contents'), out.context.obj([ref]));
      checks.push({ outIndex: n, rotation: vp.rotation, boxes: bx, streamNumber: ref.objectNumber, pageNumber: n + 1 });
    }
    RD.scrub(out);
    const bytes = await out.save();
    await RD.verify(bytes, checks);
    return bytes as Uint8Array;
  } finally { doc.destroy(); }
}

test('a file whose objects sit in object streams is redacted', async () => {
  const d = await PDFLib.PDFDocument.load(makePdf(onePage(LINE)));
  const packed = await d.save({ useObjectStreams: true });
  assert.ok(Buffer.from(packed).toString('latin1').includes('/ObjStm'));
  const out = await save(packed, { boxes: { 0: [OVER_SECRET] } });
  await assertGone(out, 'Secret');
});

test('a file with a broken xref still opens, saves and is redacted', async () => {
  const broken = makePdf(onePage(LINE), '/Root 1 0 R', { brokenXref: true });
  assert.match(await pageText(broken), /Name: Secret/);
  const plain = await save(broken);
  assert.match(await pageText(plain), /Name: Secret.*Keep this line/);
  const out = await save(broken, { boxes: { 0: [OVER_SECRET] } });
  await assertGone(out, 'Secret');
});

// ---- editing a line ----
test('editing a TJ line keeps every other line of the page', async () => {
  const c = 'BT /F1 12 Tf 72 700 Td [(Hel) -20 (lo W) 10 (orld)] TJ ET BT /F1 12 Tf 72 650 Td (Second line) Tj ET BT /F1 12 Tf 72 600 Td [(Third) -250 (line)] TJ ET';
  const out = await save(makePdf(onePage(c)), { edits: [[0, 'Hello World', 'Hello there']] });
  const text = await pageText(out);
  assert.match(text, /Hello there/);
  assert.match(text, /Second line/);
  assert.match(text, /Third/);
  assert.doesNotMatch(text, /World/);
  // a character the font has never shown falls back to a standard font, and the page survives
  const out2 = await save(makePdf(onePage(c)), { edits: [[0, 'Hello World', 'Zebra quiz 42']] });
  assert.match(await pageText(out2), /Zebra quiz 42.*Second line.*Third/);
});

test('editing a Type0 line reuses the font with two-byte codes', async () => {
  const c = `BT /F2 12 Tf 72 700 Td [<${cid('Hello')}> -300 <${cid('World')}>] TJ ET BT /F2 12 Tf 72 650 Td <${cid('Other')}> Tj ET`;
  const objs = onePage(c, { res: '', extra: TYPE0 }).map((o, i) => (i === 2 ? (o as string).replace('/F1 5 0 R', '/F2 6 0 R') : o));
  const out = await save(makePdf(objs), { edits: [[0, 'Hello World', 'Hello lord']] });
  const text = await pageText(out);
  assert.match(text, /Hello\s*lord/);
  assert.match(text, /Other/);
  assert.ok((await everything(out)).includes(cid('lord')));
});

test('with a box on the page, an edit away from it is kept and an edit on the covered line is dropped', async () => {
  const c = LINE + ' BT /F1 12 Tf 72 600 Td (Third line) Tj ET';
  const out = await save(makePdf(onePage(c)), { boxes: { 0: [OVER_SECRET] }, edits: [[0, 'Name: Secret', 'Name: Public'], [0, 'Third line', 'Third lie']] });
  const text = await pageText(out);
  assert.match(text, /Name:/);
  assert.doesNotMatch(text, /Public|Secret/);
  assert.match(text, /Keep this line.*Third lie/);
  await assertGone(out, 'Secret');
});

// The same composite font, with ToUnicode also covering the Arabic block. The content stream holds
// right-to-left text in drawing order (left to right on the page), as PDF writers do.
const AR_FONT = TYPE0.slice();
AR_FONT[2] = stream('', `/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /U def
1 begincodespacerange <0000> <FFFF> endcodespacerange
2 beginbfrange <0020> <007E> <0020> <0600> <06FF> <0600> endbfrange
endcmap CMapName currentdict /CMap defineresource pop end end`);
const drawn = (logical: string) => [...logical].reverse().join('');

test('an Arabic or Urdu line is not offered for in-place editing, and Arabic typed into a line is refused', async () => {
  const c = `BT /F2 12 Tf 300 700 Td <${cid(drawn('سلام دنیا'))}> Tj ET BT /F2 12 Tf 72 650 Td <${cid('Hello')}> Tj ET`;
  const objs = onePage(c, { extra: AR_FONT }).map((o, i) => (i === 2 ? (o as string).replace('/F1 5 0 R', '/F2 6 0 R') : o));
  const src = makePdf(objs);
  assert.match(await pageText(src), /سلام دنیا/);
  const doc = await pdfjsLib.getDocument({ data: src.slice(), isEvalSupported: false }).promise;
  const page = await doc.getPage(1);
  const info = await analyzePageText(page, await PDFLib.PDFDocument.load(src), 0, page.getViewport({ scale: 1 }));
  doc.destroy();
  // the line would read back to front in the edit box ("ایند مالس") and save back to front, unjoined
  assert.deepEqual(info.groups.map((g: any) => g.text), ['Hello']);
  // Black out still sees its glyphs
  assert.equal(info.runs.length, 2);
  // the font has these letters, but reusing it would draw them in typing order: back to front
  await assert.rejects(save(src, { edits: [[0, 'Hello', 'Hello سلام']] }), (err: any) => {
    assert.match(require('./arabic-text.js').saveFailureMessage(err), /some text uses characters this editor cannot save/);
    return true;
  });
  const out = await save(src, { edits: [[0, 'Hello', 'Hello there']] });
  const text = await pageText(out);
  assert.match(text, /سلام دنیا/);
  assert.match(text.replace(/\|/g, ''), /Hello\s*there/);
});

// ---- encrypted files (RC4, 40-bit, revision 2, empty user password) ----
const PAD = Buffer.from('28bf4e5e4e758a4164004e56fffa01082e2e00b6d0683e802f0ca9fe6453697a', 'hex');
const rc4 = (key: Buffer, data: Buffer) => {
  const S = [...Array(256).keys()];
  for (let i = 0, j = 0; i < 256; i++) { j = (j + S[i] + key[i % key.length]) & 255; [S[i], S[j]] = [S[j], S[i]]; }
  const out = Buffer.alloc(data.length);
  for (let k = 0, i = 0, j = 0; k < data.length; k++) {
    i = (i + 1) & 255; j = (j + S[i]) & 255; [S[i], S[j]] = [S[j], S[i]];
    out[k] = data[k] ^ S[(S[i] + S[j]) & 255];
  }
  return out;
};
const md5 = (...b: Buffer[]) => crypto.createHash('md5').update(Buffer.concat(b)).digest();
function encrypted(content: string) {
  const id = Buffer.from('0123456789abcdef0123456789abcdef', 'hex'), P = -44;
  const O = rc4(md5(Buffer.from('owner'.padEnd(32, '\0').slice(0, 5)), PAD.subarray(5)).subarray(0, 5), PAD);
  const p = Buffer.alloc(4); p.writeInt32LE(P);
  const key = md5(PAD, O, p, id).subarray(0, 5), U = rc4(key, PAD);
  const objKey = (n: number) => md5(key, Buffer.from([n & 255, (n >> 8) & 255, (n >> 16) & 255, 0, 0])).subarray(0, 10);
  const data = rc4(objKey(4), L(content));
  const objs = onePage(content);
  objs[3] = Buffer.concat([L(`<< /Length ${data.length} >>\nstream\n`), data, L('\nendstream')]);
  objs.push(`<< /Filter /Standard /V 1 /R 2 /O <${O.toString('hex')}> /U <${U.toString('hex')}> /P ${P} >>`);
  return makePdf(objs, `/Root 1 0 R /Encrypt 6 0 R /ID [<${id.toString('hex')}> <${id.toString('hex')}>]`);
}

test('an encrypted file opens in PDF.js, but Save refuses it with a plain message instead of writing a blank page', async () => {
  const src = encrypted(LINE);
  assert.match(await pageText(src), /Name: Secret/);
  // pdf-lib can't decrypt: copied as it is, the page comes out empty
  const lib = await PDFLib.PDFDocument.load(src, { ignoreEncryption: true });
  assert.equal(lib.isEncrypted, true);
  const raw = await PDFLib.PDFDocument.create();
  for (const p of await raw.copyPages(lib, [0])) raw.addPage(p);
  assert.equal(await pageText(await raw.save()), '');
  // so buildPdf (mirrored by save) stops first, with Black out or without
  for (const plan of [{}, { boxes: { 0: [OVER_SECRET] } }] as Plan[]) await assert.rejects(save(src, plan), (err: any) => err?.encrypted === true);
  // and Edit text says so instead of a parser message
  await assert.rejects(save(src, { edits: [[0, 'Keep this line', 'Changed']] }), /^Error: this PDF is protected$/);
  const core = fs.readFileSync(here('./core.js'), 'utf8');
  assert.match(core, /const lib = await PDFDocument\.load\(s\.bytes, \{ ignoreEncryption: true \}\);\s+[^\n]*\n\s+if \(lib\.isEncrypted\) throw Object\.assign\(new Error\('encrypted'\), \{ encrypted: true \}\);\s+const idx =/);
  assert.match(core, /if \(s\.lib\.isEncrypted\) throw new Error\('this PDF is protected'\);/);
  const AR = require('./arabic-text.js');
  assert.match(AR.saveFailureMessage({ encrypted: true }), /^Save failed: this PDF is protected/);
  assert.doesNotMatch(AR.saveFailureMessage(new Error('encrypted')), /protected/);
  // files that are not encrypted are not refused
  assert.equal((await PDFLib.PDFDocument.load(makePdf(onePage(LINE)))).isEncrypted, false);
});
