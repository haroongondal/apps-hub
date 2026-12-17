// main.js and media.js windows, with Electron faked (stubs/): what a page may load, open and ask for.
import { register } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';

register('./stubs/hooks.mjs', import.meta.url);
const { fake } = await import('./stubs/electron.mjs');
await import('../main.js');
const { openMediaWindow } = await import('../media.js');
await new Promise(r => setImmediate(r)); // app.whenReady
openMediaWindow();

test('both windows run their page sandboxed, isolated and without Node', () => {
  assert.equal(fake.windows.length, 2);
  for (const win of fake.windows) {
    const prefs = win.options.webPreferences;
    assert.equal(prefs.contextIsolation, true);
    assert.equal(prefs.nodeIntegration, false);
    assert.equal(prefs.sandbox, true);
    assert.match(prefs.preload, /preload\.cjs$/);
  }
});

test('both windows refuse navigation and new windows', () => {
  for (const win of fake.windows) {
    let prevented = false;
    win.webContents.handlers['will-navigate']({ preventDefault: () => { prevented = true; } }, 'https://example.com/');
    assert.equal(prevented, true);
    assert.deepEqual(win.webContents.windowOpen({ url: 'https://example.com/' }), { action: 'deny' });
  }
});

// Electron grants every permission a page asks for unless a handler says no.
test('a page gets full screen and clipboard writes, and no other permission', () => {
  assert.ok(fake.permissionRequest && fake.permissionCheck, 'handlers are set');
  const asked = permission => { let answer; fake.permissionRequest(null, permission, a => { answer = a; }, {}); return answer; };
  for (const p of ['fullscreen', 'clipboard-sanitized-write']) {
    assert.equal(asked(p), true, p);
    assert.equal(fake.permissionCheck(null, p), true, p);
  }
  for (const p of ['media', 'geolocation', 'notifications', 'openExternal', 'clipboard-read', 'midiSysex', 'pointerLock', 'hid', 'serial', 'unknown']) {
    assert.equal(asked(p), false, p);
    assert.equal(fake.permissionCheck(null, p), false, p);
  }
});
