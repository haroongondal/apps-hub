// Always-on faces for Halo (phone only): the live parts, the file Halo gets, and that the Mac page stays without them.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const { LIVE_PARTS, FACE_FONTS, FACE_MAX_PARTS, liveKind, livePart, faceFile, litShare, litText } = require('../live-parts.js');
const read = f => fs.readFileSync(new URL(f, import.meta.url), 'utf8');
const { limits, example } = JSON.parse(read('../../app-link-contract/fixtures/face-file.json'));

test('a design becomes exactly the file in the contract', () => {
  const file = faceFile({
    name: 'Made-up face', W: 1080, H: 2400, picture: example.picture,
    parts: [
      { kind: 'time', x: 540, y: 720, w: 972, size: 259.2, align: 'center', font: 'Jost', weight: 700, rgba: [1, 1, 1, 1], opacity: 1 },
      { kind: 'date', x: 108, y: 864, w: 864, size: 59.4, align: 'left', font: 'Atkinson Hyperlegible Next', weight: 400, rgba: [200 / 255, 204 / 255, 208 / 255, 1], opacity: 0.5 },
      { kind: 'battery', x: 972, y: 984, w: 432, size: 54, align: 'right', font: 'Playfair Display', weight: 400, rgba: [242 / 255, 201 / 255, 76 / 255, 1], opacity: 1 },
      { kind: 'icons', x: 540, y: 1488, w: 756, size: 81 },
    ],
  });
  assert.deepEqual(file, example);
});

test('what Halo cannot draw is written as the nearest thing it can', () => {
  const one = (p, name = 'x') => faceFile({ name, W: 1000, H: 2000, picture: '', parts: [{ kind: 'time', x: 500, y: 500, w: 500, size: 100, align: 'center', font: 'Jost', weight: 400, rgba: [1, 1, 1, 1], opacity: 1, ...p }] });
  assert.equal(one({ font: 'Noto Naskh Arabic' }).parts[0].font, limits.fonts[0]);
  assert.deepEqual([400, 500, 600, 800].map(weight => one({ weight }).parts[0].weight), [400, 400, 700, 700]);
  assert.equal(one({ align: 'justify' }).parts[0].align, 'center');
  assert.equal(one({ rgba: null }).parts[0].colour, '#FFFFFF');
  assert.deepEqual([one({ x: -50 }).parts[0].x, one({ y: 9999 }).parts[0].y, one({ size: 1 }).parts[0].size, one({ w: 1 }).parts[0].w], [0, 1, limits.minSize, limits.minWidth]);
  assert.equal(one({}, 'n'.repeat(39) + '😀').name, 'n'.repeat(39));
});

test('the limits are the contract ones', () => {
  assert.deepEqual([FACE_FONTS, FACE_MAX_PARTS], [limits.fonts, limits.parts]);
  const many = faceFile({ name: 'x', W: 100, H: 100, picture: '', parts: Array.from({ length: 12 }, () => ({ kind: 'icons', x: 1, y: 1, w: 50, size: 10 })) });
  assert.equal(many.parts.length, limits.parts);
});

test('there are four live parts, each on the page, in a font Halo has, in words that never wrap', () => {
  assert.deepEqual(Object.keys(LIVE_PARTS), ['time', 'date', 'battery', 'icons']);
  for (const [W, H] of [[1080, 2400], [1440, 3200], [1080, 1080]]) {
    for (const kind of Object.keys(LIVE_PARTS)) {
      const o = livePart(kind, W, H);
      assert.equal(liveKind(o.name), kind);
      assert.equal(o.lockRotation, true, 'Halo draws every part upright');
      assert.ok(o.left - o.width / 2 >= 0 && o.left + o.width / 2 <= W && o.top > 0 && o.top < H * 0.85, `${kind} on ${W}x${H}`);
      if (kind === 'icons') continue;
      assert.ok(FACE_FONTS.includes(o.fontFamily), kind);
      assert.doesNotMatch(o.text, /[ \t\r\n]/, 'a plain space would let the sample wrap; Halo draws one line');
    }
  }
});

test('the words name the tab as Halo does', () => {
  const tab = /key: 'aod', label: '([^']+)'/.exec(read('../../../apps/halo/App.tsx'))[1];
  assert.match(read('../live-parts.js'), new RegExp(`added: 'Added to Halo\\. You’ll find it there under ${tab}, Themes\\.'`));
});

test('only the live: names are live parts', () => {
  for (const n of [undefined, null, '', 'photo frame', 'live:', 'live:weather', 'time', 'live:toString']) assert.equal(liveKind(n), null, String(n));
});

test('the lit share counts pixels that glow, not black or nearly black ones', () => {
  const px = colours => Uint8ClampedArray.from(colours.flat());
  assert.equal(litShare(px([[0, 0, 0, 255], [0, 0, 0, 0], [255, 255, 255, 0], [12, 12, 12, 255]])), 0);
  assert.equal(litShare(px([[255, 255, 255, 255], [0, 0, 200, 255], [0, 0, 0, 255], [0, 0, 0, 255]])), 0.5);
  assert.equal(litShare(new Uint8ClampedArray(0)), 0);
  assert.deepEqual([litText(0.082), litText(0.15)], ['Lit: 8% of the screen', 'Lit: 15% of the screen']);
  assert.equal(litText(0.22), 'Lit: 22% of the screen. Under 15% is better for the battery.');
  assert.match(litText(0.151), /^Lit: 16%/, 'never says 15% and warns about it');
});

test('the phone page has the parts, the Mac page does not', () => {
  const [phone, mac] = [read('../mobile.html'), read('../desktop.html')];
  for (const id of ['liveParts', 'faceBar', 'faceLit', 'faceSend']) {
    assert.match(phone, new RegExp(`id="${id}"`), id);
    assert.doesNotMatch(mac, new RegExp(id), id);
  }
  assert.doesNotMatch(mac, /live-parts\.js|Halo/);
  assert.doesNotMatch(read('../app.js'), /liveKind|livePart|faceFile|Halo/, 'the shared page script stays without them');
  const order = [...phone.matchAll(/<script src="([^"]+)">/g)].map(m => m[1]);
  assert.ok(order.indexOf('live-parts.js') > order.indexOf('app.js'));
  assert.match(read('../build.mjs'), /'app\.js', 'live-parts\.js', 'touch\.js'\]/);
});
