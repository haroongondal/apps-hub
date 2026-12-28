// The signature on the phone (mobile.html): one see-through picture, drawn with a finger or taken from a photo of paper.
// The page never keeps it: Save hands it to the app, which stores it, and each tap with Sign asks the app for it again
// (core.js). A classic script; the pure helpers are also exported through CommonJS for the node tests.
(function () {
  const CLEAR = 36;   // this close to white is paper or a light shadow on it
  const SOLID = 64;   // less solid than this is not ink when cutting to size

  // White to see-through, in place on RGBA pixels: the further from white, the more solid, in the colour that looks the same on white.
  function seeThrough(px) {
    for (let i = 0; i < px.length; i += 4) {
      const far = 255 - Math.min(px[i], px[i + 1], px[i + 2]);
      px[i + 3] = far <= CLEAR ? 0 : (far - CLEAR) * 255 / (255 - CLEAR);
      for (let c = i; c < i + 3; c++) px[c] = far ? 255 - (255 - px[c]) * 255 / far : 0;
    }
  }

  // The part of the picture that holds ink, or null. A row or column counts from two solid pixels, so a speck does not widen it.
  function inkBox(px, w, h) {
    const cols = new Uint32Array(w), rows = new Uint32Array(h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (px[(y * w + x) * 4 + 3] > SOLID) { cols[x]++; rows[y]++; }
    const ink = n => n > 1, x = cols.findIndex(ink), y = rows.findIndex(ink);
    return x < 0 || y < 0 ? null : { x, y, w: cols.findLastIndex(ink) - x + 1, h: rows.findLastIndex(ink) - y + 1 };
  }

  // The drawing field. post sends to the app; say shows a line. Returns what the app's signature-* commands do.
  function pad(post, say) {
    const $ = s => document.querySelector(s), field = $('#signField'), g = field.getContext('2d', { willReadFrequently: true });
    const clear = () => g.clearRect(0, 0, field.width, field.height);
    // always empty, and the app is told, so Android Back can close it instead of leaving the editor
    const show = open => { clear(); $('#signWrap').hidden = !open; post({ type: 'signPad', open }); };
    show(false);
    let last = null, finger = null;
    const line = e => {
      const r = field.getBoundingClientRect(), to = [(e.clientX - r.left) * field.width / r.width, (e.clientY - r.top) * field.height / r.height];
      Object.assign(g, { lineWidth: field.width / 110, lineCap: 'round', lineJoin: 'round', strokeStyle: '#000000' });
      g.beginPath();
      g.moveTo(...(last ?? to));
      g.lineTo(...to);
      g.stroke();
      last = to;
    };
    field.onpointerdown = e => {
      if (finger !== null) return; // a second finger or the palm
      finger = e.pointerId;
      field.setPointerCapture(finger);
      line(e);
    };
    field.onpointermove = e => {
      if (e.pointerId !== finger) return;
      const steps = e.getCoalescedEvents?.() ?? [];
      (steps.length ? steps : [e]).forEach(line);
    };
    field.onpointerup = field.onpointercancel = e => { if (e.pointerId === finger) finger = last = null; };

    const cut = canvas => {
      const box = inkBox(canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
      if (!box) return null;
      const out = Object.assign(document.createElement('canvas'), { width: box.w, height: box.h });
      out.getContext('2d').drawImage(canvas, -box.x, -box.y);
      return out;
    };
    // A photo of paper, its paper already white: made see-through, cut to the ink and shown on the field to be looked at.
    const usePhoto = async base64 => {
      const img = new Image();
      img.src = 'data:image/jpeg;base64,' + base64;
      await img.decode();
      const rim = Math.round(Math.min(img.naturalWidth, img.naturalHeight) * 0.03); // the edge of the paper, or the table beside it
      const paper = Object.assign(document.createElement('canvas'), { width: img.naturalWidth - 2 * rim, height: img.naturalHeight - 2 * rim });
      const p = paper.getContext('2d', { willReadFrequently: true });
      p.drawImage(img, -rim, -rim);
      const px = p.getImageData(0, 0, paper.width, paper.height);
      seeThrough(px.data);
      p.putImageData(px, 0, 0);
      const ink = cut(paper);
      if (!ink) return say('No signature found. Take the photo again with the paper filling the picture.');
      const k = 0.9 * Math.min(field.width / ink.width, field.height / ink.height), w = ink.width * k, h = ink.height * k;
      clear();
      g.drawImage(ink, (field.width - w) / 2, (field.height - h) / 2, w, h);
    };
    $('#signClear').onclick = clear;
    $('#signPhoto').onclick = () => post({ type: 'signaturePhoto' });
    $('#signCancel').onclick = () => show(false);
    $('#signSave').onclick = () => {
      const ink = cut(field);
      if (!ink) return say('Draw your signature in the white field first.');
      post({ type: 'saveSignature', base64: ink.toDataURL('image/png').split(',')[1] });
    };

    return (type, payload) => {
      if (type === 'signature-pad') show(true);
      else if (type === 'signature-photo') usePhoto(payload.base64).catch(() => say('That photo could not be read. Take it again.'));
      else if (type === 'signature-saved' || type === 'signature-close') show(false);
    };
  }

  // Sign held down: change or delete. A drag along the tools, or a short tap, is not a hold.
  function onHold(button, held) {
    let timer;
    const stop = () => clearTimeout(timer);
    button.addEventListener('pointerdown', () => { stop(); timer = setTimeout(held, 550); });
    for (const end of ['pointerup', 'pointercancel', 'pointerleave']) button.addEventListener(end, stop);
    button.addEventListener('contextmenu', e => e.preventDefault());
  }

  const api = { seeThrough, inkBox, pad, onHold };
  if (typeof window !== 'undefined') window.pdfEditorSign = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
