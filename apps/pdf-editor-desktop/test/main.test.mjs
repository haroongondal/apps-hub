// main.js with Electron faked (stubs/): what the editor page may load, open and ask for.
import { register } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';

register('./stubs/hooks.mjs', import.meta.url);
const { fake } = await import('./stubs/electron.mjs');
await import('../main.js');
await new Promise(r => setImmediate(r)); // app.whenReady
const [win] = fake.windows;

test('the page runs sandboxed, isolated and without Node, from the engine on file://', () => {
  const prefs = win.options.webPreferences ?? {};
  assert.equal(prefs.contextIsolation, true);
  assert.equal(prefs.nodeIntegration, false);
  assert.equal(prefs.sandbox, true);
  assert.equal(prefs.preload, undefined);
  assert.match(win.loaded, /^file:\/\/.*\/packages\/pdf-editor-engine\/desktop\.html$/);
});

test('the window refuses navigation and new windows', () => {
  let prevented = false;
  win.webContents.handlers['will-navigate']({ preventDefault: () => { prevented = true; } }, 'file:///tmp/dropped.pdf');
  assert.equal(prevented, true);
  assert.deepEqual(win.webContents.windowOpen({ url: 'https://example.com/' }), { action: 'deny' });
});

// Electron grants every permission a page asks for unless a handler says no.
test('the page gets full screen and no other permission', () => {
  assert.ok(fake.permissionRequest && fake.permissionCheck, 'handlers are set');
  const asked = permission => { let answer; fake.permissionRequest(null, permission, a => { answer = a; }, {}); return answer; };
  assert.equal(asked('fullscreen'), true);
  assert.equal(fake.permissionCheck(null, 'fullscreen'), true);
  for (const p of ['media', 'geolocation', 'notifications', 'openExternal', 'clipboard-read', 'clipboard-sanitized-write', 'unknown']) {
    assert.equal(asked(p), false, p);
    assert.equal(fake.permissionCheck(null, p), false, p);
  }
});
