'use strict';
// Always-on faces for Halo, on the phone only: mobile.html loads this after app.js, the Mac page never does.
// A live part is an ordinary text box or outline named "live:<kind>". Halo draws the real time, date, battery and notification
// icons in its place, so the picture it gets leaves them out. The file: packages/app-link-contract/README.md, "ADD_FACE and
// the face file"; its limits are checked against that package's fixtures/face-file.json.

// y is the middle of the part on the page; w and size are fractions of the page width.
// The spaces in the date are no-break ones: Halo draws one line, so the sample must not wrap either.
const LIVE_PARTS = {
  time: { label: 'Time', text: '10:09', y: 0.28, w: 0.9, size: 0.24, font: 'Jost', weight: 'bold', fill: '#ffffff' },
  date: { label: 'Date', text: 'Wed\u00a018\u00a0Nov', y: 0.37, w: 0.8, size: 0.055, font: 'Atkinson Hyperlegible Next', weight: 'normal', fill: '#c8ccd0' },
  battery: { label: 'Battery', text: '87%', y: 0.41, w: 0.4, size: 0.05, font: 'Atkinson Hyperlegible Next', weight: 'normal', fill: '#c8ccd0' },
  icons: { label: 'Notification icons', y: 0.5, w: 0.7, size: 0.075 },
};
const FACE_FONTS = ['Atkinson Hyperlegible Next', 'Jost', 'Playfair Display', 'Dancing Script'];
const FACE_MAX_PARTS = 8;
const FACE_PICTURE_CHARS = 8 * 1024 * 1024 / 3 * 4; // 8 MB as base64

function liveKind(name) {
  const kind = typeof name === 'string' && name.startsWith('live:') ? name.slice(5) : '';
  return Object.hasOwn(LIVE_PARTS, kind) ? kind : null;
}

// What fabric needs for a new part; Halo draws upright, so no part turns.
function livePart(kind, W, H) {
  const p = LIVE_PARTS[kind], base = { name: `live:${kind}`, left: W / 2, top: H * p.y, width: W * p.w, lockRotation: true };
  if (kind !== 'icons') return { ...base, text: p.text, fontSize: W * p.size, fontFamily: p.font, fontWeight: p.weight, fill: p.fill, textAlign: 'center' };
  const line = W / 360;
  return { ...base, height: W * p.size, rx: W * 0.02, ry: W * 0.02, fill: 'transparent', stroke: '#8a93a5', strokeWidth: line, strokeDashArray: [line * 4, line * 3] };
}

// parts come measured in page px (measurePart below); everything leaves as fractions
function faceFile({ name, W, H, picture, parts }) {
  const frac = (v, least = 0) => Math.round(Math.min(1, Math.max(least, v)) * 1e5) / 1e5;
  const hex = (rgba, opacity) => '#' + (rgba ?? [1, 1, 1, 1]).slice(0, 3).map(v => Math.round(v * (rgba?.[3] ?? 1) * opacity * 255).toString(16).padStart(2, '0')).join('').toUpperCase();
  return {
    kind: 'halo-face', version: 1,
    name: name.slice(0, 40).replace(/[\ud800-\udbff]$/, ''), // never half an emoji
    page: { w: W, h: H },
    parts: parts.slice(0, FACE_MAX_PARTS).map(p => {
      const at = { kind: p.kind, x: frac(p.x / W), y: frac(p.y / H), w: frac(p.w / W, 0.02), size: frac(p.size / W, 0.01) };
      return p.kind === 'icons' ? at : {
        ...at,
        align: p.align === 'left' || p.align === 'right' ? p.align : 'center',
        font: FACE_FONTS.includes(p.font) ? p.font : FACE_FONTS[0],
        weight: p.weight >= 600 ? 700 : 400,
        colour: hex(p.rgba, p.opacity),
      };
    }),
    picture,
  };
}

// The share of pixels that glow on a dark screen; what is nearly black there gives no light worth counting.
function litShare(px) {
  let lit = 0;
  for (let i = 0; i < px.length; i += 4) if (Math.max(px[i], px[i + 1], px[i + 2]) * px[i + 3] >= 24 * 255) lit++;
  return px.length ? lit / (px.length / 4) : 0;
}
// 15% is Google's limit for always-on watch faces; here it only warns.
const tooLit = share => share > 0.15;
const litText = share => `Lit: ${tooLit(share) ? Math.max(16, Math.round(share * 100)) : Math.round(share * 100)}% of the screen${tooLit(share) ? '. Under 15% is better for the battery.' : ''}`;

if (typeof module === 'object') module.exports = { LIVE_PARTS, FACE_FONTS, FACE_MAX_PARTS, liveKind, livePart, faceFile, litShare, litText };

if (typeof window !== 'undefined' && window.editor) (() => {
  const isLive = o => liveKind(o.name) !== null;
  const make = kind => {
    const { text, ...p } = livePart(kind, W, H);
    return kind === 'icons' ? new Rect(p) : new Textbox(text, p);
  };

  // Set again whenever a part comes onto the page (a load, an undo, a paste): fabric saves none of this.
  canvas.on('object:added', ({ target: o }) => {
    if (!isLive(o)) return;
    o.set({ editable: false, lockScalingFlip: true });
    o.setControlsVisibility(o instanceof Textbox ? { mtr: false, mt: false, mb: false } : { mtr: false });
  });
  // body.live hides what Halo cannot draw from the property sheet (mobile.html); several items at once only grow evenly.
  const sync = () => {
    const picked = canvas.getActiveObjects(), live = picked.filter(isLive);
    document.body.classList.toggle('live', live.length > 0);
    document.body.classList.toggle('live-icons', live.length > 0 && !live.some(o => o instanceof Textbox));
    if (live.length && picked.length > 1) canvas.getActiveObject().setControlsVisibility({ mtr: false, ml: false, mr: false, mt: false, mb: false });
  };
  for (const ev of ['selection:created', 'selection:updated', 'selection:cleared']) canvas.on(ev, sync);

  // One of each kind: a button picks the part when the page has it already.
  $('#liveParts').replaceChildren(...Object.entries(LIVE_PARTS).map(([kind, { label }]) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.onclick = () => {
      if (loading) return;
      let o = canvas.getObjects().find(x => liveKind(x.name) === kind);
      if (!o) canvas.add(o = make(kind));
      canvas.setActiveObject(o); canvas.requestRenderAll();
    };
    return b;
  }));

  // "Make an always-on face" on the Designs screen opens an empty black page, then asks for this once the page is up.
  MENU.startFace = () => {
    if (loading || canvas.getObjects().length) return;
    canvas.add(...Object.keys(LIVE_PARTS).map(make));
    canvas.requestRenderAll(); commit();
    undoStack = undoStack.slice(-1); // Undo stops at the starter, not at an empty page
  };

  // The bar under the page, while it has a live part. Its own small drawing also fires after:render, hence the ctx check.
  let timer;
  const measureLight = () => {
    const face = !loading && canvas.getObjects().some(isLive);
    if ($('#faceBar').hidden === face) { $('#faceBar').hidden = !face; fit(); } // the bar takes room from the page
    if (!face) return;
    const c = canvas.toCanvasElement(480 / (Math.max(W, H) * canvas.getZoom()));
    const share = litShare(c.getContext('2d').getImageData(0, 0, c.width, c.height).data);
    $('#faceLit').textContent = litText(share);
    $('#faceLit').classList.toggle('warn', tooLit(share));
  };
  canvas.on('after:render', ({ ctx }) => {
    if (ctx !== canvas.getContext()) return;
    clearTimeout(timer); timer = setTimeout(measureLight, 300);
  });

  // Where a part really is on the page, in px, whatever it was scaled by or grouped into.
  function measurePart(o) {
    const kind = liveKind(o.name), m = o.calcTransformMatrix(), across = o.width * Math.hypot(m[0], m[1]), k = Math.hypot(m[2], m[3]);
    const at = (x, y) => fabric.util.transformPoint(new Point(x, y), m);
    if (kind === 'icons') return { kind, ...xy(at(0, 0)), w: across, size: o.height * k };
    const edge = { left: -o.width / 2, right: o.width / 2 }[o.textAlign] ?? 0;
    const baseline = o._getTopOffset() + o.getHeightOfLineImpl(0) * (1 - o._fontSizeFraction); // as drawText in app.js
    return { kind, ...xy(at(edge, baseline)), w: across, size: o.fontSize * k, align: o.textAlign, font: o.fontFamily, weight: cssWeight(o.fontWeight), rgba: rgba(o.fill), opacity: o.getObjectOpacity() };
  }
  const xy = ({ x, y }) => ({ x, y });

  async function faceText() {
    const every = objs => objs.flatMap(o => [o, ...(o.getObjects ? every(o.getObjects()) : [])]);
    return withPage(pagesNow()[cur], sc => {
      const live = every(sc.getObjects()).filter(isLive), parts = live.map(measurePart);
      live.forEach(o => o.set('visible', false));
      const draw = o => sc.toDataURL({ multiplier: 1, ...o }).split(',')[1];
      let picture = draw({ format: 'png' });
      if (picture.length > FACE_PICTURE_CHARS) picture = draw({ format: 'jpeg', quality: 0.92 }); // a big photo
      return JSON.stringify(faceFile({ name: filePath ? docName() : 'My face', W, H, picture, parts }));
    });
  }

  const ANSWERS = {
    added: 'Added to Halo. You’ll find it there under Screen, Themes.',
    cancelled: '',
    missing: 'Halo isn’t on this phone. Install it from the Store, then tap Send to Halo again.',
    old: 'This Halo can’t take faces yet. Update Halo in the Store, then tap Send to Halo again.',
    refused: 'Halo couldn’t use this face. Update both apps in the Store, then try again.',
    failed: 'Couldn’t send the face to Halo. Try again.',
  };
  $('#faceSend').onclick = async () => {
    if (loading) return;
    $('#faceSend').disabled = true;
    try {
      canvas.discardActiveObject(); commit();
      const said = ANSWERS[await native.sendFace(await faceText())] ?? ANSWERS.failed;
      if (said) toast(said, 6000);
    } catch (e) {
      console.error(e); toast(ANSWERS.failed, 6000);
    } finally { $('#faceSend').disabled = false; }
  };
})();
