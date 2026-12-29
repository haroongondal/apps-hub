'use strict';
const { Canvas, StaticCanvas, FabricText, Textbox, Rect, Circle, Triangle, Polygon, Line, FabricImage, Group, Point, filters } = fabric;
const $ = s => document.querySelector(s);
const PHONE = document.body.classList.contains('embedded'); // the phone page: shell-mobile.js sets the class first
let selectMany = false;
const $$ = s => [...document.querySelectorAll(s)];
// A button that stays down shows it by colour (class on) and tells a screen reader by aria-pressed.
const pressed = on => `class="${on ? 'on' : ''}" aria-pressed="${!!on}"`;

// fabric leaves these out of toObject, so locks would vanish on undo and save; id lets undo reselect the same object
const PROPS = ['lockMovementX', 'lockMovementY', 'lockScalingX', 'lockScalingY', 'lockRotation', 'hasControls', 'name', 'id'];
const SANS = 'Atkinson Hyperlegible Next';
const BUNDLED = {
  [SANS]: '../ui/fonts/AtkinsonHyperlegibleNext_400Regular ../ui/fonts/AtkinsonHyperlegibleNext_600SemiBold ../ui/fonts/AtkinsonHyperlegibleNext_800ExtraBold vendor/fonts/AtkinsonHyperlegibleNext_700Bold vendor/fonts/AtkinsonHyperlegibleNext_400Regular_Italic vendor/fonts/AtkinsonHyperlegibleNext_700Bold_Italic',
  Jost: 'vendor/fonts/Jost_400Regular vendor/fonts/Jost_700Bold vendor/fonts/Jost_400Regular_Italic vendor/fonts/Jost_700Bold_Italic',
  'Playfair Display': 'vendor/fonts/PlayfairDisplay_400Regular vendor/fonts/PlayfairDisplay_700Bold vendor/fonts/PlayfairDisplay_400Regular_Italic vendor/fonts/PlayfairDisplay_700Bold_Italic',
  'Dancing Script': 'vendor/fonts/DancingScript_400Regular vendor/fonts/DancingScript_700Bold',
  [ARABIC_FONT]: 'vendor/fonts/NotoNaskhArabic_400Regular vendor/fonts/NotoNaskhArabic_700Bold',
};
const FACES = Object.entries(BUNDLED).flatMap(([family, files]) => files.split(' ').map(f => {
  const [, weight, italic] = /_(\d+)\D+?(_Italic)?$/.exec(f);
  return { family, src: `${f}.ttf`, weight: +weight, italic: !!italic };
}));
const SYSTEM_FONTS = ['Avenir Next', 'Helvetica Neue', 'Futura', 'Gill Sans', 'Georgia', 'Baskerville', 'Didot', 'Times New Roman', 'American Typewriter', 'Marker Felt', 'Impact', 'Menlo', 'Arial', 'Verdana', 'Trebuchet MS', 'Courier New'];
const fontOptions = sel => [['Included with the app', Object.keys(BUNDLED)], [COPY.systemFonts, SYSTEM_FONTS]].filter(([label]) => label)
  .map(([label, list]) => `<optgroup label="${label}">${list.map(f => `<option ${f === sel ? 'selected' : ''}>${esc(f)}</option>`).join('')}</optgroup>`).join('');
async function loadFonts() {
  await Promise.all(FACES.map(f => {
    const face = new FontFace(f.family, `url("${f.src}")`, { weight: String(f.weight), style: f.italic ? 'italic' : 'normal' });
    document.fonts.add(face);
    return face.load();
  })).catch(() => toast(COPY.fontsFailed, 6000));
}
const cssWeight = w => w === 'bold' ? 700 : +w || 400;
// the CSS font matching rules, so the PDF embeds the same face the canvas drew with
function pickFace(family, weight, italic) {
  const faces = FACES.filter(f => f.family === family), same = faces.filter(f => f.italic === italic);
  const pool = same.length ? same : faces, w = cssWeight(weight);
  const cost = ({ weight: f }) => w > 500 ? (f >= w ? f - w : 1e4 + w - f)
    : w < 400 ? (f <= w ? w - f : 1e4 + f - w)
    : f >= w && f <= 500 ? f - w : f < w ? 1e3 + w - f : 1e4 + f - w;
  return pool.reduce((a, b) => cost(b) < cost(a) ? b : a);
}
const probe = document.createElement('canvas').getContext('2d');
function hasFont(f) {
  if (Object.hasOwn(BUNDLED, f)) return true;
  return ['monospace', 'serif'].some(g => {
    probe.font = `40px ${g}`; const w = probe.measureText('mmmwwwlli10O@').width;
    probe.font = `40px "${f}", ${g}`; return probe.measureText('mmmwwwlli10O@').width !== w;
  });
}
const textsIn = objs => (objs || []).flatMap(o => o.objects ? textsIn(o.objects) : typeof o.fontFamily === 'string' ? [o] : []);
function replaceMissingFonts(d) {
  const missing = new Set();
  for (const t of d.pages.flatMap(p => textsIn(p.objects))) if (!hasFont(t.fontFamily)) { missing.add(t.fontFamily); t.fontFamily = SANS; }
  const names = [...missing];
  if (names.length) toast(COPY.fontMissing(names, SANS), 6000);
}
const PRESETS = [
  ['Instagram post', 1080, 1080], ['Instagram story', 1080, 1920], ['Facebook post', 1200, 630],
  ['YouTube thumbnail', 1280, 720], ['Presentation 16:9', 1920, 1080], ['A4 portrait', 2480, 3508],
  ['Poster 18×24 in', 1800, 2400], ['Business card', 1050, 600], ['LinkedIn banner', 1584, 396],
];

const store = {
  get(k, d) { try { const v = localStorage.getItem('design-editor:' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('design-editor:' + k, JSON.stringify(v)); } catch { /* full or blocked; Save to file still works */ } },
};

let W = 1080, H = 1080;
const canvas = new Canvas('c', { preserveObjectStacking: true, backgroundColor: '#ffffff' });
const brand = store.get('brand', { colors: ['#1d2433', '#2f54d8', '#ffd43b', '#ffffff'], heading: 'Jost', body: SANS });
// every page as canvas JSON; the current one lives in `canvas` and pages[cur] is stale until we leave it.
// While `loading`, the canvas can still hold another page, so `pages` alone is the design and page actions wait.
let pages = [{}], cur = 0, loading = false;
const pagesNow = () => loading ? pages : pages.map((p, i) => i === cur ? canvas.toObject(PROPS) : p);

function toast(msg, ms = 1800) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.timer); toast.timer = setTimeout(() => t.classList.remove('show'), ms);
}

let zoom = 1;
// uncapped, a 1080 px page at 4x was a 141 Mpx backing store per layer and froze the phone's WebView
const PHONE_PX = 8e6;
// preview resizes only the CSS box (no pixel work) for the frames of a pinch; the release redraws sharp
function setZoom(z, preview) {
  const phone = document.body.classList.contains('embedded');
  const fitPx = phone ? Math.sqrt(PHONE_PX / (W * H)) : Infinity;
  zoom = Math.min(phone ? Math.max(1, Math.min(4, fitPx)) : 4, Math.max(0.05, z));
  const size = { width: Math.round(W * zoom), height: Math.round(H * zoom) };
  if (preview) canvas.setDimensions(size, { cssOnly: true });
  else {
    if (phone) canvas.getRetinaScaling = () => Math.max(1, Math.min(window.devicePixelRatio, fitPx / zoom));
    canvas.setZoom(zoom);
    canvas.setDimensions(size);
  }
  $('#zoomLabel').textContent = Math.round(zoom * 100) + '%';
  return zoom;
}
function fit() {
  const b = $('#board');
  setZoom(Math.min((b.clientWidth - 80) / W, (b.clientHeight - 80) / H));
}
$('#zoomIn').onclick = () => setZoom(zoom * 1.25);
$('#zoomOut').onclick = () => setZoom(zoom / 1.25);
$('#zoomFit').onclick = fit;
// the phone's keyboard shrinks the page's height: refit on a width change only, so typing keeps the zoom
let lastWidth = window.innerWidth;
window.addEventListener('resize', () => { if (!PHONE || window.innerWidth !== lastWidth) fit(); lastWidth = window.innerWidth; });

let undoStack = [], redoStack = [], restoring = false, saveTimer;
let filePath = null, savedSnap = null;
function snapshot() {
  const all = pagesNow();
  const fonts = [...new Set(all.flatMap(p => textsIn(p.objects).map(t => t.fontFamily)))];
  return JSON.stringify({ version: 2, W, H, fonts, pages: all });
}
const docName = () => filePath ? filePath.split(/[\\/]/).pop().replace(/\.json$/i, '') : 'Untitled';
function docChanged(snap) {
  const dirty = snap !== savedSnap;
  native.setDocState({ title: docName(), dirty, filePath });
  native.writeAutosave({ filePath, dirty, doc: snap }).catch(() => toast(COPY.autosaveFailed));
}
function record() {
  if (restoring) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(commit, 150);
}
// undo entries remember the page they were made on, kept out of `s` so switching pages never dirties the design
function commit() {
  clearTimeout(saveTimer);
  const s = snapshot();
  if (s === undoStack.at(-1)?.s) return;
  undoStack.push({ s, page: cur }); if (undoStack.length > 80) undoStack.shift();
  redoStack = [];
  docChanged(s);
  const img = $('#pageList [aria-current] img'); if (img) img.src = pageThumb(canvas);
}
// accepts v2 { W, H, pages } and v1 { W, H, canvas } files; a page side is a number from 1 to 8000 px (Resize stops at 8000),
// so a hand-made or broken file can't ask the canvas for a size it can't draw
function parseDoc(text) {
  const d = JSON.parse(text), list = d?.pages ?? (d?.canvas && [d.canvas]);
  const side = v => typeof v === 'number' && v >= 1 && v <= 8000;
  if (!(side(d?.W) && side(d?.H) && Array.isArray(list) && list.length && list.every(p => p && typeof p === 'object' && !Array.isArray(p)))) throw new Error('not a design file');
  return { W: d.W, H: d.H, pages: list };
}
const newId = () => Math.random().toString(36).slice(2, 10);
async function load(d, page = 0) {
  W = d.W; H = d.H; pages = d.pages;
  for (const p of pages) giveIds(p.objects || [], newId);
  await openPage(Math.min(page, pages.length - 1));
  updateSize(); fit();
}
const restore = (s, page) => load(parseDoc(s), page);
// undo and redo select the same objects again (by id) so the inspector sheet stays open where it was;
// the drawer's open section is never touched; objects that are gone leave nothing selected
async function restoreKeep(s, page) {
  const ids = page === cur ? canvas.getActiveObjects().map(o => o.id) : [], top = $('#inspector').scrollTop;
  await restore(s, page);
  const objs = idsToReselect(ids, canvas.getObjects());
  if (!objs.length) return;
  canvas.setActiveObject(objs.length > 1 ? new fabric.ActiveSelection(objs, { canvas }) : objs[0]);
  canvas.requestRenderAll(); $('#inspector').scrollTop = top;
}
async function undo() {
  if (loading) return;
  commit();
  if (undoStack.length < 2) return;
  const u = undoStack.pop(); redoStack.push(u);
  await restoreKeep(undoStack.at(-1).s, u.page); docChanged(undoStack.at(-1).s);
}
// an edit still waiting for its commit is committed first, as Undo does: it clears what Redo would bring back, so Redo can't
// throw it away
async function redo() {
  if (loading) return;
  commit();
  if (!redoStack.length) return;
  const r = redoStack.pop(); undoStack.push(r);
  await restoreKeep(r.s, r.page); docChanged(r.s);
}

async function openPage(i) {
  restoring = loading = true;
  try { await canvas.loadFromJSON(pages[i]); cur = i; } finally { restoring = loading = false; }
  canvas.requestRenderAll(); inspect(); renderPages();
}
async function showPage(i) {
  if (loading || i === cur || !pages[i]) return;
  commit(); canvas.discardActiveObject();
  pages[cur] = canvas.toObject(PROPS);
  await openPage(i);
}
async function pageOp(op) {
  if (loading) return;
  commit(); canvas.discardActiveObject();
  pages[cur] = canvas.toObject(PROPS);
  let to = cur + 1;
  if (op === 'add') pages.splice(to, 0, { objects: [], background: '#ffffff' });
  else if (op === 'duplicate') pages.splice(to, 0, structuredClone(pages[cur]));
  else if (op === 'delete') { if (pages.length < 2) return; pages.splice(cur, 1); to = Math.min(cur, pages.length - 1); }
  else { to = op === 'left' ? cur - 1 : cur + 1; if (!pages[to]) return; [pages[cur], pages[to]] = [pages[to], pages[cur]]; }
  await openPage(to); record();
}
async function withPage(json, fn) {
  const sc = new StaticCanvas(document.createElement('canvas'), { width: W, height: H, renderOnAddRemove: false, enableRetinaScaling: false });
  try { await sc.loadFromJSON(json); return await fn(sc); } finally { sc.dispose(); }
}
const pageThumb = c => c.toDataURL({ format: 'png', multiplier: 160 / (Math.max(W, H) * c.getZoom()) });
const thumbs = new WeakMap();
function renderPages() {
  const list = $('#pageList'), focused = list.contains(document.activeElement), n = pages.length;
  list.replaceChildren(...pages.map((p, i) => {
    const li = document.createElement('li'), b = document.createElement('button'), img = new Image(), num = document.createElement('span');
    b.className = 'thumb'; b.setAttribute('aria-label', `Page ${i + 1} of ${n}`);
    if (i === cur) { b.setAttribute('aria-current', 'true'); img.src = pageThumb(canvas); }
    else {
      if (!thumbs.has(p)) thumbs.set(p, withPage(p, pageThumb));
      thumbs.get(p).then(u => { img.src = u; }, () => {});
    }
    img.alt = ''; num.textContent = i + 1;
    b.append(img, num); b.onclick = () => showPage(i);
    li.append(b); return li;
  }));
  if (focused) list.querySelector('[aria-current]').focus();
  $('#pageDel').disabled = n < 2; $('#pageLeft').disabled = cur === 0; $('#pageRight').disabled = cur === n - 1;
}
for (const [id, op] of [['pageAdd', 'add'], ['pageDup', 'duplicate'], ['pageDel', 'delete'], ['pageLeft', 'left'], ['pageRight', 'right']]) $('#' + id).onclick = () => pageOp(op);
$('#undo').onclick = undo; $('#redo').onclick = redo;
// a new object, a paste or a clone gets its own id; a loaded one keeps the id it was saved with
canvas.on('object:added', ({ target: o }) => {
  if (!o.id || canvas.getObjects().find(x => x.id === o.id) !== o) o.id = newId();
  record();
});
canvas.on('object:removed', record);
canvas.on('object:modified', record);
// Urdu or Arabic typed into a box: the Arabic font, right to left (rtl.js decides when)
canvas.on('text:changed', ({ target: o }) => {
  const p = scriptPatch(o, SANS);
  if (p) { o.set(p); o.setCoords(); canvas.requestRenderAll(); if (active() === o) inspect(); }
  record();
});

function updateSize() {
  $('#sizeLabel').textContent = COPY.sizeLabel(W, H);
  $('#cw').value = W; $('#ch').value = H;
}

const s = () => Math.min(W, H) / 1080;
function place(obj) {
  obj.set({ left: W / 2, top: H / 2 });
  canvas.add(obj);
  canvas.setActiveObject(obj);
  canvas.requestRenderAll();
  return obj;
}
function starPoints(r, n = 5) {
  return Array.from({ length: n * 2 }, (_, i) => {
    const a = (Math.PI * i) / n - Math.PI / 2, rr = i % 2 ? r * 0.45 : r;
    return { x: Math.cos(a) * rr, y: Math.sin(a) * rr };
  });
}
const SHAPES = {
  square: { svg: '<rect x="3" y="3" width="18" height="18"/>', make: () => new Rect({ width: 300 * s(), height: 300 * s(), fill: '#2f54d8' }) },
  rounded: { svg: '<rect x="3" y="3" width="18" height="18" rx="5"/>', make: () => new Rect({ width: 300 * s(), height: 300 * s(), rx: 40 * s(), ry: 40 * s(), fill: '#2f54d8' }) },
  circle: { svg: '<circle cx="12" cy="12" r="9"/>', make: () => new Circle({ radius: 150 * s(), fill: '#2f54d8' }) },
  triangle: { svg: '<path d="M12 3l9 18H3z"/>', make: () => new Triangle({ width: 300 * s(), height: 270 * s(), fill: '#2f54d8' }) },
  star: { svg: '<path d="M12 2l2.9 6.6 7.1.7-5.4 4.8 1.6 7L12 17.3 5.8 21l1.6-7L2 9.3l7.1-.7z"/>', make: () => new Polygon(starPoints(160 * s()), { fill: '#ffd43b' }) },
  line: { svg: '<rect x="2" y="11" width="20" height="2"/>', make: () => new Line([0, 0, 400 * s(), 0], { stroke: '#1d2433', strokeWidth: 8 * s() }) },
};
for (const [k, v] of Object.entries(SHAPES)) {
  const b = document.createElement('button');
  b.className = 'shape'; b.title = k; b.setAttribute('aria-label', 'Add ' + k);
  b.innerHTML = `<svg viewBox="0 0 24 24">${v.svg}</svg>`;
  b.onclick = () => place(v.make());
  $('#shapes').append(b);
}
const TEXT = {
  heading: () => ({ fontSize: 96, fontWeight: 'bold', fontFamily: brand.heading, text: 'Add a heading' }),
  subheading: () => ({ fontSize: 56, fontWeight: '600', fontFamily: brand.heading, text: 'Add a subheading' }),
  body: () => ({ fontSize: 34, fontWeight: 'normal', fontFamily: brand.body, text: 'Add a little bit of body text' }),
};
function makeText(kind) {
  const { text, fontSize, ...rest } = TEXT[kind]();
  return new Textbox(text, { ...rest, fontSize: fontSize * s(), width: W * 0.7, textAlign: 'center', fill: '#1d2433' });
}
$$('[data-text]').forEach(b => b.onclick = () => place(makeText(b.dataset.text)));

const uploads = [];
// A template's empty photo frame takes the next photo, whole (never cut); otherwise it lands in the middle of the page.
const PHOTO_FRAME = 'photo frame';
async function addImage(url) {
  const img = await FabricImage.fromURL(url);
  const all = canvas.getObjects();
  const frame = all.find(o => o.name === PHOTO_FRAME && !all.some(i => i instanceof FabricImage && o.containsPoint(i.getCenterPoint())));
  const k = frame ? Math.min(frame.getScaledWidth() / img.width, frame.getScaledHeight() / img.height) : Math.min(1, (W * 0.6) / img.width, (H * 0.6) / img.height);
  img.set({ scaleX: k, scaleY: k });
  place(img);
  if (!frame) return;
  const { x, y } = frame.getCenterPoint();
  img.set({ left: x, top: y, angle: frame.angle });
  img.setCoords();
  frame.set({ strokeWidth: 0, strokeDashArray: null }); // the dashes only say where the photo goes
}
function readFiles(files) {
  for (const f of files) {
    if (!f.type.startsWith('image/')) continue;
    const r = new FileReader();
    r.onload = () => {
      uploads.unshift(r.result);
      renderUploads();
      addImage(r.result);
    };
    r.readAsDataURL(f);
  }
}
function renderUploads() {
  $('#uploads').replaceChildren(...uploads.map(u => {
    const b = document.createElement('button'); b.setAttribute('aria-label', 'Add image');
    const i = new Image(); i.src = u; i.alt = ''; b.append(i);
    b.onclick = () => addImage(u);
    return b;
  }));
}
$('#imgFile').onchange = e => { readFiles(e.target.files); e.target.value = ''; };
const drop = $('#drop');
document.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
document.addEventListener('dragleave', e => { if (!e.relatedTarget) drop.classList.remove('over'); });
document.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('over'); readFiles(e.dataTransfer.files); });
document.addEventListener('paste', e => {
  if (isTyping()) return;
  const files = [...e.clipboardData.items].filter(i => i.type.startsWith('image/')).map(i => i.getAsFile());
  e.preventDefault();
  if (files.length) readFiles(files);
  else if (clipboard) addClone(clipboard, 24 * s() * ++clipboard.pastes);
});
function copySelection(e) {
  if (isTyping() || !active()) return false;
  e.preventDefault();
  // overwrite the system clipboard so an image copied earlier elsewhere doesn't win the next paste
  e.clipboardData.setData('text/plain', '');
  active().clone(PROPS).then(c => { clipboard = c; c.pastes = 0; });
  return true;
}
document.addEventListener('copy', copySelection);
document.addEventListener('cut', e => copySelection(e) && del());

// Personal templates (ux-audit D4, Wave 27): placeholder words the owner edits, in the fonts the app bundles.
// The Urdu line is real Arabic script in ARABIC_FONT, right to left, like any text the owner types in Urdu.
const TEMPLATES = [
  { name: 'For sale', bg: '#1d2433', items: () => [
    new Rect({ left: W / 2, top: H * 0.42, width: W * 0.8, height: H * 0.44, rx: 24 * s(), ry: 24 * s(), fill: '#2c3548', stroke: '#ffd43b', strokeWidth: 4 * s(), strokeDashArray: [16 * s(), 12 * s()], name: PHOTO_FRAME }),
    new Textbox('For sale', { left: W / 2, top: H * 0.11, width: W * 0.8, fontSize: 100 * s(), fontFamily: 'Jost', fontWeight: 'bold', fill: '#ffd43b', textAlign: 'center' }),
    new Textbox('Item name', { left: W / 2, top: H * 0.71, width: W * 0.84, fontSize: 68 * s(), fontFamily: SANS, fontWeight: 'bold', fill: '#ffffff', textAlign: 'center', lineHeight: 1.05 }),
    new Textbox('Rs 25,000', { left: W / 2, top: H * 0.82, width: W * 0.8, fontSize: 84 * s(), fontFamily: 'Jost', fontWeight: 'bold', fill: '#ffd43b', textAlign: 'center' }),
    new Textbox('Message me if you are interested', { left: W / 2, top: H * 0.92, width: W * 0.8, fontSize: 36 * s(), fontFamily: SANS, fill: '#ffffff', textAlign: 'center' }),
  ] },
  { name: 'Thank you', bg: '#e7f5ff', items: () => [
    new Textbox('Thank you', { left: W / 2, top: H * 0.4, width: W * 0.86, fontSize: 130 * s(), fontFamily: 'Dancing Script', fontWeight: 'bold', fill: '#1864ab', textAlign: 'center' }),
    new Textbox('for being there when it mattered.', { left: W / 2, top: H * 0.58, width: W * 0.78, fontSize: 50 * s(), fontFamily: 'Playfair Display', fontStyle: 'italic', fill: '#1d2433', textAlign: 'center', lineHeight: 1.2 }),
    new Textbox('Your name', { left: W / 2, top: H * 0.76, width: W * 0.6, fontSize: 40 * s(), fontFamily: SANS, fill: '#495057', textAlign: 'center' }),
  ] },
  { name: 'Invitation', bg: '#fdf8ef', items: () => [
    new Rect({ left: W / 2, top: H / 2, width: W * 0.88, height: H * 0.88, fill: 'transparent', stroke: '#b08d57', strokeWidth: 6 * s() }),
    new Textbox('You’re invited', { left: W / 2, top: H * 0.22, width: W * 0.8, fontSize: 80 * s(), fontFamily: 'Dancing Script', fontWeight: 'bold', fill: '#b08d57', textAlign: 'center' }),
    new Textbox('Dinner at our home', { left: W / 2, top: H * 0.42, width: W * 0.8, fontSize: 96 * s(), fontFamily: 'Playfair Display', fontWeight: 'bold', fill: '#1d2433', textAlign: 'center', lineHeight: 1.05 }),
    new Line([0, 0, W * 0.24, 0], { left: W / 2, top: H * 0.56, stroke: '#b08d57', strokeWidth: 4 * s() }),
    new Textbox('Saturday 20 December, 8pm\nYour address\nPlease let us know if you can come', { left: W / 2, top: H * 0.72, width: W * 0.8, fontSize: 44 * s(), fontFamily: SANS, fill: '#1d2433', textAlign: 'center', lineHeight: 1.3 }),
  ] },
  { name: 'Eid Mubarak', bg: '#0b3d2e', items: () => [
    new Circle({ left: W / 2, top: H * 0.2, radius: 92 * s(), fill: '#f2c94c' }),
    new Circle({ left: W / 2 + 38 * s(), top: H * 0.2 - 20 * s(), radius: 82 * s(), fill: '#0b3d2e' }),
    new Polygon(starPoints(24 * s()), { left: W / 2 + 96 * s(), top: H * 0.13, fill: '#f2c94c' }),
    new Textbox('عید مبارک', { left: W / 2, top: H * 0.44, width: W * 0.86, fontSize: 150 * s(), fontFamily: ARABIC_FONT, fontWeight: 'bold', direction: 'rtl', fill: '#f2c94c', textAlign: 'center' }),
    new Textbox('Eid Mubarak', { left: W / 2, top: H * 0.62, width: W * 0.8, fontSize: 72 * s(), fontFamily: 'Playfair Display', fill: '#ffffff', textAlign: 'center' }),
    new Textbox('With love from Your name and family', { left: W / 2, top: H * 0.78, width: W * 0.8, fontSize: 38 * s(), fontFamily: SANS, fill: '#cfe8dc', textAlign: 'center' }),
  ] },
  { name: 'Birthday', bg: '#fff0f6', items: () => [
    new Circle({ left: W * 0.14, top: H * 0.14, radius: 40 * s(), fill: '#f783ac' }),
    new Circle({ left: W * 0.86, top: H * 0.2, radius: 28 * s(), fill: '#ffd43b' }),
    new Circle({ left: W * 0.2, top: H * 0.86, radius: 30 * s(), fill: '#74c0fc' }),
    new Polygon(starPoints(34 * s()), { left: W * 0.82, top: H * 0.82, fill: '#f783ac' }),
    new Textbox('Happy birthday', { left: W / 2, top: H * 0.34, width: W * 0.86, fontSize: 110 * s(), fontFamily: 'Dancing Script', fontWeight: 'bold', fill: '#c2255c', textAlign: 'center' }),
    new Textbox('Name', { left: W / 2, top: H * 0.52, width: W * 0.8, fontSize: 120 * s(), fontFamily: 'Playfair Display', fontWeight: 'bold', fill: '#1d2433', textAlign: 'center' }),
    new Textbox('Wishing you a wonderful year ahead', { left: W / 2, top: H * 0.68, width: W * 0.78, fontSize: 42 * s(), fontFamily: SANS, fill: '#5b6475', textAlign: 'center' }),
  ] },
];
async function applyTemplate(t) {
  if (loading) return false;
  if (canvas.getObjects().length) await pageOp('add');
  restoring = true;
  canvas.clear();
  canvas.backgroundColor = t.bg;
  t.items().forEach(o => canvas.add(o));
  restoring = false;
  canvas.requestRenderAll(); record(); inspect();
  return true;
}
// Design with AI: the reply is parsed and clamped by AiLayout; fractions here are of the page.
function buildItems(layout) {
  const m = Math.min(W, H);
  return layout.items.map(it => {
    const pos = { left: it.x * W, top: it.y * H }, w = it.w * W, h = it.h * H, fill = it.fill || '#1d2433';
    switch (it.type) {
      case 'text': {
        const t = new Textbox(it.text || '', { ...pos, width: w, fontSize: (it.size || 0.05) * m, fontFamily: it.font || SANS, fontWeight: it.bold ? 'bold' : 'normal', fontStyle: it.italic ? 'italic' : 'normal', textAlign: it.align || 'center', fill });
        const p = scriptPatch(t, SANS);
        if (p) t.set(p);
        return t;
      }
      case 'rect': return new Rect({ ...pos, width: w, height: h, rx: (it.round || 0) * Math.min(w, h), ry: (it.round || 0) * Math.min(w, h), fill });
      case 'circle': return new Circle({ ...pos, radius: Math.min(w, h) / 2, fill });
      case 'star': return new Polygon(starPoints(Math.min(w, h) / 2), { ...pos, fill });
      case 'line': return new Line([0, 0, w, h], { ...pos, stroke: fill, strokeWidth: (it.stroke || 0.006) * m });
    }
  }).filter(Boolean);
}
const applyLayout = layout => applyTemplate({ bg: layout.bg, items: () => buildItems(layout) });
// What AiLayout.arrange asks about each item: how tall it is drawn and, for a text, where its longest line is. The words can be
// narrower than their box, or wider when one word does not fit in it.
const measureItems = items => buildItems({ items }).map(o => {
  const w = o.calcTextWidth?.() ?? 0, free = (o.width - w) / 2;
  return { h: o.getScaledHeight() / H, w: w / W, x: (o.left + (o.textAlign === 'left' ? -free : o.textAlign === 'right' ? free : 0)) / W };
});

const AI_COPY = {
  aiNoPrompt: 'Describe the design first.',
  aiUnavailable: 'Design with AI is not available here.',
  aiWorking: 'Designing your page…',
  aiNoKey: 'Add a Groq or Gemini API key first.',
  aiKeySaved: 'Key saved. Press Generate.',
  aiNoSecure: `This ${PHONE ? 'phone' : 'Mac'} can’t store the key safely.`,
  aiRefused: 'The API key was refused. Check your keys and add them again.',
  aiBadKey: 'That isn’t a Groq key (it starts gsk_) or a Gemini key (it starts AIza).',
  aiRateLimit: 'Too many requests right now. Wait a minute and try again.',
  aiOffline: 'Couldn’t reach the AI service. Check your connection and try again.',
  aiFailed: 'The request didn’t work. Try again.',
  aiDone: 'Done. Undo puts the page back.',
  aiDoneNewPage: 'Done. It is on a new page. Undo removes it.',
};
const AI_ERR = { nosecure: AI_COPY.aiNoSecure, badkey: AI_COPY.aiBadKey, offline: AI_COPY.aiOffline, timeout: AI_COPY.aiOffline };
const aiStatus = msg => { $('#aiStatus').textContent = msg; const hubBtn = $('#aiHubBtn'); if (hubBtn) hubBtn.hidden = true; }; // #aiHubBtn is on the phone page only
// Phone only: the AI hub states come with a button that opens the Store or AI hub (native.ai.open).
const AI_OPEN_COPY = { store: ['The Store is not on this phone. Install AI hub from the Store.', 'Couldn’t open the Store. Open it yourself and look for AI hub.'], aihub: ['AI hub is not on this phone. Install it first.', 'Couldn’t open AI hub. Open it yourself.'] };
function aiHubNeeded(state) {
  aiStatus(state.message);
  const btn = $('#aiHubBtn');
  btn.textContent = state.button; btn.hidden = false;
  btn.onclick = async () => {
    try {
      const r = await native.ai.open(state.open);
      if (r !== 'opened') aiStatus(AI_OPEN_COPY[state.open][r === 'not_installed' ? 0 : 1]);
    } catch { aiStatus(AI_OPEN_COPY[state.open][1]); }
  };
}
async function aiShowKeyRow(force) {
  const labels = await native.ai?.keys().catch(() => []) || [];
  $('#aiKeyList').replaceChildren(...labels.map((label, i) => {
    const li = document.createElement('li'), b = document.createElement('button');
    b.textContent = 'Remove'; b.setAttribute('aria-label', `Remove ${label}`);
    b.onclick = async () => { try { await native.ai.removeKey(i); } catch { aiStatus(AI_COPY.aiFailed); } aiShowKeyRow(false); };
    li.append(label, b);
    return li;
  }));
  const has = !force && labels.length > 0;
  $('#aiKeyRow').hidden = has; $('#aiChange').hidden = !has;
}
async function generate() {
  const prompt = $('#aiPrompt').value.trim();
  if (!prompt) return aiStatus(AI_COPY.aiNoPrompt);
  if (!native.ai) return aiStatus(AI_COPY.aiUnavailable);
  const go = $('#aiGo'); go.disabled = true; aiStatus(AI_COPY.aiWorking);
  try {
    const hadObjects = canvas.getObjects().length > 0;
    const res = await native.ai.request(AiLayout.buildRequest(prompt, W, H));
    const hubState = PHONE && AiLayout.hubNeeded(res.error);
    if (hubState) return aiHubNeeded(hubState);
    if (res.error === 'nokey') { aiShowKeyRow(true); return aiStatus(AI_COPY.aiNoKey); }
    const refusedKey = res.status === 401 || res.status === 403;
    if (refusedKey) aiShowKeyRow(true);
    if (!res.ok) return aiStatus(AI_ERR[res.error] || (refusedKey ? AI_COPY.aiRefused : res.status === 429 ? AI_COPY.aiRateLimit : AI_COPY.aiFailed));
    const reply = AiLayout.parseReply(res.json);
    const layout = AiLayout.arrange(reply, measureItems, W / H);
    if (!(await applyLayout(layout))) return aiStatus(AI_COPY.aiFailed);
    aiStatus(hadObjects ? AI_COPY.aiDoneNewPage : AI_COPY.aiDone);
  } catch (e) { aiStatus(e?.plain ? e.message : AI_COPY.aiFailed); } finally { go.disabled = false; }
}
$('#aiGo').onclick = generate;
// The key row is the Mac's. The phone has no key of its own (AI hub holds them), so mobile.html has no such elements.
if (!PHONE) $('#aiChange').onclick = () => aiShowKeyRow(true);
if (!PHONE) $('#aiSave').onclick = async () => {
  const key = $('#aiKey').value.trim();
  if (!key) return aiStatus(AI_COPY.aiNoKey);
  // the field is cleared whatever happens: nothing keeps the key in the page
  $('#aiKey').value = '';
  try {
    const r = await native.ai.setKey(key);
    if (r && r.ok === false) return aiStatus(AI_ERR[r.error] || AI_COPY.aiFailed);
    aiShowKeyRow(false); aiStatus(AI_COPY.aiKeySaved);
  } catch { aiStatus(AI_COPY.aiFailed); }
};
if (!PHONE) aiShowKeyRow(false);

function templateThumb(t) {
  const sc = new fabric.StaticCanvas(document.createElement('canvas'), { width: W, height: H, backgroundColor: t.bg, renderOnAddRemove: false });
  t.items().forEach(o => sc.add(o));
  const url = sc.toDataURL({ format: 'png', multiplier: 480 / Math.max(W, H) });
  sc.dispose();
  return url;
}
function renderTemplates() {
  $('#templates').replaceChildren(...TEMPLATES.map(t => {
    const b = document.createElement('button');
    b.className = 'tpl'; b.setAttribute('aria-label', t.name + ' template');
    const i = new Image(); i.src = templateThumb(t); i.alt = '';
    b.append(i);
    b.onclick = () => applyTemplate(t);
    return b;
  }));
}

$('#presets').replaceChildren(...PRESETS.map(([n, w, h]) => {
  const b = document.createElement('button');
  b.style.textAlign = 'left';
  b.innerHTML = `${n} <span style="float:right;color:var(--ink-soft)">${w}×${h}</span>`;
  b.onclick = () => { $('#cw').value = w; $('#ch').value = h; };
  return b;
}));
async function resizePage(nw, nh, scaleContent) {
  if (loading) return false;
  canvas.discardActiveObject();
  const k = Math.min(nw / W, nh / H);
  const move = objs => { for (const o of objs) {
    const c = o.getCenterPoint();
    const nc = scaleContent ? new Point((c.x - W / 2) * k + nw / 2, (c.y - H / 2) * k + nh / 2) : new Point(c.x - W / 2 + nw / 2, c.y - H / 2 + nh / 2);
    if (scaleContent) o.set({ scaleX: o.scaleX * k, scaleY: o.scaleY * k });
    o.setPositionByOrigin(nc, 'center', 'center');
    o.setCoords();
  } };
  // the other pages resize off screen into a new list, so anything that reads the design meanwhile sees the old one
  pages[cur] = canvas.toObject(PROPS); loading = true;
  try {
    const next = [];
    for (const [i, p] of pages.entries()) next.push(i === cur ? p : await withPage(p, sc => { move(sc.getObjects()); return sc.toObject(PROPS); }));
    pages = next;
  } finally { loading = false; }
  move(canvas.getObjects());
  W = nw; H = nh;
  updateSize(); fit(); renderTemplates(); renderPages(); record();
  return true;
}
$('#applySize').onclick = async () => {
  const w = Math.round(+$('#cw').value), h = Math.round(+$('#ch').value);
  if (!(w >= 16 && h >= 16 && w <= 8000 && h <= 8000)) return toast('Use a size between 16 and 8000 px');
  if (await resizePage(w, h, $('#magic').checked)) toast(`Resized to ${w} × ${h}`);
};

function saveBrand() { store.set('brand', brand); }
function renderBrand() {
  $('#brandColors').replaceChildren(...brand.colors.map((c, i) => {
    const b = document.createElement('button');
    b.className = 'swatch'; b.style.background = c; b.title = c; b.setAttribute('aria-label', 'Apply ' + c);
    b.onclick = () => applyColor(c);
    let gone = false, held;
    const remove = () => { if (gone) return; gone = true; brand.colors.splice(i, 1); saveBrand(); renderBrand(); };
    b.oncontextmenu = e => { e.preventDefault(); remove(); };
    // a phone has no right button: press and hold removes the colour (desktop keeps the right-click)
    b.onpointerdown = e => { if (e.pointerType === 'touch') held = setTimeout(remove, 600); };
    b.onpointerup = b.onpointerleave = b.onpointercancel = () => clearTimeout(held);
    return b;
  }));
  for (const id of ['brandHeading', 'brandBody']) {
    $('#' + id).innerHTML = fontOptions(id === 'brandHeading' ? brand.heading : brand.body);
  }
}
$('#brandAdd').onclick = () => { const c = $('#brandPick').value; if (!brand.colors.includes(c)) brand.colors.push(c); saveBrand(); renderBrand(); };
// Colours from a picked image, read here on the device and never sent anywhere
$('#brandImg').onchange = async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const bitmap = await createImageBitmap(file);
    const found = extractPalette(downsample(bitmap), { count: 6 });
    bitmap.close();
    showFoundColors(found);
  } catch { toast("Couldn't read this image. Try another one."); }
};
function showFoundColors(found) {
  const box = $('#brandFound');
  if (!found.length) { box.replaceChildren(); return toast('This image has no visible colours.'); }
  const rows = found.map(({ hex, share }) => {
    const c = contrastOf(hex), row = document.createElement('label');
    row.className = 'row';
    row.innerHTML = `<input type="checkbox" ${brand.colors.includes(hex) ? '' : 'checked'} aria-label="Add ${hex}">
      <span style="background:${hex};color:${c.text};width:44px;height:30px;border-radius:6px;display:grid;place-items:center;font-weight:600;border:1px solid rgba(0,0,0,.15)">Aa</span>
      <span style="flex:1">${hex}, ${Math.round(share * 100)}%<br><small class="hint">${c.text === '#ffffff' ? 'White' : 'Black'} text ${c.aa ? 'reads well' : 'is hard to read'}</small></span>`;
    return row;
  });
  const add = document.createElement('button');
  add.textContent = 'Add ticked colours'; add.style.width = '100%';
  add.onclick = () => {
    const picked = found.filter((f, i) => rows[i].querySelector('input').checked && !brand.colors.includes(f.hex)).map(f => f.hex);
    brand.colors.push(...picked); saveBrand(); renderBrand(); box.replaceChildren();
    toast(picked.length ? `Added ${picked.length} ${picked.length === 1 ? 'colour' : 'colours'} to the brand kit` : 'Nothing new to add');
  };
  box.replaceChildren(...rows, add);
}
$('#brandHeading').onchange = e => { brand.heading = e.target.value; saveBrand(); };
$('#brandBody').onchange = e => { brand.body = e.target.value; saveBrand(); };
function applyColor(c) {
  const objs = canvas.getActiveObjects();
  if (!objs.length) canvas.backgroundColor = c;
  for (const o of objs) o.type === 'line' ? o.set('stroke', c) : o.set('fill', c);
  canvas.requestRenderAll(); record(); inspect();
}

// a 128 px RGBA copy of an image element or bitmap: enough for colours and levels, fast on a 4000 px photo
function downsample(src) {
  const sw = src.naturalWidth || src.width, sh = src.naturalHeight || src.height;
  const k = Math.min(1, 128 / Math.max(sw, sh));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(sw * k)); c.height = Math.max(1, Math.round(sh * k));
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(src, 0, 0, c.width, c.height);
  return ctx.getImageData(0, 0, c.width, c.height).data;
}
// of the unfiltered source
const smallPixels = img => downsample(img._originalElement || img.getElement());
// keyed by the source element: Remove background sets a new one, so it gets a fresh palette
const paletteCache = new WeakMap();
function paletteOf(img) {
  const src = img._originalElement || img.getElement();
  if (!paletteCache.has(src)) paletteCache.set(src, paletteFromPixels(smallPixels(img)));
  return paletteCache.get(src);
}

// shortcut: flood fill of the edge colour, not an AI model; fine on plain backgrounds, swap in an on-device segmentation model for busy photos.
function removeBackground(px, w, h, tol) {
  const bucket = i => ((px[i * 4] >> 4) << 8) | ((px[i * 4 + 1] >> 4) << 4) | (px[i * 4 + 2] >> 4);
  const edge = [];
  for (let x = 0; x < w; x++) edge.push(x, (h - 1) * w + x);
  for (let y = 1; y < h - 1; y++) edge.push(y * w, y * w + w - 1);
  const counts = new Map();
  for (const i of edge) counts.set(bucket(i), (counts.get(bucket(i)) || 0) + 1);
  const top = [...counts].sort((a, b) => b[1] - a[1])[0][0];
  let r = 0, g = 0, b = 0, n = 0;
  for (const i of edge) if (bucket(i) === top) { r += px[i * 4]; g += px[i * 4 + 1]; b += px[i * 4 + 2]; n++; }
  r /= n; g /= n; b /= n;
  const dist = i => Math.hypot(px[i * 4] - r, px[i * 4 + 1] - g, px[i * 4 + 2] - b);
  const seen = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let head = 0, tail = 0;
  for (const i of edge) if (!seen[i] && px[i * 4 + 3] > 0 && dist(i) <= tol) { seen[i] = 1; queue[tail++] = i; }
  while (head < tail) {
    const i = queue[head++];
    px[i * 4 + 3] = 0;
    const x = i % w, y = (i / w) | 0;
    for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) {
      if (j < 0 || seen[j]) continue;
      seen[j] = 1;
      if (px[j * 4 + 3] > 0 && dist(j) <= tol) queue[tail++] = j;
      else if (dist(j) <= tol * 1.6) px[j * 4 + 3] = Math.min(px[j * 4 + 3], 255 * (dist(j) - tol) / (tol * 0.6));
    }
  }
  return tail;
}
function originalCanvas(img) {
  const src = img._originalElement || img.getElement();
  const c = document.createElement('canvas');
  c.width = src.naturalWidth || src.width; c.height = src.naturalHeight || src.height;
  c.getContext('2d').drawImage(src, 0, 0);
  return c;
}
async function removeBg(img, tol) {
  const c = originalCanvas(img), ctx = c.getContext('2d');
  const d = ctx.getImageData(0, 0, c.width, c.height);
  const removed = removeBackground(d.data, c.width, c.height, tol);
  ctx.putImageData(d, 0, 0);
  await img.setSrc(c.toDataURL('image/png'));
  canvas.requestRenderAll(); record();
  inspect(); // the colours panel must read the cut-out, not the old backdrop
  toast(removed ? 'Background removed' : 'No plain background found at the edges');
}

// Person / Object cut-out and Upscale: phone only (window.native.vision is absent on the Mac)
const KINDS = { person: 'Person', object: 'Object' };
let visionTools = null, visionRun = null;
function visionKinds() {
  if (visionTools?.fn !== native.vision) visionTools = { fn: native.vision, kinds: native.vision({ op: 'tools' }).then(k => k.filter(x => KINDS[x])).catch(() => { visionTools = null; return []; }) };
  return visionTools.kinds;
}
function drawVision(html = '') {
  const box = $('#vbox'); if (!box) return;
  if (visionRun) html = `<p class="hint">${visionRun.phase === 'download' && visionRun.fraction < 1 ? 'Getting the tool' : visionRun.text}</p>
    <progress max="1" ${visionRun.fraction == null ? '' : `value="${visionRun.fraction}"`} style="width:100%" aria-label="Progress"></progress>
    <button id="vstop" style="width:100%;margin-top:6px">Cancel</button>`;
  box.replaceChildren(el(html));
  $$('[data-cut], [data-up], #rbg').forEach(b => b.disabled = !!visionRun);
  const stop = $('#vstop'); if (stop) stop.onclick = () => native.vision({ op: 'cancel' }).catch(() => {});
}
const blobURL = b => new Promise((ok, fail) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => fail(r.error); r.readAsDataURL(b); });
async function runVision(img, req, text, done) {
  if (visionRun) return;
  visionRun = { text }; drawVision();
  try {
    const image = await new Promise(ok => originalCanvas(img).toBlob(ok, 'image/png'));
    const out = await native.vision({ ...req, image, onProgress: (phase, fraction) => { visionRun = { text, phase, fraction }; drawVision(); } });
    if (!out) return; // cancelled: nothing changes
    if (!canvas.getObjects().includes(img)) return toast('The image changed, so nothing was applied.'); // undo and page switches rebuild every object
    // data: URL, not blob: (a blob: URL dies with the page and breaks save and undo); same size on the page
    const w = img.getScaledWidth(), h = img.getScaledHeight();
    await img.setSrc(await blobURL(out.type ? out : new Blob([out], { type: 'image/png' })));
    img.set({ scaleX: w / img.width, scaleY: h / img.height }); img.setCoords();
    canvas.requestRenderAll(); record();
    toast(done);
  } catch (e) {
    toast(e?.message || "This tool didn't work on this image. Try again.", 6000);
  } finally {
    visionRun = null; inspect();
  }
}

const active = () => canvas.getActiveObject();
let clipboard = null;
async function addClone(src, offset) {
  const c = await src.clone(PROPS);
  canvas.discardActiveObject();
  c.set({ left: c.left + offset, top: c.top + offset, evented: true });
  if (c.type === 'activeselection') {
    c.canvas = canvas;
    c.forEachObject(x => canvas.add(x));
    c.setCoords();
  } else canvas.add(c);
  canvas.setActiveObject(c); canvas.requestRenderAll();
}
const duplicate = () => active() && addClone(active(), 24 * s());
function del() {
  const objs = canvas.getActiveObjects();
  if (!objs.length || active().isEditing) return;
  canvas.discardActiveObject(); canvas.remove(...objs); canvas.requestRenderAll();
}
// a group takes its topmost member's layer, and an ungroup leaves the members in the group's layer, not on top
function group() {
  const sel = canvas.getActiveObjects(); if (sel.length < 2) return;
  const { members, at } = groupPlace(canvas.getObjects(), sel);
  canvas.discardActiveObject();
  restoring = true; canvas.remove(...members); restoring = false;
  const g = new Group(members);
  canvas.insertAt(at, g); canvas.setActiveObject(g); canvas.requestRenderAll();
}
function ungroup() {
  const g = active(); if (!g || g.type !== 'group') return;
  const at = canvas.getObjects().indexOf(g);
  restoring = true;
  const objs = g.removeAll();
  canvas.remove(g); canvas.insertAt(at, ...objs);
  restoring = false;
  canvas.setActiveObject(new fabric.ActiveSelection(objs, { canvas }));
  canvas.requestRenderAll(); record();
}
function setLock(o, on) {
  o.set({ lockMovementX: on, lockMovementY: on, lockScalingX: on, lockScalingY: on, lockRotation: on, hasControls: !on });
}
function alignToPage(where) {
  const o = active(); if (!o) return;
  const r = o.getBoundingRect();
  let { x, y } = o.getCenterPoint();
  if (where === 'left') x -= r.left;
  if (where === 'hcenter') x = W / 2;
  if (where === 'right') x += W - (r.left + r.width);
  if (where === 'top') y -= r.top;
  if (where === 'vcenter') y = H / 2;
  if (where === 'bottom') y += H - (r.top + r.height);
  o.setPositionByOrigin(new Point(x, y), 'center', 'center'); o.setCoords();
  canvas.requestRenderAll(); record();
}
// several items move one by one (fabric's stack takes only objects on the page, never the selection box)
function arrange(how) {
  if (!active()) return;
  const move = { front: 'bringObjectToFront', back: 'sendObjectToBack', forward: 'bringObjectForward', backward: 'sendObjectBackwards' }[how];
  for (const x of arrangeOrder(how, canvas.getObjects(), canvas.getActiveObjects())) canvas[move](x);
  canvas.requestRenderAll(); record();
}

let guides = { v: false, h: false };
canvas.on('object:moving', e => {
  const o = e.target, c = o.getCenterPoint(), t = 8 / zoom;
  guides = { v: Math.abs(c.x - W / 2) < t, h: Math.abs(c.y - H / 2) < t };
  if (guides.v || guides.h) o.setPositionByOrigin(new Point(guides.v ? W / 2 : c.x, guides.h ? H / 2 : c.y), 'center', 'center');
});
canvas.on('mouse:up', () => { if (guides.v || guides.h) { guides = { v: false, h: false }; canvas.requestRenderAll(); } });
canvas.on('after:render', ({ ctx }) => {
  if (!ctx || !(guides.v || guides.h)) return;
  ctx.save(); ctx.strokeStyle = '#e8368f'; ctx.lineWidth = 1; ctx.beginPath();
  if (guides.v) { ctx.moveTo(W * zoom / 2 + .5, 0); ctx.lineTo(W * zoom / 2 + .5, H * zoom); }
  if (guides.h) { ctx.moveTo(0, H * zoom / 2 + .5); ctx.lineTo(W * zoom, H * zoom / 2 + .5); }
  ctx.stroke(); ctx.restore();
});

const el = html => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content; };
const hex = c => typeof c !== 'string' ? '#000000' : /^#[0-9a-f]{6}$/i.test(c) ? c : /^#[0-9a-f]{3}$/i.test(c) ? '#' + [...c.slice(1)].map(x => x + x).join('') : '#000000';
const esc = v => String(v).replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
function change(o, props) { o.set(props); o.setCoords(); canvas.requestRenderAll(); record(); }
const imgFilter = (o, type) => o.filters?.find(f => f?.type === type);

function inspect() {
  const box = $('#inspector');
  const o = active();
  if (!o) {
    box.replaceChildren(el(`
      <h2>Page</h2>
      <div class="row"><label for="pbg">Background</label><input type="color" id="pbg" value="${hex(canvas.backgroundColor)}"></div>
      <p class="hint">${W} × ${H} px. Change it in Resize.</p>
      ${COPY.shortcuts ? `<h3>Shortcuts</h3><p class="hint">${COPY.shortcuts}</p>` : ''}`));
    $('#pbg').oninput = e => { canvas.backgroundColor = e.target.value; canvas.requestRenderAll(); record(); };
    return;
  }
  const multi = o.type === 'activeselection', isText = o instanceof Textbox, isImg = o instanceof FabricImage, isLine = o.type === 'line', isGroup = o.type === 'group';
  const locked = !!o.lockMovementX;
  const palette = isImg ? paletteOf(o) : [];
  const hasFill = !multi && !isImg && !isGroup && !isLine;
  const range = (id, label, min, max, step, value) => `<div class="row"><label for="${id}">${label}</label><input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${value}" style="width:110px"></div>`;
  box.replaceChildren(el(`
    <h2>${multi ? `${o.size()} items` : isText ? 'Text' : isImg ? 'Image' : isGroup ? 'Group' : 'Shape'}</h2>
    ${o.name === PHOTO_FRAME ? '<button id="framePhoto" style="width:100%">Add a photo</button>' : ''}
    ${hasFill ? `<div class="row"><label for="fill">Colour</label><input type="color" id="fill" value="${hex(o.fill)}"></div>` : ''}
    ${!multi && !isImg && !isGroup ? `<div class="row"><label for="stroke">Outline</label><input type="color" id="stroke" value="${hex(o.stroke)}"><input type="number" id="sw" min="0" max="200" style="width:56px" value="${Math.round(o.strokeWidth || 0)}" aria-label="Outline width"></div>` : ''}
    ${o.type === 'rect' ? `<div class="row"><label for="rx">Corner radius</label><input type="number" id="rx" min="0" style="width:72px" value="${Math.round(o.rx || 0)}"></div>` : ''}
    ${range('op', 'Opacity', 0, 1, 0.01, +o.opacity)}
    ${isText ? `
      <h3>Font</h3>
      <select id="ff" aria-label="Font" style="width:100%">${fontOptions(o.fontFamily)}</select>
      <div class="row" style="margin-top:6px"><input type="number" id="fs" min="4" max="2000" value="${Math.round(o.fontSize)}" style="width:72px" aria-label="Font size">
        <button id="fb" ${pressed(['bold', '600', '700', '800', '900'].includes(String(o.fontWeight)))} aria-label="Bold"><b>B</b></button>
        <button id="fi" ${pressed(o.fontStyle === 'italic')} aria-label="Italic"><i>I</i></button>
        <button id="fu" ${pressed(o.underline)} aria-label="Underline"><u>U</u></button></div>
      <div class="grid3">${['left', 'center', 'right'].map(a => `<button data-ta="${a}" ${pressed(o.textAlign === a)}>${a[0].toUpperCase() + a.slice(1)}</button>`).join('')}</div>
      <div class="row" style="margin-top:6px"><label for="lh">Line spacing</label><input type="number" id="lh" min="0.5" max="4" step="0.05" value="${+o.lineHeight}" style="width:72px"></div>
      ${o.direction === 'rtl' ? '' : `<div class="row"><label for="cs">Letter spacing</label><input type="number" id="cs" min="-200" max="2000" step="10" value="${+o.charSpacing}" style="width:72px"></div>`}` : ''}
    ${isImg ? `
      <h3>Colours in this photo</h3>
      ${palette.length ? `<div class="swatches" id="photoColors">${palette.map(c => `<button class="swatch" style="background:${c}" title="${c}" aria-label="Use ${c} as the page background"></button>`).join('')}</div>
      <button id="paletteToKit" style="width:100%;margin-top:6px">Add to brand kit</button>
      <p class="hint">Pick a colour to use it as the page background.</p>` : '<p class="hint">This image has no visible colours.</p>'}
      <h3>Remove background</h3>
      ${native.vision ? '<div class="grid2" id="cutKinds" style="margin-bottom:6px"></div>' : ''}
      ${range('tol', 'Tolerance', 5, 160, 1, 48)}
      <button id="rbg" style="width:100%">${native.vision ? 'Plain background' : 'Remove background'}</button>
      <p class="hint">${native.vision ? 'Tolerance is for Plain background, best on plain or studio backgrounds.' : 'Best on plain or studio backgrounds.'}</p>
      ${native.vision ? `<h3>Upscale</h3>
      <div class="grid2"><button data-up="2">2x</button><button data-up="4">4x</button></div>
      <div id="vbox"></div>` : ''}
      <h3>Adjust</h3>
      <button id="fauto" style="width:100%">Auto-enhance</button>
      ${range('fbr', 'Brightness', -1, 1, 0.02, +(imgFilter(o, 'Brightness')?.brightness ?? 0))}
      ${range('fco', 'Contrast', -1, 1, 0.02, +(imgFilter(o, 'Contrast')?.contrast ?? 0))}
      ${range('fbl', 'Blur', 0, 1, 0.02, +(imgFilter(o, 'Blur')?.blur ?? 0))}
      <div class="row"><label for="fgr">Black and white</label><input type="checkbox" id="fgr" ${imgFilter(o, 'Grayscale') ? 'checked' : ''}></div>` : ''}
    <h3>Position on page</h3>
    <div class="grid3">
      <button data-al="left">Left</button><button data-al="hcenter">Centre</button><button data-al="right">Right</button>
      <button data-al="top">Top</button><button data-al="vcenter">Middle</button><button data-al="bottom">Bottom</button>
    </div>
    <h3>Layer</h3>
    <div class="grid2"><button data-ar="forward">Forward</button><button data-ar="backward">Backward</button><button data-ar="front">To front</button><button data-ar="back">To back</button></div>
    ${!multi ? `<div class="grid2" style="margin-top:6px"><button id="flipx">Flip horizontal</button><button id="flipy">Flip vertical</button></div>` : ''}
    <h3>Actions</h3>
    <div class="grid2">
      <button id="dup">Duplicate</button>
      ${!multi ? `<button id="lock" class="${locked ? 'on' : ''}">${locked ? 'Unlock' : 'Lock'}</button>` : ''}
      ${multi ? '<button id="grp">Group</button>' : ''}
      ${isGroup ? '<button id="ungrp">Ungroup</button>' : ''}
      <button id="del" class="danger">Delete</button>
    </div>`));

  const on = (id, ev, fn) => { const n = $('#' + id); if (n) n[ev] = fn; };
  on('fill', 'oninput', e => change(o, { fill: e.target.value }));
  on('stroke', 'oninput', e => change(o, { stroke: e.target.value, strokeWidth: o.strokeWidth || 4 }));
  on('sw', 'oninput', e => change(o, { strokeWidth: Math.max(0, +e.target.value), stroke: o.stroke || '#1d2433' }));
  on('rx', 'oninput', e => change(o, { rx: +e.target.value, ry: +e.target.value }));
  on('op', 'oninput', e => change(o, { opacity: +e.target.value }));
  on('ff', 'onchange', e => change(o, { fontFamily: e.target.value }));
  on('fs', 'oninput', e => +e.target.value > 0 && change(o, { fontSize: +e.target.value }));
  on('fb', 'onclick', () => { change(o, { fontWeight: $('#fb').classList.contains('on') ? 'normal' : 'bold' }); inspect(); });
  on('fi', 'onclick', () => { change(o, { fontStyle: o.fontStyle === 'italic' ? 'normal' : 'italic' }); inspect(); });
  on('fu', 'onclick', () => { change(o, { underline: !o.underline }); inspect(); });
  on('lh', 'oninput', e => +e.target.value > 0 && change(o, { lineHeight: +e.target.value }));
  on('cs', 'oninput', e => change(o, { charSpacing: +e.target.value }));
  $$('[data-ta]').forEach(b => b.onclick = () => { change(o, { textAlign: b.dataset.ta }); inspect(); });
  $$('[data-al]').forEach(b => b.onclick = () => alignToPage(b.dataset.al));
  $$('[data-ar]').forEach(b => b.onclick = () => arrange(b.dataset.ar));
  on('flipx', 'onclick', () => change(o, { flipX: !o.flipX }));
  on('flipy', 'onclick', () => change(o, { flipY: !o.flipY }));
  on('dup', 'onclick', duplicate);
  on('del', 'onclick', del);
  on('grp', 'onclick', group);
  on('ungrp', 'onclick', ungroup);
  on('lock', 'onclick', () => { setLock(o, !locked); canvas.requestRenderAll(); record(); inspect(); });
  on('rbg', 'onclick', () => removeBg(o, +$('#tol').value));
  on('framePhoto', 'onclick', () => $('#drop').click());
  if (isImg) {
    const apply = () => {
      const f = [];
      if (+$('#fbr').value) f.push(new filters.Brightness({ brightness: +$('#fbr').value }));
      if (+$('#fco').value) f.push(new filters.Contrast({ contrast: +$('#fco').value }));
      if (+$('#fbl').value) f.push(new filters.Blur({ blur: +$('#fbl').value }));
      if ($('#fgr').checked) f.push(new filters.Grayscale());
      o.filters = f; o.applyFilters(); canvas.requestRenderAll(); record();
    };
    ['fbr', 'fco', 'fbl'].forEach(id => on(id, 'oninput', apply));
    $$('#photoColors .swatch').forEach(b => b.onclick = () => { canvas.backgroundColor = b.title; canvas.requestRenderAll(); record(); });
    on('paletteToKit', 'onclick', () => {
      const added = palette.filter(c => !brand.colors.includes(c));
      brand.colors.push(...added); saveBrand(); renderBrand();
      toast(added.length ? `Added ${added.length} ${added.length === 1 ? 'colour' : 'colours'} to the brand kit` : 'These colours are already in the brand kit');
    });
    on('fauto', 'onclick', () => {
      const v = enhanceValues(smallPixels(o)), balanced = !v.brightness && !v.contrast;
      // a balanced photo with no Brightness or Contrast of the person's own is left untouched
      if (balanced && !imgFilter(o, 'Brightness') && !imgFilter(o, 'Contrast')) return toast('This photo already looks balanced');
      $('#fbr').value = v.brightness; $('#fco').value = v.contrast; apply();
      if (balanced) toast('This photo already looks balanced, so Brightness and Contrast are back to 0');
    });
    on('fgr', 'onchange', apply);
    if (native.vision) {
      $$('[data-up]').forEach(b => b.onclick = () => {
        const src = o._originalElement || o.getElement(), scale = +b.dataset.up;
        const e = upscaleEstimate(src.naturalWidth || src.width, src.naturalHeight || src.height, scale);
        if (!e) return toast('This image is already as big as it can be.');
        drawVision(`<p class="hint" id="vest">${e.label} on this phone. The result is ${e.outW} × ${e.outH} px.</p>
          <div class="grid2"><button id="vgo" class="primary">Start</button><button id="vno">Cancel</button></div>`);
        $('#vgo').onclick = () => runVision(o, { op: 'upscale', scale }, `Upscaling. ${e.label}.`, 'Image upscaled');
        $('#vno').onclick = () => drawVision();
      });
      visionKinds().then(kinds => {
        const box = $('#cutKinds');
        if (!box || active() !== o) return;
        box.replaceChildren(el(kinds.map(k => `<button data-cut="${k}" ${visionRun ? 'disabled' : ''}>${KINDS[k]}</button>`).join('')));
        $$('[data-cut]').forEach(b => b.onclick = () => runVision(o, { op: 'cutout', kind: b.dataset.cut }, 'Removing the background', 'Background removed'));
      });
      drawVision();
    }
  }
}
canvas.on('selection:created', inspect);
canvas.on('selection:updated', inspect);
canvas.on('selection:cleared', inspect);
canvas.on('object:modified', () => active() && inspect());

const isTyping = () => /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName) || !!active()?.isEditing;
document.addEventListener('keydown', e => {
  if (isTyping()) return;
  const mod = e.metaKey || e.ctrlKey, k = e.key.toLowerCase();
  if (mod && k === 'g') { e.preventDefault(); e.shiftKey ? ungroup() : group(); }
  else if (k === 'delete' || k === 'backspace') { e.preventDefault(); del(); }
  else if (k.startsWith('arrow') && active()) {
    e.preventDefault();
    const o = active(), step = e.shiftKey ? 10 : 1;
    if (k === 'arrowleft') o.left -= step;
    if (k === 'arrowright') o.left += step;
    if (k === 'arrowup') o.top -= step;
    if (k === 'arrowdown') o.top += step;
    o.setCoords(); canvas.requestRenderAll(); record();
  }
  else if (k === 'escape') { canvas.discardActiveObject(); canvas.requestRenderAll(); }
});

const download = (ext, data) => native.saveFile({ name: `${docName()}.${ext}`, ext, data });
const rgba = c => {
  if (typeof c !== 'string' || !c) return null;
  const [r, g, b, a] = new fabric.Color(c).getSource();
  return a > 0 ? [r / 255, g / 255, b / 255, a] : null;
};
const fontData = new Map();
const fontFile = src => {
  if (!fontData.has(src)) fontData.set(src, fetch(src).then(r => r.arrayBuffer()).then(bytes => ({ bytes, fk: fontkit.create(new Uint8Array(bytes)) })));
  return fontData.get(src);
};
async function pdfFont(o, doc, embedded) {
  // Urdu and Arabic need their letters joined, which one glyph per letter cannot do, so they go in the image layer
  if (!(o instanceof FabricText && Object.hasOwn(BUNDLED, o.fontFamily) && rgba(o.fill) && !(o.stroke && o.strokeWidth) && !o.shadow && !o.path
    && !o.clipPath && !o.backgroundColor && !o.textBackgroundColor && o.direction !== 'rtl' && !hasArabicScript(o.text) && o.isEmptyStyles()
    // pdf-lib writes these into the page as given, so a string from the file would become PDF commands
    && [o.fontSize, ...o.calcTransformMatrix()].every(Number.isFinite))) return null;
  const italic = o.fontStyle === 'italic' || o.fontStyle === 'oblique', face = pickFace(o.fontFamily, o.fontWeight, italic);
  const { bytes, fk } = await fontFile(face.src);
  if (![...o.text].every(c => c === '\n' || fk.hasGlyphForCodePoint(c.codePointAt(0)))) return null;
  if (!embedded.has(face.src)) embedded.set(face.src, doc.embedFont(bytes, { subset: true }));
  // Chromium fakes a missing italic with a 0.25 skew, so match it
  return { font: await embedded.get(face.src), slant: italic && !face.italic ? 0.25 : 0 };
}
// mirrors FabricText._renderTextCommon and _renderTextDecoration, so glyphs land where the canvas put them
function drawText(doc, page, o, { font, slant }) {
  const P = PDFLib, [r, g, b, a] = rgba(o.fill), size = o.fontSize, left = o._getLeftOffset();
  const ops = [P.pushGraphicsState(), P.concatTransformationMatrix(0.75, 0, 0, -0.75, 0, H * 0.75), P.concatTransformationMatrix(...o.calcTransformMatrix())];
  if (a * o.opacity < 1) ops.push(P.setGraphicsState(page.node.newExtGState('GS', doc.context.obj({ Type: 'ExtGState', ca: a * o.opacity }))));
  ops.push(P.setFillingRgbColor(r, g, b));
  const key = page.node.newFontDictionary(font.name, font.ref);
  let top = o._getTopOffset();
  o._textLines.forEach((line, i) => {
    const x = left + o._getLineLeftOffset(i), base = top + o.getHeightOfLineImpl(i) * (1 - o._fontSizeFraction), box = o.__charBounds[i];
    top += o.getHeightOfLine(i);
    if (!line.length) return;
    const tj = line.flatMap((ch, j) => j < line.length - 1
      ? [font.encodeText(ch), (font.widthOfTextAtSize(ch, size) - (box[j + 1].left - box[j].left)) * 1000 / size]
      : [font.encodeText(ch)]);
    ops.push(P.beginText(), P.setFontAndSize(key, size), P.setTextMatrix(1, 0, slant, -1, x + box[0].left, base),
      P.PDFOperator.of(P.PDFOperatorNames.ShowTextAdjusted, [doc.context.obj(tj)]), P.endText());
    const t = size * o.textDecorationThickness / 1000, w = box.reduce((sum, c) => sum + c.kernedWidth, 0) - o._getWidthOfCharSpacing();
    for (const [type, aligner] of [['underline', 0], ['linethrough', 0.5], ['overline', 1]]) {
      if (o[type]) ops.push(P.rectangle(x, base + o.offsets[type] * size - aligner * t, w, t), P.fill());
    }
  });
  ops.push(P.popGraphicsState());
  page.pushOperators(...ops);
}
async function pdfPage(doc, sc, scale, embedded) {
  const pw = W * 0.75, ph = H * 0.75, page = doc.addPage([pw, ph]), bg = rgba(sc.backgroundColor);
  if (bg) page.drawRectangle({ x: 0, y: 0, width: pw, height: ph, color: PDFLib.rgb(bg[0], bg[1], bg[2]), opacity: bg[3] });
  sc.backgroundColor = '';
  let run = [];
  const flush = async () => {
    if (!run.length) return;
    const png = await doc.embedPng(dataURLtoBytes(sc.toDataURL({ format: 'png', multiplier: scale, filter: o => run.includes(o) })));
    page.drawImage(png, { x: 0, y: 0, width: pw, height: ph });
    run = [];
  };
  for (const o of sc.getObjects()) {
    if (!o.visible) continue;
    const text = await pdfFont(o, doc, embedded);
    if (!text) { run.push(o); continue; }
    await flush();
    drawText(doc, page, o, text);
  }
  await flush();
}
async function exportAs(fmt, scale, all) {
  if (loading) return;
  canvas.discardActiveObject(); canvas.renderAll();
  if (fmt === 'pdf') {
    const doc = await PDFLib.PDFDocument.create(), embedded = new Map();
    doc.registerFontkit(fontkit);
    for (const p of pagesNow()) await withPage(p, sc => pdfPage(doc, sc, scale, embedded));
    return download('pdf', await doc.save());
  }
  const files = [];
  for (const p of all ? pagesNow() : [pagesNow()[cur]]) files.push(await withPage(p, sc => {
    if (fmt === 'svg') return sc.toSVG();
    if (fmt === 'png-t') sc.backgroundColor = '';
    return dataURLtoBytes(sc.toDataURL({ format: fmt === 'jpeg' ? 'jpeg' : 'png', quality: 0.92, multiplier: scale }));
  }));
  return download({ png: 'png', 'png-t': 'png', jpeg: 'jpg', svg: 'svg' }[fmt], files.length > 1 ? files : files[0]);
}
const menu = $('#exportMenu');
const allPagesShown = () => { $('#allPagesRow').hidden = $('#fmt').value === 'pdf' || pages.length < 2; };
$('#fmt').onchange = allPagesShown;
$('#exportBtn').onclick = () => { allPagesShown(); menu.classList.toggle('open'); $('#exportBtn').setAttribute('aria-expanded', menu.classList.contains('open')); };
document.addEventListener('click', e => { if (!menu.contains(e.target)) menu.classList.remove('open'); });
$('#download').onclick = async () => {
  menu.classList.remove('open');
  const all = !$('#allPagesRow').hidden && $('#allPages').checked;
  try {
    const saved = await exportAs($('#fmt').value, +$('#scale').value, all);
    if (saved) toast(COPY.downloaded(all, saved.split(/[\\/]/).pop()));
  } catch (e) { console.error(e); toast(COPY.downloadFailed, 5000); }
};

// on the desktop confirm() is Chromium's own sync dialog; the mobile shell swaps it for a
// bridged promise, so every caller can await
const discardOk = async () => undoStack.at(-1).s === savedSnap || (await confirm(`Discard unsaved changes to “${docName()}”?`));
async function save(as) {
  const snap = snapshot();
  const p = await native.saveFile({ name: docName() + '.json', ext: 'json', data: snap, filePath: as ? null : filePath });
  if (!p) return;
  filePath = p; savedSnap = snap;
  docChanged(snap); toast('Saved');
}
async function open() {
  if (loading) return;
  commit();
  if (!(await discardOk())) return;
  const r = await native.openDesign();
  if (!r) return;
  const before = undoStack.at(-1);
  try {
    const d = parseDoc(r.text);
    replaceMissingFonts(d);
    await load(d);
  } catch {
    await restore(before.s, before.page).catch(() => {});
    return toast(COPY.notADesign, 5000);
  }
  filePath = r.filePath; savedSnap = snapshot(); undoStack = [{ s: savedSnap, page: 0 }]; redoStack = [];
  docChanged(savedSnap); renderTemplates();
}
async function newDesign() {
  if (loading) return;
  commit();
  if (!(await discardOk())) return;
  await load({ W, H, pages: [{ objects: [], background: '#ffffff' }] });
  filePath = null; savedSnap = snapshot(); undoStack = [{ s: savedSnap, page: 0 }]; redoStack = [];
  docChanged(savedSnap);
}
const typingOr = (cmd, fn) => () => isTyping() ? document.execCommand(cmd) : fn();
const MENU = {
  new: newDesign, open, save: () => save(false), saveAs: () => save(true),
  export: () => { allPagesShown(); menu.classList.add('open'); $('#fmt').focus(); },
  undo: typingOr('undo', undo), redo: typingOr('redo', redo), duplicate: () => isTyping() || duplicate(),
  zoomIn: () => setZoom(zoom * 1.25), zoomOut: () => setZoom(zoom / 1.25), zoomFit: fit,
  // a tap adds or removes an item: Fabric treats any event property as the "extend selection" key
  selectMany: () => { selectMany = !selectMany; canvas.selection = selectMany; canvas.selectionKey = selectMany ? 'isTrusted' : 'shiftKey'; document.body.classList.toggle('many', selectMany); toast(COPY.selectMany(selectMany)); },
};
native.onMenu(cmd => MENU[cmd]?.());

// The open panel's rail tab is drawn on and pressed; touch.js calls this too when Done closes a sheet.
function markRail(isOn) {
  for (const b of document.querySelectorAll('nav.rail button[data-tab]')) {
    const on = !!isOn(b.dataset.tab);
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
  }
}
$$('nav.rail button[data-tab]').forEach(b => b.onclick = () => {
  markRail(t => t === b.dataset.tab);
  $$('.drawer section').forEach(p => p.classList.toggle('on', p.dataset.panel === b.dataset.tab));
});
$('#openMedia').onclick = () => native.media.openWindow();

(async () => {
  // fabric caches glyph widths per font, so nothing may measure text before the bundled fonts are in
  await loadFonts();
  renderBrand();
  const saved = await native.readAutosave();
  if (saved?.doc) {
    try {
      const d = parseDoc(saved.doc);
      replaceMissingFonts(d);
      await load(d); filePath = saved.filePath || null;
    } catch {
      const kept = await native.keepAutosave().catch(e => { console.error(e); return null; });
      await load({ W, H, pages: [{ objects: [], background: '#ffffff' }] });
      toast(kept ? COPY.sessionKept(kept) : COPY.sessionLost, kept ? 10000 : 5000);
    }
  }
  updateSize(); fit(); renderTemplates(); inspect(); renderPages();
  // not over a message the boot just showed (there is one toast); it comes next time
  if (PHONE && COPY.hint && !store.get('hint', false) && !$('#toast').classList.contains('show')) { store.set('hint', true); toast(COPY.hint, 7000); }
  undoStack = [{ s: snapshot(), page: cur }];
  savedSnap = saved?.dirty ? null : undoStack[0].s;
  docChanged(undoStack[0].s);
})();
// setZoom exports for touch.js: pinch zoom and pan stay in sync with app.js's zoom variable,
// the element size and the zoom label through the same function the buttons use
window.editor = { paletteOf, get selectMany() { return selectMany; }, canvas, MENU, removeBackground, resizePage, exportAs, applyTemplate, applyLayout, pickFace, TEMPLATES, setZoom, get size() { return [W, H]; }, get page() { return [cur, pages.length]; } };
