// Wave 27 (ux-audit D4): personal templates. The TEMPLATES block of app.js is evaluated as written, with stand-in shapes,
// so these checks see the same objects the editor builds.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const { ARABIC_FONT, hasArabicScript } = require('../rtl.js');
const app = fs.readFileSync(path.join(import.meta.dirname, '../app.js'), 'utf8');
const block = app.slice(app.indexOf('const TEMPLATES = ['), app.indexOf('async function applyTemplate(t)'));
const PHOTO_FRAME = /const PHOTO_FRAME = '([^']+)'/.exec(app)?.[1];
const SANS = /const SANS = '([^']+)'/.exec(app)[1];
const bundled = app.slice(app.indexOf('const BUNDLED = {'), app.indexOf('const FACES'));
const FONTS = new Set([SANS, ARABIC_FONT, ...[...bundled.matchAll(/^\s+'?([A-Z][\w ]+?)'?: '/gm)].map((m) => m[1])]);

function build(W, H) {
  const shape = (type) => class { constructor(a, b) { Object.assign(this, { type }, typeof a === 'string' ? { text: a, ...b } : Array.isArray(a) ? { points: a, ...b } : a); } };
  const make = new Function('Circle', 'Rect', 'Textbox', 'Polygon', 'Line', 'W', 'H', 's', 'SANS', 'ARABIC_FONT', 'starPoints', 'PHOTO_FRAME', `${block}\nreturn TEMPLATES;`);
  const T = make(shape('circle'), shape('rect'), shape('text'), shape('polygon'), shape('line'), W, H, () => Math.min(W, H) / 1080, SANS, ARABIC_FONT, (r) => [{ x: 0, y: -r }], PHOTO_FRAME);
  return T.map((t) => ({ ...t, objects: t.items() }));
}

test('five personal templates replace the shop ones', () => {
  const t = build(1080, 1080);
  assert.deepEqual(t.map((x) => x.name), ['For sale', 'Thank you', 'Invitation', 'Eid Mubarak', 'Birthday']);
  assert.doesNotMatch(block, /Steve Jobs|Summer sale|Studio open night|everyday bag/);
});

test('the first three keep the object counts and fonts the Mac app e2e relies on', () => {
  const t = build(1080, 1080);
  assert.deepEqual(t.slice(0, 3).map((x) => x.objects.length), [5, 3, 5]);
  assert.ok(t[0].objects.some((o) => o.fontFamily === 'Jost' && o.fontWeight === 'bold'), 'a Jost Bold line on the first');
  const fonts = new Set(t.slice(0, 3).flatMap((x) => x.objects.map((o) => o.fontFamily).filter(Boolean)));
  for (const f of ['Jost', SANS, 'Playfair Display', 'Dancing Script']) assert.ok(fonts.has(f), f);
});

test('every text uses a font the app bundles, and the Urdu line is Arabic script, right to left, in Noto Naskh', () => {
  for (const f of ['Jost', 'Playfair Display', 'Dancing Script', SANS, ARABIC_FONT]) assert.ok(FONTS.has(f), `bundled: ${f}`);
  for (const t of build(1080, 1080)) for (const o of t.objects) if (o.type === 'text') assert.ok(FONTS.has(o.fontFamily), `${t.name}: ${o.fontFamily}`);
  const eid = build(1080, 1080).find((t) => t.name === 'Eid Mubarak');
  const urdu = eid.objects.filter((o) => o.type === 'text' && hasArabicScript(o.text));
  assert.equal(urdu.length, 1);
  assert.deepEqual([urdu[0].fontFamily, urdu[0].direction], [ARABIC_FONT, 'rtl']);
  assert.ok(eid.objects.some((o) => o.text === 'Eid Mubarak'), 'and the English line');
});

test('For sale has a frame for the photo that no words cover, on every page shape', () => {
  assert.ok(PHOTO_FRAME);
  for (const [W, H] of [[1080, 1080], [1080, 1920], [1920, 1080]]) {
    const { objects } = build(W, H)[0];
    const frames = objects.filter((o) => o.name === PHOTO_FRAME);
    assert.equal(frames.length, 1);
    const [f] = frames;
    assert.ok(f.width >= W * 0.6 && f.height >= H * 0.35, 'big enough to show the thing for sale');
    for (const o of objects) if (o.type === 'text') {
      const lines = 1.2 * o.fontSize / 2; // half a line's height; every line here is one line long
      assert.ok(o.top + lines <= f.top - f.height / 2 || o.top - lines >= f.top + f.height / 2, `${o.text} on ${W}x${H}`);
    }
  }
});

test('the first photo goes whole into an empty frame; without one, or once it is taken, a photo lands in the middle', async () => {
  const src = app.slice(app.indexOf('function place(obj)'), app.indexOf('function starPoints')) + app.slice(app.indexOf('async function addImage(url)'), app.indexOf('function readFiles(files)'));
  class FabricImage {
    constructor(w, h) { Object.assign(this, { width: w, height: h }); }
    static async fromURL(url) { return new FabricImage(...url.split('x').map(Number)); }
    set(o) { Object.assign(this, o); }
    getCenterPoint() { return { x: this.left, y: this.top }; }
    setCoords() {}
  }
  const objects = [];
  const canvas = { getObjects: () => objects, add: (o) => objects.push(o), setActiveObject() {}, requestRenderAll() {} };
  const add = new Function('FabricImage', 'canvas', 'W', 'H', 'PHOTO_FRAME', `${src}\nreturn addImage;`)(FabricImage, canvas, 1000, 1000, PHOTO_FRAME);
  await add('2000x1000');
  assert.deepEqual([objects[0].left, objects[0].top, objects[0].scaleX], [500, 500, 0.3]);
  objects.length = 0;
  const frame = { name: PHOTO_FRAME, angle: 5, stroke: '#ffd43b', strokeWidth: 4, strokeDashArray: [16, 12], set(o) { Object.assign(this, o); }, getScaledWidth: () => 800, getScaledHeight: () => 400, getCenterPoint: () => ({ x: 500, y: 300 }), containsPoint: (p) => Math.abs(p.x - 500) <= 400 && Math.abs(p.y - 300) <= 200 };
  objects.push(frame);
  await add('100x100');
  const photo = objects[1];
  assert.deepEqual([photo.left, photo.top, photo.angle, photo.scaleX, photo.scaleY], [500, 300, 5, 4, 4], 'as big as fits, not stretched or cut');
  assert.deepEqual([frame.strokeWidth, frame.strokeDashArray], [0, null], 'the dashes that say "photo goes here" are gone, on the page and in what is saved');
  await add('2000x1000');
  assert.deepEqual([objects[2].left, objects[2].top, objects[2].scaleX], [500, 500, 0.3]);
});

test('placeholder words the owner edits, in sentence case', () => {
  const texts = build(1080, 1080).flatMap((t) => t.objects.filter((o) => o.type === 'text').map((o) => o.text));
  for (const p of ['Your name', 'Item name', 'Name', 'Your address']) assert.ok(texts.some((x) => x.includes(p)), p);
  for (const x of texts) assert.ok(!(x === x.toUpperCase() && /[A-Z]{3}/.test(x)), `no all-caps line: ${x}`);
});

test('every object sits on the page, square or story size', () => {
  for (const [W, H] of [[1080, 1080], [1080, 1920], [1920, 1080]]) {
    for (const t of build(W, H)) {
      for (const o of t.objects) {
        assert.ok(o.left >= 0 && o.left <= W && o.top >= 0 && o.top <= H, `${t.name} ${o.type} at ${o.left},${o.top} on ${W}x${H}`);
        if (o.width !== undefined && o.type === 'text') assert.ok(o.width <= W, `${t.name} text wider than the page`);
      }
    }
  }
});
