// Black out: real redaction for the PDF editor. A classic script (no ES modules) so it
// loads from file:// after textedit.js; the pure helpers are also exported through
// CommonJS so engine.test.ts can run them under node.
//
// White-out only paints a white box; the text under it stays in the file. A Black out
// box, on Save:
//   1. paints an opaque black rectangle (core.js);
//   2. removes the text under it from the page's content stream. Each text-showing
//      operator (Tj, TJ, ', ") is split glyph by glyph: a glyph whose box touches a
//      Black out box becomes an empty move of the same width, so the text around it
//      stays where it was. A run whose bytes can't be matched to glyphs one for one
//      (a font with mixed-length codes, no font or size) is removed whole instead.
//      Marked-content properties that repeat the text (/ActualText, /Alt, /E) are
//      dropped on that page, inline or named in /Properties;
//   3. refuses to save when a picture, text inside a grouped drawing (a form
//      XObject, including marked-content text there), text in a drawn (Type3) font or
//      a tiling-pattern fill sits under a box, because none can be removed yet;
//   4. drops annotations that overlap a box (with their popups and replies, and out of their form field's /Kids), strips the document's metadata (Info,
//      XMP, page thumbnails, PieceInfo) and deletes every object nothing points to,
//      so the old content stream does not stay in the file;
//   5. reads the saved file back and refuses it if any glyph is still under a box.
(function () {
  const ACTUAL_TEXT_KEYS = new Set(['ActualText', 'Alt', 'E']);
  const TEXT_OPS_ALL = new Set(['Tj', 'TJ', "'", '"']);
  const fmt = x => String(+x.toFixed(3));
  const mul = (m, n) => [m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3], m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3], m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5]];
  const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

  // Boxes are [x0, y0, x1, y1] with x0 <= x1 and y0 <= y1. Touching edges do not count;
  // a zero-width glyph inside a box does.
  const overlaps = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
  const hitsAny = (box, boxes) => boxes.some(b => overlaps(box, b));
  // a loop, not Math.min(...): a path can have more points than a call can take arguments
  const boundsOf = pts => pts.reduce((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [Infinity, Infinity, -Infinity, -Infinity]);
  // The viewport box of the unit square, or of a rectangle, under a matrix.
  const mappedBox = (m, toVp, [x0, y0, x1, y1] = [0, 0, 1, 1]) => boundsOf([[x0, y0], [x1, y0], [x0, y1], [x1, y1]].map(([x, y]) => toVp(...apply(m, x, y))));

  // One box per glyph of a run (textedit.js analyzePageText), in viewport units.
  // run.items lists the show in order: numbers are TJ offsets (thousandths of text space,
  // subtracted), objects are glyphs with their advance including Tc and Tw, and their own width w.
  // A glyph is drawn its own width from where it starts whatever the spacing, so its box spans both:
  // with negative spacing the advance alone ends short of the glyph, or points back behind it.
  function glyphBoxes(run, toVp) {
    const out = [];
    let x = 0;
    for (const it of run.items) {
      if (typeof it === 'number') { x -= it; continue; }
      const w = it.w ?? it.adv;
      const x0 = (x + Math.min(0, it.adv, w)) * run.scale, x1 = (x + Math.max(0, it.adv, w)) * run.scale;
      out.push(boundsOf([[x0, run.glo], [x1, run.glo], [x0, run.ghi], [x1, run.ghi]].map(([a, b]) => toVp(...apply(run.M, a, b)))));
      x += it.adv;
    }
    return out;
  }

  // Which glyphs of a run sit under a box. A run with no font or size can't be laid out
  // glyph by glyph, so its own box decides for all of it; one with no bytes left shows nothing.
  function runHits(run, boxes, toVp) {
    if (run.locked) {
      const hit = run.nBytes !== 0 && hitsAny(run.box, boxes), n = run.items.filter(it => typeof it !== 'number').length;
      return Array(Math.max(1, n)).fill(hit);
    }
    return glyphBoxes(run, toVp).map(b => hitsAny(b, boxes));
  }

  const hexOf = bytes => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');

  // The replacement for one text operator, or null when no glyph of it is under a box.
  // bpc is the font's bytes per glyph code (1 for simple fonts; null when unknown).
  // Returns { text, whole }: whole is true when the run had to be removed in one piece.
  function planRun(run, boxes, toVp, bpc) {
    const hits = runHits(run, boxes, toVp);
    if (!hits.some(Boolean)) return null;
    const pre = run.op === "'" ? 'T* ' : run.op === '"' ? `${fmt(run.args[0])} Tw ${fmt(run.args[1])} Tc T* ` : '';
    const whole = { text: `${pre}[${fmt(-run.th)}] TJ`, whole: true };
    const glyphs = run.items.filter(it => typeof it !== 'number');
    if (run.locked || !Number.isInteger(bpc) || bpc < 1 || run.nBytes !== glyphs.length * bpc) return whole;
    const operand = run.op === 'TJ' ? run.args[0] : [run.op === '"' ? run.args[2] : run.args[0]];
    if (!Array.isArray(operand) || operand.some(e => typeof e !== 'number' && !(e && e.str instanceof Uint8Array && e.str.length % bpc === 0))) return whole;
    const parts = [];
    let hex = '', gi = 0;
    const flush = () => { if (hex) parts.push(`<${hex}>`); hex = ''; };
    const move = n => { flush(); if (typeof parts[parts.length - 1] === 'number') parts[parts.length - 1] += n; else parts.push(n); };
    for (const e of operand) {
      if (typeof e === 'number') { move(e); continue; }
      for (let i = 0; i < e.str.length; i += bpc, gi++) {
        if (hits[gi]) move(-glyphs[gi].adv);
        else hex += hexOf(e.str.subarray(i, i + bpc));
      }
    }
    flush();
    if (gi !== glyphs.length) return whole;
    return { text: `${pre}[${parts.map(p => (typeof p === 'number' ? fmt(p) : p)).join(' ')}] TJ`, whole: false };
  }

  // Where the page content paints XObjects (Do) and inline images (BI), with the matrix in force.
  function placements(ops) {
    let ctm = [1, 0, 0, 1, 0, 0];
    const saved = [], out = [];
    for (const o of ops) {
      if (o.op === 'q') saved.push(ctm);
      else if (o.op === 'Q') ctm = saved.pop() || ctm;
      else if (o.op === 'cm' && o.args.length >= 6 && o.args.slice(0, 6).every(n => typeof n === 'number')) ctm = mul(o.args.slice(0, 6), ctm);
      else if (o.op === 'Do') out.push({ kind: 'Do', name: o.args[0]?.name, ctm });
      else if (o.op === 'BI') out.push({ kind: 'BI', ctm });
    }
    return out;
  }

  // Paths painted with a pattern colour, as { name, box } in viewport units. Text shown with a
  // pattern is not listed: its glyphs go through planRun like any other.
  const FILLS = new Set(['f', 'F', 'f*', 'B', 'B*', 'b', 'b*']), STROKES = new Set(['S', 's', 'B', 'B*', 'b', 'b*']);
  function patternPaints(ops, toVp) {
    let gs = { ctm: [1, 0, 0, 1, 0, 0], fill: null, stroke: null, lw: 1 }, path = [];
    const saved = [], out = [];
    const numsAt = (a, k) => a.length >= k && a.slice(0, k).every(n => typeof n === 'number');
    const pt = (x, y) => path.push(toVp(...apply(gs.ctm, x, y)));
    for (const { op, args: a } of ops) {
      if (op === 'q') saved.push({ ...gs });
      else if (op === 'Q') gs = saved.pop() || gs;
      else if (op === 'cm' && numsAt(a, 6)) gs.ctm = mul(a.slice(0, 6), gs.ctm);
      else if (op === 'w' && numsAt(a, 1)) gs.lw = a[0];
      else if (op === 'scn' || op === 'SCN') gs[op === 'scn' ? 'fill' : 'stroke'] = a[a.length - 1]?.name || null;
      else if (['cs', 'sc', 'g', 'rg', 'k'].includes(op)) gs.fill = null;
      else if (['CS', 'SC', 'G', 'RG', 'K'].includes(op)) gs.stroke = null;
      else if ((op === 'm' || op === 'l') && numsAt(a, 2)) pt(a[0], a[1]);
      else if (op === 'c' && numsAt(a, 6)) { pt(a[0], a[1]); pt(a[2], a[3]); pt(a[4], a[5]); }
      else if ((op === 'v' || op === 'y') && numsAt(a, 4)) { pt(a[0], a[1]); pt(a[2], a[3]); }
      else if (op === 're' && numsAt(a, 4)) { pt(a[0], a[1]); pt(a[0] + a[2], a[1]); pt(a[0], a[1] + a[3]); pt(a[0] + a[2], a[1] + a[3]); }
      else if (FILLS.has(op) || STROKES.has(op) || op === 'n') {
        const name = (FILLS.has(op) && gs.fill) || (STROKES.has(op) && gs.stroke);
        if (name && path.length) {
          const box = boundsOf(path), pad = STROKES.has(op) ? Math.abs(gs.lw) * Math.sqrt(Math.abs(gs.ctm[0] * gs.ctm[3] - gs.ctm[1] * gs.ctm[2])) / 2 + 1 : 0;
          out.push({ name, box: [box[0] - pad, box[1] - pad, box[2] + pad, box[3] + pad] });
        }
        path = [];
      }
    }
    return out;
  }

  // The pattern (if any) each text-showing operator fills and strokes with, as { start, fill, stroke }.
  // A tiling pattern's cell is a content stream of its own and can hold text, which removing the glyphs
  // that showed it would leave in the file.
  function textPatterns(ops) {
    let gs = { fill: null, stroke: null };
    const saved = [], out = [];
    for (const { op, args: a, start } of ops) {
      if (op === 'q') saved.push({ ...gs });
      else if (op === 'Q') gs = saved.pop() || gs;
      else if (op === 'scn' || op === 'SCN') gs[op === 'scn' ? 'fill' : 'stroke'] = a[a.length - 1]?.name || null;
      else if (['cs', 'sc', 'g', 'rg', 'k'].includes(op)) gs.fill = null;
      else if (['CS', 'SC', 'G', 'RG', 'K'].includes(op)) gs.stroke = null;
      else if (TEXT_OPS_ALL.has(op)) out.push({ start, fill: gs.fill, stroke: gs.stroke });
    }
    return out;
  }

  // Which annotations of a page go: those hit by a box, the popups of any that go, and any
  // popup (/Parent) or reply (/IRT) of one that goes, until nothing changes. items[i] is
  // { hit, parent, irt, popup } with the others as indexes into items (or -1).
  function annotationDrops(items) {
    const drop = new Set(items.flatMap((it, i) => (it.hit ? [i] : [])));
    for (let changed = true; changed;) {
      changed = false;
      const add = j => { if (j >= 0 && !drop.has(j)) { drop.add(j); changed = true; } };
      items.forEach((it, i) => {
        if (drop.has(i)) add(it.popup);
        else if (drop.has(it.parent) || drop.has(it.irt)) add(i);
      });
    }
    return drop;
  }

  // lexContent keeps an inline dictionary as a flat key, value, key, value list.
  const dictKeys = tokens => (Array.isArray(tokens) ? tokens.filter((t, i) => i % 2 === 0 && t && t.name).map(t => t.name) : []);
  const repeatsText = keys => keys.some(k => ACTUAL_TEXT_KEYS.has(k));

  // BDC operators whose inline properties carry text (ActualText, Alt, E) become a bare BMC
  // with the same tag, so the marked-content nesting stays balanced. namedKeys(name) gives the
  // keys of a property list the page names in /Properties.
  function stripMarkedText(ops, namedKeys = () => []) {
    const reps = [];
    for (const o of ops) {
      if (o.op !== 'BDC') continue;
      const [tag, props] = o.args;
      const keys = props && props.dict ? dictKeys(props.dict) : props && props.name ? namedKeys(props.name) : [];
      if (repeatsText(keys)) reps.push({ start: o.start, end: o.end, text: `${tag && tag.raw ? tag.raw : '/Span'} BMC`, ...(props.name && { named: props.name }) });
    }
    return reps;
  }

  // What a form XObject's own operators would leave behind if kept: 'grouped' (text, or
  // marked content that repeats text), 'picture' (an inline image), or null.
  function formOpsVerdict(ops, namedKeys) {
    if (ops.some(o => TEXT_OPS_ALL.has(o.op))) return 'grouped';
    if (stripMarkedText(ops, namedKeys).length) return 'grouped';
    if (ops.some(o => o.op === 'BI')) return 'picture';
    return null;
  }

  // Objects reachable from the roots; children(obj) lists the keys an object points to.
  function reachable(roots, children) {
    const seen = new Set(), queue = [...roots];
    while (queue.length) {
      const k = queue.pop();
      if (k === undefined || seen.has(k)) continue;
      seen.add(k);
      for (const c of children(k)) if (!seen.has(c)) queue.push(c);
    }
    return seen;
  }

  const MESSAGES = {
    picture: "This page has a picture under the black-out box. Black out can't remove it yet.",
    type3: "This page has text in a drawn font, which can reach under the black-out box. Black out can't remove it yet.",
    pattern: "This page has a patterned fill under the black-out box. Black out can't remove it yet.",
    grouped: "This page has text inside a grouped drawing under the black-out box. Black out can't remove it yet.",
    vertical: "This page has top-to-bottom text. Black out can't remove it yet.",
    unreadable: "Black out can't read the text on this page, so it can't remove it. Nothing was saved.",
    leftover: 'Black out could not remove all the text under the box on this page. Move the box or undo the text edit next to it, then save again.',
  };

  class BlackOutError extends Error {
    constructor(kind, pageNumber) {
      super(MESSAGES[kind]);
      this.blackOut = kind;
      this.pageNumber = pageNumber;
    }
  }

  // ---- browser side (needs PDFLib, pdfjsLib and textedit.js) ----

  const N = n => PDFLib.PDFName.of(n);
  const nums = arr => (arr instanceof PDFLib.PDFArray ? arr.asArray().map(x => (x instanceof PDFLib.PDFNumber ? x.asNumber() : NaN)) : null);

  // The keys of a property list named in a resource dictionary's /Properties.
  const namedKeysIn = res => name => {
    const props = res && res.lookupMaybe(N('Properties'), PDFLib.PDFDict);
    const d = props && props.lookupMaybe(N(name), PDFLib.PDFDict);
    return d ? d.keys().map(k => k.decodeText()) : [];
  };
  // A tiling pattern is a stream and can hold text or pictures; a shading pattern is a plain dictionary.
  const isTiling = (res, name) => {
    const pats = res && res.lookupMaybe(N('Pattern'), PDFLib.PDFDict);
    return !!pats && pats.lookup(N(name)) instanceof PDFLib.PDFRawStream;
  };

  // The /G drawing of the soft mask an ExtGState named in res sets, or null.
  const smaskForm = (res, name) => {
    const gs = res && res.lookupMaybe(N('ExtGState'), PDFLib.PDFDict);
    const d = gs && name && gs.lookupMaybe(N(name), PDFLib.PDFDict);
    const sm = d && d.lookup(N('SMask'));
    const g = sm instanceof PDFLib.PDFDict && sm.lookup(N('G'));
    return g instanceof PDFLib.PDFRawStream ? g : null;
  };

  // Whether a form (a soft mask's drawing, say) holds text anywhere: its own operators, marked content
  // that repeats text, forms it draws and soft masks it sets. Too deep or unreadable counts as text.
  function formHasText(stream, resources, depth, seen) {
    if (depth > 8) return true;
    if (seen.has(stream)) return false;
    seen.add(stream);
    let ops;
    try { ops = lexContent(PDFLib.decodePDFRawStream(stream).decode()); } catch { return true; }
    const res = stream.dict.lookupMaybe(N('Resources'), PDFLib.PDFDict) || resources;
    if (formOpsVerdict(ops, namedKeysIn(res)) === 'grouped') return true;
    const xobjs = res && res.lookupMaybe(N('XObject'), PDFLib.PDFDict);
    for (const o of ops) {
      const name = o.args[0]?.name;
      if (o.op === 'gs') { const g = smaskForm(res, name); if (g && formHasText(g, res, depth + 1, seen)) return true; }
      if (o.op !== 'Do' || !xobjs || !name) continue;
      const x = xobjs.lookup(N(name));
      if (x instanceof PDFLib.PDFRawStream && x.dict.lookup(N('Subtype')) === N('Form') && formHasText(x, res, depth + 1, seen)) return true;
    }
    return false;
  }
  // Whether any soft mask the operators set (through gs) draws text.
  const masksHaveText = (ops, res) => ops.some(o => o.op === 'gs' && (g => g && formHasText(g, res, 0, new Set()))(smaskForm(res, o.args[0]?.name)));

  // What a form XObject would leave behind if kept: 'grouped' (text or marked-content text),
  // 'picture' (an image), 'pattern' (a tiling-pattern fill), or null.
  function formContents(lib, stream, resources, depth, seen) {
    if (depth > 8 || seen.has(stream)) return 'grouped'; // too deep to be sure: refuse
    seen.add(stream);
    let ops;
    try { ops = lexContent(PDFLib.decodePDFRawStream(stream).decode()); } catch { return 'grouped'; }
    const res = stream.dict.lookupMaybe(N('Resources'), PDFLib.PDFDict) || resources;
    const verdict = formOpsVerdict(ops, namedKeysIn(res));
    if (verdict) return verdict;
    if (masksHaveText(ops, res)) return 'grouped';
    if (patternPaints(ops, (x, y) => [x, y]).some(p => isTiling(res, p.name))) return 'pattern';
    const xobjs = res && res.lookupMaybe(N('XObject'), PDFLib.PDFDict);
    for (const o of ops) {
      if (o.op !== 'Do' || !xobjs || !o.args[0]?.name) continue;
      const x = xobjs.lookup(N(o.args[0].name));
      if (!(x instanceof PDFLib.PDFRawStream)) continue;
      const sub = x.dict.lookup(N('Subtype'));
      if (sub === N('Image')) return 'picture';
      if (sub === N('Form')) { const r = formContents(lib, x, res, depth + 1, seen); if (r) return r; }
    }
    return null;
  }

  // Horizontal scaling (Tz), character or word spacing on scaled text (Tm or cm), or a negative size.
  function unmodelled(r) {
    const M = r.M || [1, 0, 0, 1, 0, 0], one = v => Math.abs(v - 1) < 1e-6;
    const scaled = !one(Math.hypot(M[0], M[1])) || !one(Math.hypot(M[2], M[3]));
    return (r.Th !== undefined && !one(r.Th)) || (scaled && (r.Tc !== 0 || r.Tw !== 0)) || r.size < 0;
  }
  // A run's box grown by an em and by its spacing over every glyph, so a run placed a little differently still counts.
  function near(r) {
    const n = (r.items || []).filter(it => typeof it !== 'number').length;
    const M = r.M || [1, 0, 0, 1, 0, 0], k = Math.max(1, Math.hypot(M[0], M[1]), Math.abs(r.Th ?? 1) * Math.hypot(M[0], M[1]));
    const e = Math.max(r.em || 0, 1) + n * (Math.abs(r.Tc || 0) + Math.abs(r.Tw || 0)) * k, b = r.box;
    return [b[0] - e, b[1] - e, b[2] + e, b[3] + e];
  }

  // The plan for one page: { runReps: Map(run -> replacement), dropGroups, extra, named, whole }.
  // Throws BlackOutError when the page can't be redacted safely.
  function planPage(info, lib, index, vp, boxes, pageNumber) {
    if (!info || info.error) throw new BlackOutError('unreadable', pageNumber);
    if (info.runs.some(r => r.vertical)) throw new BlackOutError('vertical', pageNumber);
    const toVp = (x, y) => vp.convertToViewportPoint(x, y);
    // PDF.js places these by other rules than the PDF ones this reader follows, so the two can disagree on which glyphs are
    // under the box: such a run near the box is not modelled, and the page can't be redacted
    if (info.runs.some(r => unmodelled(r) && hitsAny(near(r), boxes))) throw new BlackOutError('unreadable', pageNumber);
    const ops = lexContent(info.content);
    // PDF.js saves and restores the text position with q and Q inside a text object, which the text reader does not model
    let inText = false;
    for (const o of ops) {
      if (inText && (o.op === 'q' || o.op === 'Q' || o.op === 'cm' || o.op === 'BT')) throw new BlackOutError('unreadable', pageNumber);
      if (o.op === 'BT') inText = true;
      else if (o.op === 'ET') inText = false;
    }
    const resources = lib.getPage(index).node.Resources();
    const xobjs = resources && resources.lookupMaybe(N('XObject'), PDFLib.PDFDict);
    // a soft mask is drawn like a grouped drawing, anywhere on the page: text in it would stay
    if (masksHaveText(ops, resources)) throw new BlackOutError('grouped', pageNumber);
    for (const pl of placements(ops)) {
      if (pl.kind === 'BI') { if (hitsAny(mappedBox(pl.ctm, toVp), boxes)) throw new BlackOutError('picture', pageNumber); continue; }
      const x = pl.name && xobjs && xobjs.lookup(N(pl.name));
      if (!(x instanceof PDFLib.PDFRawStream)) continue;
      const sub = x.dict.lookup(N('Subtype'));
      if (sub === N('Image')) {
        if (hitsAny(mappedBox(pl.ctm, toVp), boxes)) throw new BlackOutError('picture', pageNumber);
      } else if (sub === N('Form')) {
        const m = nums(x.dict.lookup(N('Matrix'))) || [1, 0, 0, 1, 0, 0], bb = nums(x.dict.lookup(N('BBox')));
        const box = bb && bb.length === 4 && bb.every(Number.isFinite) && m.every(Number.isFinite)
          ? mappedBox(mul(m, pl.ctm), toVp, [Math.min(bb[0], bb[2]), Math.min(bb[1], bb[3]), Math.max(bb[0], bb[2]), Math.max(bb[1], bb[3])])
          : [-Infinity, -Infinity, Infinity, Infinity];
        if (!hitsAny(box, boxes)) continue;
        const left = formContents(lib, x, resources, 0, new Set());
        if (left) throw new BlackOutError(left, pageNumber);
      }
    }
    // This reader ends inline image data only at whitespace EI whitespace, while PDF.js ends AHx data at '>' and DCT data at
    // FFD9, so text after an inline image could be hidden from it: a page with one anywhere is not redacted
    if (ops.some(o => o.op === 'BI')) throw new BlackOutError('unreadable', pageNumber);
    if (patternPaints(ops, toVp).some(p => isTiling(resources, p.name) && hitsAny(p.box, boxes))) throw new BlackOutError('pattern', pageNumber);
    const paints = new Map(textPatterns(ops).map(t => [t.start, t]));
    for (const r of info.runs) {
      const t = paints.get(r.start);
      if (t && [t.fill, t.stroke].some(n => n && isTiling(resources, n)) && runHits(r, boxes, toVp).some(Boolean)) throw new BlackOutError('pattern', pageNumber);
    }
    // a Type3 glyph is drawn by its own procedure, which can paint anywhere on the page, so any Type3 text stops Black out
    if (info.runs.some(r => info.fonts.get(r.fontKey)?.face.isType3Font)) throw new BlackOutError('type3', pageNumber);

    const runReps = new Map();
    let whole = 0;
    for (const r of info.runs) {
      const fi = info.fonts.get(r.fontKey);
      const rep = planRun(r, boxes, toVp, fi && !fi.face.composite ? 1 : fi && fi.bpc);
      if (!rep) continue;
      runReps.set(r, rep.text);
      if (rep.whole) whole++;
    }
    const dropGroups = new Set(info.groups.filter(g => g.newText !== undefined && g.runs.some(r => runReps.has(r))));
    const extra = stripMarkedText(ops, namedKeysIn(resources));
    return { runReps, dropGroups, extra, named: extra.filter(r => r.named).map(r => r.named), whole };
  }

  // On the copied page: drop annotations that overlap a box (they draw on top of the page, so
  // they would show through it), point the rest at this page, and take the text out of the
  // named property lists whose BDC the plan turned into BMC.
  function cleanPage(page, vp, boxes, plan) {
    const props = page.node.Resources()?.lookupMaybe(N('Properties'), PDFLib.PDFDict);
    for (const name of plan.named) {
      const d = props && props.lookupMaybe(N(name), PDFLib.PDFDict);
      if (d) for (const k of ACTUAL_TEXT_KEYS) d.delete(N(k));
    }
    const annots = page.node.Annots();
    if (!annots) return;
    const toVp = (x, y) => vp.convertToViewportPoint(x, y);
    const dicts = annots.asArray().map((_, i) => annots.lookup(i));
    const at = new Map(dicts.map((d, i) => [d, i]));
    const idx = (d, key) => (d instanceof PDFLib.PDFDict && at.has(d.lookup(N(key))) ? at.get(d.lookup(N(key))) : -1);
    const items = dicts.map(a => {
      const rect = a instanceof PDFLib.PDFDict && nums(a.lookup(N('Rect')));
      const box = rect && rect.length === 4 && rect.every(Number.isFinite)
        ? mappedBox([1, 0, 0, 1, 0, 0], toVp, [Math.min(rect[0], rect[2]), Math.min(rect[1], rect[3]), Math.max(rect[0], rect[2]), Math.max(rect[1], rect[3])])
        : null;
      return { hit: !box || hitsAny(box, boxes), parent: idx(a, 'Parent'), irt: idx(a, 'IRT'), popup: idx(a, 'Popup') };
    });
    const drop = annotationDrops(items);
    // A dropped form field (widget) also leaves its parent field's /Kids, or a kept field that shares the
    // parent would keep its value and appearance in the file; a parent left with no kids leaves its own.
    const seen = new Set(), gone = new Set();
    const unlink = d => {
      if (seen.has(d)) return;
      seen.add(d);
      const parent = d instanceof PDFLib.PDFDict ? d.lookup(N('Parent')) : null;
      if (!(parent instanceof PDFLib.PDFDict) || at.has(parent)) return; // a popup's note is handled above
      const kids = parent.lookup(N('Kids'));
      if (!(kids instanceof PDFLib.PDFArray)) return;
      for (let k = kids.size() - 1; k >= 0; k--) if (kids.lookup(k) === d) kids.remove(k);
      if (kids.size() === 0) { gone.add(parent); unlink(parent); }
    };
    for (const i of drop) {
      if (dicts[i] instanceof PDFLib.PDFDict) gone.add(dicts[i]);
      unlink(dicts[i]);
    }
    for (let i = dicts.length - 1; i >= 0; i--) {
      const a = dicts[i];
      if (drop.has(i)) { annots.remove(i); continue; }
      if (!(a instanceof PDFLib.PDFDict)) continue;
      a.set(N('P'), page.ref);
      // a kept note must not keep a dropped popup reachable
      if (drop.has(items[i].popup)) a.delete(N('Popup'));
      // nor a kept button whose reset or submit action names a dropped field
      for (const act of actionsOf(a)) {
        const fields = act.lookup(N('Fields'));
        if (fields instanceof PDFLib.PDFArray) for (let k = fields.size() - 1; k >= 0; k--) if (gone.has(fields.lookup(k))) fields.remove(k);
      }
    }
    // Something outside this page can still point at what went (a reply's /IRT on another page, a button
    // there): empty it, so nothing it held stays in the file.
    for (const d of gone) for (const k of d.keys()) d.delete(k);
  }

  // The actions of an annotation: /A, each /AA entry, and every /Next after them.
  function actionsOf(a) {
    const out = [], queue = [a.lookup(N('A'))];
    const aa = a.lookup(N('AA'));
    if (aa instanceof PDFLib.PDFDict) for (const k of aa.keys()) queue.push(aa.lookup(k));
    while (queue.length && out.length < 1000) {
      const x = queue.pop();
      if (x instanceof PDFLib.PDFArray) { for (let k = 0; k < x.size(); k++) queue.push(x.lookup(k)); continue; }
      if (!(x instanceof PDFLib.PDFDict) || out.includes(x)) continue;
      out.push(x);
      queue.push(x.lookup(N('Next')));
    }
    return out;
  }

  // Document-wide clean-up once any page has a Black out box: no Info, no XMP, no page
  // thumbnails or PieceInfo, stub out page copies that are not in the page tree (pdf-lib
  // makes them when an annotation or link points at a page), then delete every object
  // nothing points to, which is where the replaced content streams went.
  function scrub(out) {
    const ctx = out.context;
    ctx.trailerInfo.Info = undefined;
    const pageRefs = new Set(out.getPages().map(p => p.ref));
    const dictOf = o => (o instanceof PDFLib.PDFDict ? o : o && o.dict instanceof PDFLib.PDFDict ? o.dict : null);
    for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
      const d = dictOf(obj);
      if (!d) continue;
      d.delete(N('Metadata'));
      d.delete(N('PieceInfo'));
      if (d.lookup(N('Type')) === N('Page')) {
        d.delete(N('Thumb'));
        if (!pageRefs.has(ref)) for (const k of ['Contents', 'Resources', 'Annots']) d.delete(N(k));
      }
    }
    const kids = o => {
      if (o instanceof PDFLib.PDFRef) return [o];
      if (o instanceof PDFLib.PDFArray) return o.asArray().flatMap(kids);
      const d = dictOf(o);
      return d ? d.values().flatMap(kids) : [];
    };
    const keep = reachable([ctx.trailerInfo.Root], ref => kids(ctx.lookup(ref)));
    for (const [ref] of ctx.enumerateIndirectObjects()) if (!keep.has(ref)) ctx.delete(ref);
  }

  // Reads the saved file back with PDF.js and pdf-lib and checks that no glyph of the
  // rewritten stream is under a box. checks: [{ outIndex, rotation, boxes, streamNumber, pageNumber }]
  async function verify(bytes, checks) {
    if (!checks.length) return;
    const doc = await pdfjsLib.getDocument({ data: bytes.slice(), isEvalSupported: false }).promise;
    try {
      const lib = await PDFLib.PDFDocument.load(bytes, { ignoreEncryption: true });
      for (const c of checks) {
        const page = await doc.getPage(c.outIndex + 1);
        const vp = page.getViewport({ scale: 1, rotation: c.rotation });
        let info;
        try { info = await analyzePageText(page, lib, c.outIndex, vp); } catch (err) { console.warn('Black out could not read the saved page back', err); throw new BlackOutError('leftover', c.pageNumber); }
        // only the stream Black out rewrote: text the owner added on top is theirs to keep
        const contents = lib.getPage(c.outIndex).node.Contents();
        const refs = contents instanceof PDFLib.PDFArray ? contents.asArray() : [contents];
        let from = 0, to = -1;
        for (const r of refs) {
          const len = PDFLib.decodePDFRawStream(lib.context.lookup(r)).decode().length;
          if (r instanceof PDFLib.PDFRef && r.objectNumber === c.streamNumber) { to = from + len; break; }
          from += len + 1;
        }
        if (to < 0) throw new BlackOutError('leftover', c.pageNumber);
        const toVp = (x, y) => vp.convertToViewportPoint(x, y);
        for (const r of info.runs) {
          if (r.start < from || r.start >= to) continue;
          if (runHits(r, c.boxes, toVp).some(Boolean)) throw new BlackOutError('leftover', c.pageNumber);
        }
      }
    } finally { doc.destroy(); }
  }

  const api = { overlaps, hitsAny, mappedBox, glyphBoxes, runHits, planRun, placements, patternPaints, textPatterns, annotationDrops, stripMarkedText, formOpsVerdict, reachable, MESSAGES, BlackOutError, planPage, cleanPage, scrub, verify };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.pdfEditorRedact = api;
})();
