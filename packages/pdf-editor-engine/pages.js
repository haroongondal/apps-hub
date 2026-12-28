// Page helpers for core.js: which pages to draw while scrolling (paintPlan), and for Save (buildPdf)
// copying pages so links, form fields and bookmarks still land on them, turning pages, placing
// added pictures and text upright, and the size and place of a signature. A classic script (no ES modules) so it loads from
// file:// before core.js; the helpers are also exported through CommonJS for the node tests.
(function () {
  // pdf-lib's copyPages copies a page a second time, outside the page tree, whenever a link or an
  // annotation's /P on a copied page points at it: the link then lands on a page no reader shows,
  // and a page the owner deleted stays in the saved file. So every page of the source is mapped
  // first: a kept page to its own copy, a page left out to null.
  // With `form`, the result also carries the source's form fields that still have a widget on a
  // kept page (result.form), for addForm; lib must be a load of its own, as its field tree is cut.
  // With `outline`, it also carries the source's bookmarks (result.outline), for addOutline.
  async function copyPagesLinked(out, lib, indices, { form = false, outline = false } = {}) {
    const { PDFObjectCopier, PDFPage, PDFNull } = PDFLib;
    await lib.flush();
    const copier = PDFObjectCopier.for(lib.context, out.context);
    const all = lib.getPages(), kept = new Set(indices);
    // PDF.js and pdf-lib can count a broken file's pages differently: a page pdf-lib does not have is refused plainly
    if (indices.some(i => !all[i])) throw Object.assign(new Error("This PDF's pages could not be read consistently."), { pagesMismatch: true });
    const fields = form ? keptFields(lib, indices.map(i => all[i])) : null;
    let gone = null;
    all.forEach((p, i) => { if (!kept.has(i)) copier.traversedObjects.set(p.ref, gone ??= out.context.register(PDFNull)); });
    const refs = indices.map(i => {
      const ref = out.context.nextRef();
      copier.traversedObjects.set(all[i].ref, ref);
      return ref;
    });
    const pages = indices.map((i, k) => {
      const node = copier.copy(all[i].node);
      out.context.assign(refs[k], node);
      return PDFPage.of(node, refs[k], out);
    });
    if (fields && fields.top.length) {
      const acro = fields.acro, N = PDFLib.PDFName.of;
      pages.form = {
        fields: fields.top.map(f => copier.copy(f)),
        da: acro.get(N('DA')) && copier.copy(acro.get(N('DA'))),
        dr: acro.get(N('DR')) && copier.copy(acro.get(N('DR'))),
        needAppearances: acro.lookup(N('NeedAppearances')) === PDFLib.PDFBool.True,
      };
    }
    if (outline) pages.outline = keptOutline(lib, copier, new Map(indices.map((i, k) => [all[i].ref, refs[k]])));
    return pages;
  }

  // The source's bookmarks as a tree of { title, dest, uri, open, color, flags, children }, each
  // pointing at the copy of its page (pageMap: source page ref to copy ref). A bookmark whose page was
  // left out goes and its children move up into its place; one with no page (a web link) stays.
  function keptOutline(lib, copier, pageMap) {
    const { PDFDict, PDFArray, PDFName, PDFRef, PDFString, PDFHexString, PDFNumber } = PDFLib, N = PDFName.of, ctx = lib.context;
    const root = lib.catalog.lookupMaybe(N('Outlines'), PDFDict);
    if (!root) return null;
    const isText = x => x instanceof PDFString || x instanceof PDFHexString;
    let names = null;
    const named = key => {
      if (!names) {
        names = new Map();
        const old = lib.catalog.lookup(N('Dests'));
        if (old instanceof PDFDict) for (const [k, v] of old.entries()) names.set(k.decodeText(), ctx.lookup(v));
        const tree = lib.catalog.lookup(N('Names'));
        const visit = (node, depth) => {
          if (!(node instanceof PDFDict) || depth > 32) return;
          const list = node.lookup(N('Names'));
          if (list instanceof PDFArray) for (let k = 0; k + 1 < list.size(); k += 2) if (isText(list.lookup(k))) names.set(list.lookup(k).decodeText(), list.lookup(k + 1));
          const kids = node.lookup(N('Kids'));
          if (kids instanceof PDFArray) for (let k = 0; k < kids.size(); k++) visit(kids.lookup(k), depth + 1);
        };
        if (tree instanceof PDFDict) visit(tree.lookup(N('Dests')), 0);
      }
      return names.get(key);
    };
    // the copied destination, null when its page was left out, undefined when it names no page
    const target = item => {
      let d = item.lookup(N('Dest'));
      if (!d) {
        const a = item.lookup(N('A'));
        if (a instanceof PDFDict && a.lookup(N('S')) === N('GoTo')) d = a.lookup(N('D'));
      }
      if (isText(d) || d instanceof PDFName) d = named(d.decodeText());
      if (d instanceof PDFDict) d = d.lookup(N('D'));
      if (!(d instanceof PDFArray) || !(d.get(0) instanceof PDFRef)) return undefined;
      const to = pageMap.get(d.get(0));
      return to ? [to, ...d.asArray().slice(1).map(x => copier.copy(x))] : null;
    };
    const seen = new Set();
    const walk = first => {
      const items = [];
      for (let it = first; it instanceof PDFDict && !seen.has(it) && seen.size < 100000; it = it.lookup(N('Next'))) {
        seen.add(it);
        const children = walk(it.lookup(N('First')));
        const dest = target(it);
        if (dest === null) { items.push(...children); continue; }
        const a = it.lookup(N('A')), title = it.lookup(N('Title')), count = it.lookup(N('Count'));
        items.push({
          title: isText(title) ? copier.copy(title) : PDFString.of(''),
          dest, uri: dest === undefined && a instanceof PDFDict && a.lookup(N('S')) === N('URI') ? copier.copy(a) : null,
          open: count instanceof PDFNumber && count.asNumber() > 0,
          color: it.get(N('C')) && copier.copy(it.get(N('C'))), flags: it.get(N('F')) && copier.copy(it.get(N('F'))),
          children,
        });
      }
      return items;
    };
    return walk(root.lookup(N('First')));
  }

  // Writes the kept bookmarks of every source (copyPagesLinked's result.outline), in source order.
  function addOutline(out, outlines) {
    const items = outlines.flatMap(o => o || []);
    if (!items.length) return;
    const { PDFNumber, PDFName } = PDFLib, N = PDFName.of, ctx = out.context;
    const write = (list, parent) => {
      const refs = list.map(() => ctx.nextRef());
      let visible = 0;
      list.forEach((it, k) => {
        const d = ctx.obj({});
        d.set(N('Title'), it.title);
        d.set(N('Parent'), parent);
        if (k > 0) d.set(N('Prev'), refs[k - 1]);
        if (k < refs.length - 1) d.set(N('Next'), refs[k + 1]);
        if (it.dest) d.set(N('Dest'), ctx.obj(it.dest));
        else if (it.uri) d.set(N('A'), it.uri);
        if (it.color) d.set(N('C'), it.color);
        if (it.flags) d.set(N('F'), it.flags);
        const kids = write(it.children, refs[k]);
        if (kids.refs.length) {
          d.set(N('First'), kids.refs[0]);
          d.set(N('Last'), kids.refs[kids.refs.length - 1]);
          // open: the bookmarks showing under it; closed: minus those that would show once it is opened (PDF 12.3.3)
          d.set(N('Count'), PDFNumber.of(it.open ? kids.visible : -kids.visible));
        }
        visible += 1 + (it.open ? kids.visible : 0);
        ctx.assign(refs[k], d);
      });
      return { refs, visible };
    };
    const rootRef = ctx.nextRef(), top = write(items, rootRef);
    ctx.assign(rootRef, ctx.obj({ Type: 'Outlines', First: top.refs[0], Last: top.refs[top.refs.length - 1], Count: top.visible }));
    out.catalog.set(N('Outlines'), rootRef);
  }

  // The source's top-level form fields that have a widget on one of the kept pages. Each field's
  // /Kids loses the widgets and fields that don't, so their values are not copied.
  function keptFields(lib, keptPages) {
    const { PDFDict, PDFArray, PDFName } = PDFLib, N = PDFName.of;
    const acro = lib.catalog.lookupMaybe(N('AcroForm'), PDFDict);
    const list = acro && acro.lookupMaybe(N('Fields'), PDFArray);
    if (!list) return null;
    const widgets = new Set();
    for (const p of keptPages) {
      const annots = p.node.Annots();
      if (annots) for (let k = 0; k < annots.size(); k++) widgets.add(annots.lookup(k));
    }
    const seen = new Set();
    const keep = entry => {
      const d = lib.context.lookup(entry);
      if (!(d instanceof PDFDict) || seen.has(d)) return false;
      seen.add(d);
      const kids = d.lookup(N('Kids'));
      if (kids instanceof PDFArray) for (let k = kids.size() - 1; k >= 0; k--) if (!keep(kids.get(k))) kids.remove(k);
      return widgets.has(d) || (kids instanceof PDFArray && kids.size() > 0);
    };
    return { acro, top: list.asArray().filter(keep) };
  }

  // Puts the kept fields of every source (copyPagesLinked's result.form) in the saved file's form. A
  // top-level name an earlier file already uses gets a number ("Name 2"), so the merged copies of the
  // same form keep their own values instead of becoming one field.
  function addForm(out, forms) {
    const { PDFDict, PDFHexString, PDFBool, PDFName } = PDFLib, N = PDFName.of, ctx = out.context;
    const fields = [], taken = new Set();
    let da, dr, need = false;
    for (const f of forms) {
      if (!f) continue;
      const renamed = new Map(), mine = new Set();
      for (const ref of f.fields) {
        const d = ctx.lookup(ref), t = d instanceof PDFDict ? d.lookup(N('T')) : null;
        const name = t && typeof t.decodeText === 'function' ? t.decodeText() : null;
        if (name !== null) {
          if (!renamed.has(name)) {
            let n = name;
            for (let k = 2; taken.has(n); k++) n = `${name} ${k}`;
            renamed.set(name, n);
          }
          const n = renamed.get(name);
          if (n !== name) d.set(N('T'), PDFHexString.fromText(n));
          mine.add(n);
        }
        fields.push(ref);
      }
      for (const n of mine) taken.add(n);
      da ??= f.da;
      dr ??= f.dr;
      need ||= f.needAppearances;
    }
    if (!fields.length) return;
    const acro = ctx.obj({});
    acro.set(N('Fields'), ctx.obj(fields));
    if (da) acro.set(N('DA'), da);
    if (dr) acro.set(N('DR'), dr);
    if (need) acro.set(N('NeedAppearances'), PDFBool.True);
    out.catalog.set(N('AcroForm'), ctx.register(acro));
  }

  // The page's own /Rotate as PDF.js shows it (anything not a multiple of 90 counts as 0), plus the
  // owner's turns. pdf-lib refuses to set an angle that is not a multiple of 90.
  function turnPage(page, turns) {
    const own = page.getRotation().angle;
    const base = Number.isFinite(own) && own % 90 === 0 ? ((own % 360) + 360) % 360 : 0;
    page.setRotation(PDFLib.degrees((base + turns) % 360));
  }

  // Where to draw something whose bottom-left corner (a picture) or baseline start (a line of text)
  // the owner put at viewport point (x, y), so it shows upright on a page with its own /Rotate.
  // vp is the page's viewport at scale 1.
  function upright(vp, x, y) {
    const [px, py] = vp.convertToPdfPoint(x, y), [qx, qy] = vp.convertToPdfPoint(x + 1, y);
    return { x: px, y: py, rotate: PDFLib.degrees(Math.round(Math.atan2(qy - py, qx - px) * 180 / Math.PI)) };
  }

  // How to draw a picture of w by h turned back by the owner's own turn of the page, so it stands upright as they see it: the
  // canvas to draw on and its transform (canvas setTransform order).
  function turnedBack(rot, w, h) {
    const cos = Math.round(Math.cos(rot * Math.PI / 180)), sin = Math.round(Math.sin(rot * Math.PI / 180));
    const [width, height] = sin ? [h, w] : [w, h];
    return { width, height, matrix: [cos, -sin, sin, cos, (width - cos * w - sin * h) / 2, (height + sin * w - cos * h) / 2] };
  }

  // Where a signature of this size in pixels lands: centred on the tap, about a third of the page wide, whole on the page. rot is
  // the owner's own turn of the page: the picture is turned back by it (turnedBack), so its sides swap on a page on its side.
  function signatureBox(vp, rot, x, y, width, height) {
    const side = rot % 180 !== 0, across = side ? vp.height : vp.width, down = side ? vp.width : vp.height;
    const k = Math.min(0.3 * across / width, 0.12 * down / height);
    const w = (side ? height : width) * k, h = (side ? width : height) * k;
    const inside = (at, size, room) => Math.max(0, Math.min(at - size / 2, room - size));
    return { x: inside(x, w, vp.width), y: inside(y, h, vp.height), w, h };
  }

  // A picture's new size when its corner is dragged to (x, y): its own shape, and never too small to take hold of again.
  function resized({ x: left, y: top, w, h }, x, y) {
    const k = Math.max((x - left) / w, (y - top) / h, 8 / Math.min(w, h));
    return { w: w * k, h: h * k };
  }

  // Embeds each picture once per Save: a signature put on every page of a contract is stored once and
  // drawn from that one copy, not once per page.
  function pngEmbedder(out) {
    const done = new Map();
    return data => {
      if (!done.has(data)) done.set(data, fetch(data).then(r => r.arrayBuffer()).then(b => out.embedPng(b)));
      return done.get(data);
    };
  }

  // Which pages to draw and which to free while scrolling, so a long file never holds a drawn canvas
  // for every page. boxes: each page's [top, bottom] on screen (an empty box, not laid out yet, is
  // left alone); [top, bottom]: the visible band; painted: the indices drawn now. Pages within one
  // screen of the band are drawn, nearest first; drawn pages more than three screens away are freed
  // (the gap keeps a page at the edge from being drawn and freed over and over).
  function paintPlan(boxes, top, bottom, painted) {
    const h = Math.max(1, bottom - top), paint = [], free = [];
    const dist = ([a, b]) => (b < top ? top - b : a > bottom ? a - bottom : 0);
    boxes.forEach((box, i) => {
      const [a, b] = box;
      if (!(b > a)) return;
      if (dist(box) <= h) { if (!painted.has(i)) paint.push(i); }
      else if (dist(box) > 3 * h && painted.has(i)) free.push(i);
    });
    paint.sort((i, j) => dist(boxes[i]) - dist(boxes[j]) || i - j);
    return { paint, free };
  }

  // Undo: the newest added item still on a page of the document (hist is [page, item] in the order they were added). Steps
  // for items already deleted, or on a page the owner deleted, are dropped on the way, so one Undo always takes back
  // something the owner can see, or nothing when there is nothing left.
  function undoTarget(hist, pages) {
    while (hist.length) {
      const [pg, a] = hist.pop();
      if (pages.includes(pg) && pg.annots.includes(a)) return [pg, a];
    }
    return null;
  }

  // What a save would write, as one string: the files merged, each page's place and turn, what was added on it and the
  // text edited on it. Scrolling, zoom and the tool in use leave it alone, so Leave asks only when this differs from open.
  function docKey(sourceCount, pages) {
    return JSON.stringify([sourceCount, pages.map(p => [
      p.src, p.index, p.rot, p.annots,
      (p.text?.groups || []).flatMap((g, i) => g.newText !== undefined ? [[i, g.newText]] : []),
    ])]);
  }

  // The docKey that is safe on the phone: as opened, or as in the last file the app said it wrote. A save that failed, or is still
  // being written, changes nothing here, so Leave still asks; an answer for a file opened before this one is dropped.
  function saveMarks() {
    const writing = new Map();
    let clean = null, id = 0;
    return {
      clean: () => clean,
      opened(key) { clean = key; writing.clear(); },
      saving(key) { writing.set(++id, key); return id; },
      written(done) {
        if (writing.has(done)) clean = writing.get(done);
        writing.delete(done);
      },
    };
  }

  const api = { paintPlan, copyPagesLinked, addForm, addOutline, turnPage, upright, turnedBack, signatureBox, resized, pngEmbedder, undoTarget, docKey, saveMarks };
  if (typeof window !== 'undefined') window.pdfEditorPages = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
