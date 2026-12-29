import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// Loads the phone shell (shell-mobile.js) with a fake WebView bridge that answers every saveFile with the
// path the phone would save under, and records what crossed the bridge.
function shell() {
  const posts = [], toasts = [];
  const toastEl = { classList: { add() {}, remove() {} }, set textContent(t) { toasts.push(t); } };
  const window = {
    FontFace: function () {},
    fetch: () => Promise.reject(new Error('offline')),
    confirm: () => true,
    ReactNativeWebView: {
      postMessage(m) {
        const msg = JSON.parse(m);
        posts.push(msg);
        if (msg.type === 'sendFace') setTimeout(() => window.__editorCommand('reply', { reqId: msg.reqId, ok: true, value: 'added' }));
        if (msg.type === 'saveFile') setTimeout(() => window.__editorCommand('reply', { reqId: msg.reqId, ok: true, value: `Pictures/Design Editor/${msg.name}` }));
      },
    },
  };
  const document = { body: { classList: { toggle() {} } }, querySelector: () => toastEl, querySelectorAll: () => [] };
  const context = vm.createContext({ window, document, btoa, atob, setTimeout, clearTimeout, Promise, Uint8Array, Blob, Map, Error, String, JSON });
  vm.runInContext(fs.readFileSync(new URL('../shell-mobile.js', import.meta.url), 'utf8'), context);
  return { native: window.native, posts, saves: () => posts.filter(p => p.type === 'saveFile'), toasts };
}

const png = n => Uint8Array.from([137, 80, 78, 71, n]);

test('one image crosses as base64 under its own name', async () => {
  const s = shell();
  assert.equal(await s.native.saveFile({ name: 'Poster.png', ext: 'png', data: png(1) }), 'Pictures/Design Editor/Poster.png');
  assert.deepEqual(s.saves().map(m => [m.name, m.base64, m.text]), [['Poster.png', Buffer.from(png(1)).toString('base64'), null]]);
});

test('All pages saves each page as its own image, numbered, never as text', async () => {
  const s = shell();
  const first = await s.native.saveFile({ name: 'Poster.png', ext: 'png', data: [png(1), png(2), png(3)] });
  assert.deepEqual(s.saves().map(m => [m.name, m.ext, m.base64, m.text]), [1, 2, 3].map(n =>
    [`Poster-${n}.png`, 'png', Buffer.from(png(n)).toString('base64'), null]));
  assert.equal(first, 'Pictures/Design Editor/Poster-1.png');
});

test('All pages with one page too big saves nothing and says so', async () => {
  const s = shell();
  const big = new Uint8Array(30_000_001);
  assert.equal(await s.native.saveFile({ name: 'Poster.jpg', ext: 'jpg', data: [png(1), big] }), null);
  assert.deepEqual(s.saves(), []);
  assert.match(s.toasts.at(-1), /too big/);
});

test('a design still crosses as text', async () => {
  const s = shell();
  await s.native.saveFile({ name: 'Poster.json', ext: 'json', data: '{"W":1}' });
  assert.deepEqual(s.saves().map(m => [m.base64, m.text]), [[null, '{"W":1}']]);
});

test('a face for Halo crosses as text and comes back with what happened to it', async () => {
  const s = shell();
  assert.equal(await s.native.sendFace('{"kind":"halo-face"}'), 'added');
  assert.deepEqual(s.posts.filter(p => p.type === 'sendFace').map(p => p.text), ['{"kind":"halo-face"}']);
});
