// Save helpers for core.js (buildPdf): copying pages so links still land on them, turning pages,
// and placing added pictures and text upright. A classic script (no ES modules) so it loads from
// file:// before core.js; the helpers are also exported through CommonJS for the node tests.
(function () {
  // pdf-lib's copyPages copies a page a second time, outside the page tree, whenever a link or an
  // annotation's /P on a copied page points at it: the link then lands on a page no reader shows,
  // and a page the owner deleted stays in the saved file. So every page of the source is mapped
  // first: a kept page to its own copy, a page left out to null.
  async function copyPagesLinked(out, lib, indices) {
    const { PDFObjectCopier, PDFPage, PDFNull } = PDFLib;
    await lib.flush();
    const copier = PDFObjectCopier.for(lib.context, out.context);
    const all = lib.getPages(), kept = new Set(indices);
    let gone = null;
    all.forEach((p, i) => { if (!kept.has(i)) copier.traversedObjects.set(p.ref, gone ??= out.context.register(PDFNull)); });
    const refs = indices.map(i => {
      const ref = out.context.nextRef();
      copier.traversedObjects.set(all[i].ref, ref);
      return ref;
    });
    return indices.map((i, k) => {
      const node = copier.copy(all[i].node);
      out.context.assign(refs[k], node);
      return PDFPage.of(node, refs[k], out);
    });
  }

  // The page's own /Rotate as PDF.js shows it (anything not a multiple of 90 counts as 0), plus the
  // owner's turns. pdf-lib refuses to set an angle that is not a multiple of 90.
  function turnPage(page, turns) {
    const own = page.getRotation().angle;
    const base = Number.isFinite(own) && own % 90 === 0 ? ((own % 360) + 360) % 360 : 0;
    page.setRotation(PDFLib.degrees((base + turns) % 360));
  }

  const api = { copyPagesLinked, turnPage };
  if (typeof window !== 'undefined') window.pdfEditorPages = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
