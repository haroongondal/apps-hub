// Arabic-script text support for the PDF editor. A classic script (no ES modules)
// so it loads from file:// next to core.js; the pure helpers are also exported
// through CommonJS so engine.test.ts can run them under node.
//
// Added text is drawn with Helvetica (WinAnsi), which has no Arabic glyphs and no
// shaping, so Save used to fail. For a box that contains Arabic-script characters,
// core.js draws the text with the browser's own shaping onto a canvas and embeds
// that as a PNG instead. The embedded text is a picture: it is NOT selectable and
// NOT searchable in the saved PDF. Latin-only boxes still use drawText (real text).
(function () {
  // U+0600-06FF, U+0750-077F, U+08A0-08FF, U+FB50-FDFF, U+FE70-FEFF
  const ARABIC_SCRIPT = /[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]/;
  const hasArabicScript = text => typeof text === 'string' && ARABIC_SCRIPT.test(text);

  // Canvas scale for sharpness (never below 2) and a ceiling so a huge box cannot exhaust memory.
  const SCALE = 3, MAX_SIDE = 8192, LINE = 1.2;
  const FONT_STACK = '"Noto Naskh Arabic", "Noto Sans Arabic", "Geeza Pro", "Segoe UI", Tahoma, Helvetica, Arial, sans-serif';

  // Plain words for a PDF that would not open; the parser's own message ("Invalid PDF structure.") is never shown.
  // The same two sentences as the phone app's openFailedText (apps/pdf-editor-mobile/src/editor/bridge.ts).
  function openFailureMessage(err) {
    const raw = String((err && err.message) || err || '');
    if (/password|encrypt/i.test(raw)) {
      return "This PDF is locked with a password, so it couldn't be opened. Remove the password in another app, then try again.";
    }
    return "This file couldn't be opened as a PDF. It may be damaged: check that it opens in another app, then try again.";
  }

  // Plain words for a save failure; the raw library message is never shown to the owner.
  function saveFailureMessage(err) {
    if (err && err.encrypted) {
      return "Save failed: this PDF is protected, and the editor can't save protected files. Remove the protection in another app, then open the copy.";
    }
    if (err && err.pagesMismatch) {
      return "Save failed: this PDF's pages could not be read consistently. Save a copy of it in another app, then open the copy.";
    }
    const raw = String((err && err.message) || err || '');
    if (/WinAnsi|cannot encode|encode/i.test(raw)) {
      return 'Save failed: some text uses characters this editor cannot save. Remove or change those characters and try again.';
    }
    return 'Save failed: the PDF could not be written. Try again, and if it keeps happening, reopen the file.';
  }

  // Draws a text box to a canvas with the browser's text shaping (direction rtl) and returns
  // { blob, width, height } where width and height are in the box's own units (the same
  // units as a.size). Run in a page only; needs `document`.
  async function renderTextBox(a, doc) {
    const d = doc || document;
    const lines = String(a.text).split('\n');
    const family = a.fontFamily || FONT_STACK;
    const measure = d.createElement('canvas').getContext('2d');
    measure.font = `${a.size}px ${family}`;
    measure.direction = 'rtl';
    const width = Math.max(1, ...lines.map(l => measure.measureText(l).width));
    const height = a.size * LINE * lines.length;
    const scale = Math.max(2, Math.min(SCALE, MAX_SIDE / Math.max(width, height)));
    const c = d.createElement('canvas');
    c.width = Math.max(1, Math.ceil(width * scale));
    c.height = Math.max(1, Math.ceil(height * scale));
    const ctx = c.getContext('2d');
    ctx.scale(scale, scale);
    ctx.font = `${a.size}px ${family}`;
    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = a.color;
    // right edge is the anchor for right-to-left text, so each line ends flush with the box edge
    lines.forEach((l, i) => ctx.fillText(l, width, a.size * (0.9 + LINE * i)));
    const blob = await new Promise((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error('canvas toBlob failed'))), 'image/png'));
    return { blob, width, height };
  }

  const api = { hasArabicScript, saveFailureMessage, openFailureMessage, renderTextBox };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.pdfEditorArabic = api;
})();
