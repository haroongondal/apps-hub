// PDF editor core, shared by the desktop shell (desktop.html) and the mobile
// shell (mobile.html). A classic script on purpose (no ES modules) so both keep
// working from file://. The host boot script calls it with an adapter:
//
//   pdfEditorShell({ savePdf, pickPdf, pickImage, alert, confirm,
//                    emitDocumentLoaded, supports: { dragDrop, keyboard, fileInputs } })
//
// The phone also gives sign(pageIndex, x, y), command(type, payload), supports.resize and supports.answersSave: it writes
// the file itself and answers savePdf's third argument, the save's id, with the command 'saved'.
window.pdfEditorShell = function (main) {
  const A = main;
  const AR = window.pdfEditorArabic;
  const RD = window.pdfEditorRedact;
  const RP = window.pdfEditorPages;
  const S = 1.5, SVG = 'http://www.w3.org/2000/svg';
  const $ = s => document.querySelector(s);
  const sources = [];   // { bytes, doc, lib }
  let pages = [];       // { src, index, rot, vp, annots, slot, frame, pageEl, layer }
  let tool = 'select', sel = null, fileName = 'document';
  const hist = [];
  // The document as opened or last saved (RP.docKey); the phone asks __editorChanged before Leave asks about losing changes.
  const marks = RP.saveMarks();
  const keyNow = () => RP.docKey(sources.length, pages);
  const markClean = () => marks.opened(keyNow());
  window.__editorChanged = () => {
    try { return marks.clean() === null ? pages.length > 0 : keyNow() !== marks.clean(); } catch { return true; }
  };

  async function loadPdf(file, append) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    // PDF.js detaches the buffer it is given, so pass a copy and keep the original for saving
    // PDF.js 3.x font eval is exploitable (CVE-2024-4367); this is the upstream mitigation
    const doc = await pdfjsLib.getDocument({ data: bytes.slice(), isEvalSupported: false }).promise;
    if (!append) { pages.forEach(unpaint); sources.length = 0; pages = []; hist.length = 0; sel = null; fileName = file.name.replace(/\.pdf$/i, ''); }
    const src = sources.push({ bytes, doc }) - 1;
    // pages are drawn only near the screen (refreshPaint), so a long file does not hold a canvas per page
    for (let i = 0; i < doc.numPages; i++) {
      const p = await doc.getPage(i + 1);
      const pg = { src, index: i, rot: 0, vp: p.getViewport({ scale: 1 }), annots: [], pdfPage: p };
      buildPage(pg, p);
      pages.push(pg);
    }
    const displayName = sources.length > 1 ? `${fileName} (+${sources.length - 1} merged)` : file.name;
    $('#name').textContent = displayName;
    $('#save').disabled = false;
    layout();
    if (tool === 'edittext') analyzeAll();
    if (!append) markClean(); // a merge is a change
    A.emitDocumentLoaded({ ok: true, name: displayName, pages: pages.length });
    void reportDocInfo(pages.slice());
  }

  // Failure here only costs the document its text search, so it must never reach the user.
  async function reportDocInfo(snapshot) {
    if (!A.emitDocInfo) return;
    try {
      const text = [];
      let total = 0;
      for (const pg of snapshot) {
        let pageText = '';
        try {
          const content = await pg.pdfPage.getTextContent();
          pageText = content.items.map(it => it.str + (it.hasEOL ? '\n' : '')).join('');
        } catch (err) { console.warn('docInfo text failed on a page', err); }
        text.push(pageText);
        total += pageText.length;
        if (total >= 1000000) break;
      }
      let thumb;
      try {
        const first = snapshot[0].pdfPage;
        const vp = first.getViewport({ scale: 320 / first.getViewport({ scale: 1 }).width });
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(vp.width);
        canvas.height = Math.ceil(vp.height);
        await first.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
        thumb = canvas.toDataURL('image/jpeg', 0.7);
      } catch (err) { console.warn('docInfo cover failed', err); }
      A.emitDocInfo({ pages: snapshot.length, text, thumb });
    } catch (err) { console.warn('docInfo failed', err); }
  }

  async function analyzeAll() {
    for (const pg of pages) {
      if (pg.text || pg.analyzing) continue;
      pg.analyzing = true;
      const s = sources[pg.src];
      try {
        s.lib ??= await PDFLib.PDFDocument.load(s.bytes, { ignoreEncryption: true });
        if (s.lib.isEncrypted) throw new Error('this PDF is protected');
        pg.text = await analyzePageText(pg.pdfPage, s.lib, pg.index, pg.vp);
      } catch (err) { pg.text = { groups: [], error: err.message }; }
      renderAnnots(pg);
    }
  }

  // Edited text hides the canvas glyphs under it, so paint the box in the page's own colours, not white on black.
  function pageInk(pg, [x0, y0, x1, y1]) {
    const c = pg.canvas, k = c.width / pg.vp.width, m = 2;
    const sx = Math.max(0, Math.floor(x0 * k) - m), sy = Math.max(0, Math.floor(y0 * k) - m);
    const w = Math.min(c.width - sx, Math.ceil((x1 - x0) * k) + 2 * m), h = Math.min(c.height - sy, Math.ceil((y1 - y0) * k) + 2 * m);
    if (w <= 0 || h <= 0) return null;
    const d = c.getContext('2d').getImageData(sx, sy, w, h).data, counts = new Map();
    const at = i => [d[i], d[i + 1], d[i + 2], d[i + 3]];
    for (let x = 0; x < w; x++) for (const y of [0, h - 1]) { const p = at((y * w + x) * 4).join(); counts.set(p, (counts.get(p) ?? 0) + 1); }
    for (let y = 0; y < h; y++) for (const x of [0, w - 1]) { const p = at((y * w + x) * 4).join(); counts.set(p, (counts.get(p) ?? 0) + 1); }
    const bg = [...counts].sort((a, b) => b[1] - a[1])[0][0].split(',').map(Number);
    if (bg[3] === 0) return null; // not painted yet
    let ink = bg, far = -1;
    for (let i = 0; i < d.length; i += 4) {
      const dist = Math.abs(d[i] - bg[0]) + Math.abs(d[i + 1] - bg[1]) + Math.abs(d[i + 2] - bg[2]);
      if (dist > far) { far = dist; ink = at(i); }
    }
    const css = ([r, g, b]) => `rgb(${r}, ${g}, ${b})`;
    return { bg: css(bg), ink: css(ink) };
  }

  function textBox(pg, g) {
    const e = document.createElement('div'), [x0, y0, x1, y1] = g.box;
    pg.painted.then(() => {
      const ink = pageInk(pg, g.box);
      if (ink) e.style.setProperty('--tb-bg', ink.bg), e.style.setProperty('--tb-ink', ink.ink);
    });
    e.className = 'tbox' + (g.newText !== undefined ? ' edited' : '');
    Object.assign(e.style, { left: x0 * S + 'px', top: y0 * S + 'px', minWidth: (x1 - x0) * S + 'px', height: (y1 - y0) * S + 'px', lineHeight: (y1 - y0) * S + 'px', fontSize: g.em * S + 'px', ...cssFontFor(g.face) });
    e.textContent = g.newText ?? g.text;
    if (tool === 'edittext') e.contentEditable = 'plaintext-only';
    e.onkeydown = ev => { if (ev.key === 'Enter') { ev.preventDefault(); e.blur(); } };
    e.oninput = () => {
      const v = e.innerText.replace(/\n/g, ' ');
      g.newText = v === g.text ? undefined : v;
      e.classList.toggle('edited', g.newText !== undefined);
    };
    return e;
  }

  // pg.painted resolves once the page is drawn; a freed page gets a new one for its next drawing.
  function paint(pg) {
    if (pg.task) return;
    const dpr = devicePixelRatio || 1, c = pg.canvas;
    c.width = pg.vp.width * S * dpr;
    c.height = pg.vp.height * S * dpr;
    const task = pg.pdfPage.render({ canvasContext: c.getContext('2d', { willReadFrequently: true }), viewport: pg.pdfPage.getViewport({ scale: S * dpr }) });
    const done = pg.donePaint;
    pg.task = task;
    task.promise.then(() => { if (pg.task === task) done(); }, () => { if (pg.task === task) done(); });
  }
  function unpaint(pg) {
    if (!pg.task) return;
    pg.task.cancel();
    pg.task = null;
    pg.canvas.width = pg.canvas.height = 0;
    pg.painted = new Promise(r => { pg.donePaint = r; });
  }
  function refreshPaint() {
    const plan = RP.paintPlan(pages.map(pg => { const r = pg.frame.getBoundingClientRect(); return [r.top, r.bottom]; }), 0, innerHeight, new Set(pages.flatMap((pg, i) => (pg.task ? [i] : []))));
    plan.free.forEach(i => unpaint(pages[i]));
    plan.paint.forEach(i => paint(pages[i]));
  }
  let paintQueued = false;
  const queuePaint = () => { if (!paintQueued) { paintQueued = true; requestAnimationFrame(() => { paintQueued = false; refreshPaint(); }); } };
  // capture: the mobile shell scrolls #scroller, the desktop one the page
  document.addEventListener('scroll', queuePaint, { capture: true, passive: true });
  addEventListener('resize', queuePaint);

  function buildPage(pg, pdfPage) {
    const W = pg.vp.width * S, H = pg.vp.height * S;
    const canvas = Object.assign(document.createElement('canvas'), { width: 0, height: 0 });
    Object.assign(canvas.style, { width: W + 'px', height: H + 'px' });
    pg.canvas = canvas;
    pg.pdfPage = pdfPage;
    pg.task = null;
    pg.painted = new Promise(r => { pg.donePaint = r; });
    pg.layer = Object.assign(document.createElement('div'), { className: 'layer' });
    pg.pageEl = Object.assign(document.createElement('div'), { className: 'page' });
    Object.assign(pg.pageEl.style, { width: W + 'px', height: H + 'px' });
    pg.pageEl.append(canvas, pg.layer);
    pg.frame = Object.assign(document.createElement('div'), { className: 'frame' });
    pg.frame.append(pg.pageEl);
    pg.bar = Object.assign(document.createElement('div'), { className: 'pbar' });
    pg.slot = Object.assign(document.createElement('div'), { className: 'slot' });
    pg.slot.append(pg.bar, pg.frame);
    wireLayer(pg);
  }

  const ICONS = {
    up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
    down: '<path d="M12 5v14M6 13l6 6 6-6"/>',
    left: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
    right: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
    trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  };
  // The page crossing the viewport's middle line is the one the page rail marks as current.
  const spy = new IntersectionObserver(entries => entries.forEach(e => {
    if (!e.isIntersecting) return;
    document.querySelectorAll('.slot[aria-current]').forEach(s => s.removeAttribute('aria-current'));
    e.target.setAttribute('aria-current', 'page');
  }), { rootMargin: '-50% 0px -50% 0px' });

  function layout() {
    $('#pages').replaceChildren(...pages.map((pg, n) => {
      const W = pg.vp.width * S, H = pg.vp.height * S, side = pg.rot % 180 !== 0;
      Object.assign(pg.frame.style, { width: (side ? H : W) + 'px', height: (side ? W : H) + 'px' });
      pg.pageEl.style.transform = `translate(-50%,-50%) rotate(${pg.rot}deg)`;
      const btn = (icon, title, fn, off) => {
        const b = document.createElement('button');
        b.className = 'ui-btn ui-btn--ghost ui-btn--icon';
        b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[icon]}</svg>`;
        b.title = title; b.setAttribute('aria-label', title); b.disabled = !!off; b.onclick = fn; return b;
      };
      pg.bar.replaceChildren(
        Object.assign(document.createElement('span'), { className: 'pnum', textContent: `Page ${n + 1} of ${pages.length}` }),
        btn('up', 'Move up', () => move(n, -1), n === 0),
        btn('down', 'Move down', () => move(n, 1), n === pages.length - 1),
        btn('left', 'Rotate left', () => { pg.rot = (pg.rot + 270) % 360; layout(); }),
        btn('right', 'Rotate right', () => { pg.rot = (pg.rot + 90) % 360; layout(); }),
        btn('trash', 'Delete page', async () => { if (await A.confirm(`Delete page ${n + 1}?`)) { unpaint(pages.splice(n, 1)[0]); layout(); } }, pages.length === 1),
      );
      renderAnnots(pg);
      return pg.slot;
    }));
    spy.disconnect();
    pages.forEach(pg => spy.observe(pg.slot));
    if (!pages.length) $('#pages').innerHTML = '<p id="empty">Open a PDF to start.</p>';
    refreshPaint();
    // and again once the mobile shell's width-fit has scaled the pages
    requestAnimationFrame(queuePaint);
  }

  function move(n, d) { [pages[n], pages[n + d]] = [pages[n + d], pages[n]]; layout(); }

  function renderAnnots(pg) {
    const boxes = (pg.text?.groups || []).filter(g => tool === 'edittext' || g.newText !== undefined).map(g => textBox(pg, g));
    pg.layer.replaceChildren(...boxes, ...pg.annots.map(a => {
      let e;
      if (a.type === 'draw') {
        e = document.createElementNS(SVG, 'svg');
        e.setAttribute('viewBox', `0 0 ${pg.vp.width} ${pg.vp.height}`);
        const pl = document.createElementNS(SVG, 'polyline');
        pl.setAttribute('points', a.pts.map(p => p.join(',')).join(' '));
        Object.entries({ fill: 'none', stroke: a.color, 'stroke-width': a.size, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }).forEach(([k, v]) => pl.setAttribute(k, v));
        e.append(pl);
      } else {
        e = document.createElement(a.type === 'image' ? 'img' : 'div');
        Object.assign(e.style, { left: a.x * S + 'px', top: a.y * S + 'px' });
        if (a.type !== 'text') Object.assign(e.style, { width: a.w * S + 'px', height: a.h * S + 'px' });
        if (a.type === 'rect') Object.assign(e.style, { background: a.color, opacity: a.opacity });
        if (a.type === 'image') { e.src = a.data; e.draggable = false; e.alt = ''; }
        if (a.type === 'text') {
          Object.assign(e.style, { fontSize: a.size * S + 'px', color: a.color });
          e.textContent = a.text;
          e.contentEditable = tool === 'text' ? 'plaintext-only' : 'false';
          e.oninput = () => { a.text = e.innerText; };
          e.onblur = () => { if (!a.text.trim()) { remove(pg, a); } };
        }
      }
      e.classList.add('annot', a.type === 'rect' ? 'rect' : a.type);
      if (a === sel) e.classList.add('sel');
      e.annot = a;
      return e;
    }));
    if (A.supports.resize && sel?.type === 'image' && tool === 'select' && pg.annots.includes(sel)) {
      const grip = Object.assign(document.createElement('div'), { className: 'grip' });
      Object.assign(grip.style, { left: (sel.x + sel.w) * S + 'px', top: (sel.y + sel.h) * S + 'px' });
      pg.layer.append(grip);
    }
  }

  function local(pg, e) {
    // Derive css-px-per-pt from the box itself, so CSS scaling (the mobile
    // width-fit transform) cannot skew coordinates; it equals S on desktop.
    const r = pg.pageEl.getBoundingClientRect();
    const pt = r.width / (pg.rot % 180 ? pg.vp.height : pg.vp.width);
    const t = -pg.rot * Math.PI / 180;
    const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
    return [(dx * Math.cos(t) - dy * Math.sin(t)) / pt + pg.vp.width / 2, (dx * Math.sin(t) + dy * Math.cos(t)) / pt + pg.vp.height / 2];
  }

  function add(pg, a) { pg.annots.push(a); hist.push([pg, a]); return a; }
  function remove(pg, a) { pg.annots = pg.annots.filter(x => x !== a); if (sel === a) sel = null; renderAnnots(pg); }
  const style = () => ({ color: $('#color').value, size: +$('#size').value || 14 });

  let pendingImage = null;

  function wireLayer(pg) {
    let drag = null;
    pg.layer.addEventListener('pointerdown', e => {
      if (tool === 'edittext') {
        if (pg.text?.error) A.alert(`Text on this page can't be edited: ${pg.text.error}`);
        return;
      }
      const hit = e.target.closest('.annot')?.annot;
      const [x, y] = local(pg, e);
      if (tool === 'text' && hit?.type === 'text') return;
      e.preventDefault();
      if (tool === 'select' && e.target.classList.contains('grip')) {
        drag = { kind: 'size', a: sel };
      } else if (tool === 'select') {
        sel = hit || null;
        pages.forEach(renderAnnots);
        if (hit) drag = { kind: 'move', a: hit, last: [x, y] };
      } else if (tool === 'text') {
        const a = add(pg, { type: 'text', x, y: y - style().size * 0.6, text: '', ...style() });
        renderAnnots(pg);
        [...pg.layer.children].find(c => c.annot === a).focus();
      } else if (tool === 'draw') {
        drag = { kind: 'draw', a: add(pg, { type: 'draw', pts: [[x, y]], ...style() }) };
      } else if (tool === 'highlight' || tool === 'whiteout' || tool === 'blackout') {
        // White-out only paints over; a Black out box also removes the text under it on Save (redact.js)
        const hl = tool === 'highlight', bo = tool === 'blackout';
        drag = { kind: 'rect', from: [x, y], a: add(pg, { type: 'rect', x, y, w: 0, h: 0, color: hl ? $('#color').value : bo ? '#000000' : '#ffffff', opacity: hl ? 0.35 : 1, ...(bo && { blackout: true }) }) };
      } else if (tool === 'image') {
        pendingImage = { pg, x, y };
        A.pickImage(pages.indexOf(pg), x, y);
      } else if (tool === 'sign') {
        A.sign(pages.indexOf(pg), x, y);
      }
      if (drag) pg.layer.setPointerCapture(e.pointerId);
    });
    pg.layer.addEventListener('pointermove', e => {
      if (!drag) return;
      const [x, y] = local(pg, e), a = drag.a;
      if (drag.kind === 'move') {
        const dx = x - drag.last[0], dy = y - drag.last[1];
        drag.last = [x, y];
        if (a.pts) a.pts = a.pts.map(([px, py]) => [px + dx, py + dy]); else { a.x += dx; a.y += dy; }
      } else if (drag.kind === 'size') Object.assign(a, RP.resized(a, x, y));
      else if (drag.kind === 'draw') a.pts.push([x, y]);
      else if (drag.kind === 'rect') {
        a.x = Math.min(x, drag.from[0]); a.y = Math.min(y, drag.from[1]);
        a.w = Math.abs(x - drag.from[0]); a.h = Math.abs(y - drag.from[1]);
      }
      renderAnnots(pg);
    });
    pg.layer.addEventListener('pointerup', () => {
      if (drag?.kind === 'rect' && drag.a.w < 3 && drag.a.h < 3) remove(pg, drag.a);
      drag = null;
    });
  }

  // normalise every format to PNG so saving only needs embedPng
  function placeImage(pg, x, y, img) {
    const c = Object.assign(document.createElement('canvas'), { width: img.naturalWidth, height: img.naturalHeight });
    c.getContext('2d').drawImage(img, 0, 0);
    const w = Math.min(200, img.naturalWidth);
    add(pg, { type: 'image', x, y, w, h: w * img.naturalHeight / img.naturalWidth, data: c.toDataURL('image/png') });
    renderAnnots(pg);
  }

  // The signature as it stands upright to the owner, also on a page they turned: turned back by that turn, see-through paper kept.
  function pngOf(img, rot) {
    const t = RP.turnedBack(rot, img.naturalWidth, img.naturalHeight);
    const c = Object.assign(document.createElement('canvas'), { width: t.width, height: t.height }), g = c.getContext('2d');
    g.setTransform(...t.matrix);
    g.drawImage(img, 0, 0);
    return c.toDataURL('image/png');
  }

  if (A.supports.fileInputs) {
    $('#imgpick').onchange = async e => {
      const f = e.target.files[0]; e.target.value = '';
      if (!f || !pendingImage) return;
      const img = new Image();
      img.src = URL.createObjectURL(f);
      const { pg, x, y } = pendingImage;
      pendingImage = null;
      try { await img.decode(); } catch { return A.alert('Could not read that image.'); }
      URL.revokeObjectURL(img.src);
      placeImage(pg, x, y, img);
    };
  }

  function setTool(t) {
    tool = t; document.body.dataset.tool = t;
    if (t === 'edittext') analyzeAll();
    document.querySelectorAll('button[data-tool]').forEach(b => b.setAttribute('aria-pressed', b.dataset.tool === t));
    const hint = $('#toolHint');
    if (hint) hint.hidden = t !== 'blackout';
    const signHint = $('#signHint');
    if (signHint) signHint.hidden = t !== 'sign';
    pages.forEach(renderAnnots);
  }
  document.querySelectorAll('button[data-tool]').forEach(b => b.onclick = () => setTool(b.dataset.tool));

  function deleteSelected() { const pg = pages.find(p => p.annots.includes(sel)); if (pg) remove(pg, sel); }
  function undo() {
    const step = RP.undoTarget(hist, pages);
    if (step) remove(...step);
  }
  $('#del').onclick = deleteSelected;
  $('#undo').onclick = undo;
  if (A.supports.keyboard) {
    document.addEventListener('keydown', e => {
      if (e.target.isContentEditable || e.target.tagName === 'INPUT') return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && sel) { e.preventDefault(); deleteSelected(); }
      if (e.key === 'z' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); undo(); }
    });
  }

  const openFile = (f, append) => f && loadPdf(f, append && sources.length > 0).catch(err => {
    // The phone app shows its own alert from emitDocumentLoaded, so the page adds no second message there.
    if (!A.supports.openFailureShown) A.alert(AR.openFailureMessage(err));
    A.emitDocumentLoaded({ ok: false, name: f?.name ?? fileName, error: err.message });
  });
  if (A.supports.fileInputs) {
    $('#open').onchange = e => { openFile(e.target.files[0], false); e.target.value = ''; };
    $('#merge').onchange = e => { openFile(e.target.files[0], true); e.target.value = ''; };
  }
  if (A.supports.dragDrop) {
    addEventListener('dragover', e => e.preventDefault());
    addEventListener('drop', async e => {
      e.preventDefault();
      const append = sources.length > 0 && await A.confirm('Append to the current document? (Cancel replaces it)');
      openFile(e.dataTransfer.files[0], append);
    });
  }

  const toRgb = h => PDFLib.rgb(...[1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255));

  async function buildPdf() {
    const { PDFDocument, StandardFonts, LineCapStyle } = PDFLib;
    // any Black out box: the saved file carries no title, author, producer or other metadata
    const blackout = pages.some(pg => pg.annots.some(a => a.blackout));
    const out = await PDFDocument.create({ updateMetadata: !blackout });
    const checks = [];
    const font = await out.embedFont(StandardFonts.Helvetica), fontCache = new Map(), png = RP.pngEmbedder(out);
    const forms = [], outlines = [];
    const copied = await Promise.all(sources.map(async (s, src) => {
      const lib = await PDFDocument.load(s.bytes, { ignoreEncryption: true });
      // pdf-lib can't decrypt: pages copied from a protected file would save blank or broken
      if (lib.isEncrypted) throw Object.assign(new Error('encrypted'), { encrypted: true });
      const idx = pages.filter(p => p.src === src).map(p => p.index);
      // not out.copyPages: links to other pages must land on the copies in the page tree
      // and the form and bookmarks come along, unless Black out keeps the whole catalog out of the file
      const cp = await RP.copyPagesLinked(out, lib, idx, { form: !blackout, outline: !blackout });
      forms[src] = cp.form;
      outlines[src] = cp.outline;
      return new Map(idx.map((i, k) => [i, cp[k]]));
    }));
    for (const [n, pg] of pages.entries()) {
      const p = copied[pg.src].get(pg.index);
      out.addPage(p);
      RP.turnPage(p, pg.rot);
      const boxes = pg.annots.filter(a => a.blackout && a.w > 0 && a.h > 0).map(a => [a.x, a.y, a.x + a.w, a.y + a.h]);
      let plan = null;
      if (boxes.length) {
        const s = sources[pg.src];
        s.lib ??= await PDFDocument.load(s.bytes, { ignoreEncryption: true });
        if (!pg.text) {
          try { pg.text = await analyzePageText(pg.pdfPage, s.lib, pg.index, pg.vp); } catch (err) { pg.text = { groups: [], error: err.message }; }
        }
        plan = RD.planPage(pg.text, s.lib, pg.index, pg.vp, boxes, n + 1);
        RD.cleanPage(p, pg.vp, boxes, plan);
      }
      if (plan || pg.text?.groups?.some(g => g.newText !== undefined)) {
        const bytes = await rewritePageText(pg.text, out, p, fontCache, plan);
        const ref = out.context.register(out.context.flateStream(bytes));
        p.node.set(PDFLib.PDFName.of('Contents'), out.context.obj([ref]));
        if (plan) checks.push({ outIndex: n, rotation: pg.vp.rotation, boxes, streamNumber: ref.objectNumber, pageNumber: n + 1 });
      }
      const P = (x, y) => pg.vp.convertToPdfPoint(x, y);
      const box = a => { const [x1, y1] = P(a.x, a.y), [x2, y2] = P(a.x + a.w, a.y + a.h); return { x: Math.min(x1, x2), y: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) }; };
      for (const a of pg.annots) {
        if (a.type === 'rect') p.drawRectangle({ ...box(a), color: a.blackout ? PDFLib.rgb(0, 0, 0) : toRgb(a.color), opacity: a.blackout ? 1 : a.opacity });
        // pictures and text are drawn turned with the page's own /Rotate, so they show upright where the owner put them
        if (a.type === 'image') p.drawImage(await png(a.data), { ...RP.upright(pg.vp, a.x, a.y + a.h), width: a.w, height: a.h });
        if (a.type === 'draw') for (let i = 1; i < a.pts.length; i++) {
          const [sx, sy] = P(...a.pts[i - 1]), [ex, ey] = P(...a.pts[i]);
          p.drawLine({ start: { x: sx, y: sy }, end: { x: ex, y: ey }, thickness: a.size, color: toRgb(a.color), lineCap: LineCapStyle.Round });
        }
        // shortcut: Helvetica (WinAnsi) only; embed a TTF via fontkit if needed.
        // Arabic-script boxes are drawn with the browser's shaping and embedded as a PNG (arabic-text.js): not selectable, not searchable.
        if (a.type === 'text' && AR.hasArabicScript(a.text)) {
          const { blob, width, height } = await AR.renderTextBox(a);
          p.drawImage(await out.embedPng(await blob.arrayBuffer()), { ...RP.upright(pg.vp, a.x, a.y + height), width, height });
        } else if (a.type === 'text') a.text.split('\n').forEach((line, i) => {
          p.drawText(line, { ...RP.upright(pg.vp, a.x, a.y + a.size * (0.9 + 1.2 * i)), size: a.size, font, color: toRgb(a.color) });
        });
      }
    }
    if (blackout) RD.scrub(out);
    else { RP.addForm(out, forms); RP.addOutline(out, outlines); }
    const bytes = await out.save();
    // read the file back: nothing is handed to the shell while a glyph is still under a box
    await RD.verify(bytes, checks);
    return bytes;
  }

  $('#save').onclick = async () => {
    try {
      const id = A.supports.answersSave ? marks.saving(keyNow()) : 0; // before the build: an edit made during it may not be in the file
      A.savePdf(await buildPdf(), `${fileName}-edited.pdf`, id);
      if (!id) markClean();
    } catch (err) {
      if (!err?.blackOut) return A.alert(AR.saveFailureMessage(err));
      pages[err.pageNumber - 1]?.slot.scrollIntoView({ block: 'start' });
      A.alert(err.message);
    }
  };

  // Native-side command entry for bridge pushes (mobile): open/image/signature/saved/toast/goto-page/mode; any other goes to the shell's own command.
  window.__editorCommand = (type, payload = {}) => {
    if (type === 'open') {
      const bytes = Uint8Array.from(atob(payload.base64), c => c.charCodeAt(0));
      openFile(new File([bytes], payload.name || 'document.pdf', { type: 'application/pdf' }), payload.append);
    } else if (type === 'image') {
      const target = pendingImage || { pg: pages[payload.pageIndex], x: payload.x, y: payload.y };
      pendingImage = null;
      if (!payload.ok || !target.pg) return A.alert('Could not read that image.');
      const img = new Image();
      img.src = 'data:;base64,' + payload.base64;
      img.decode().then(() => placeImage(target.pg, target.x, target.y, img)).catch(() => A.alert('Could not read that image.'));
    } else if (type === 'signature') {
      const pg = pages[payload.pageIndex], img = new Image();
      if (!pg) return A.alert('Could not place your signature. Tap the page again.');
      img.src = 'data:image/png;base64,' + payload.base64;
      img.decode().then(() => {
        sel = add(pg, { type: 'image', ...RP.signatureBox(pg.vp, pg.rot, payload.x, payload.y, img.naturalWidth, img.naturalHeight), data: pngOf(img, pg.rot) });
        setTool('select'); // so the next touch moves it; another signature is another tap on Sign
      }).catch(() => A.alert('Could not place your signature. Tap the page again.'));
    } else if (type === 'saved') {
      marks.written(payload.id);
    } else if (type === 'toast') {
      A.alert(payload.message);
    } else if (type === 'mode') {
      document.body.dataset.mode = payload.read ? 'read' : 'edit';
    } else if (type === 'goto-page') {
      const pg = pages[Math.min(Math.max(1, Math.trunc(Number(payload.page)) || 1), pages.length) - 1];
      // a frame later, so the width-fit pass queued by layout() has scaled the pages first
      if (pg) requestAnimationFrame(() => pg.slot.scrollIntoView({ block: 'start' }));
    } else A.command?.(type, payload);
  };
};
