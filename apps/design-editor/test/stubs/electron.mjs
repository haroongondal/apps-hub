// A fake of the Electron main-process API, only as much as main.js and media.js touch.
// Tests read and steer it through `fake`.
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

export const fake = {
  handlers: new Map(),        // ipcMain.handle channel -> fn
  listeners: new Map(),       // ipcMain.on channel -> fn
  windows: [],                // every BrowserWindow made, newest last
  permissionRequest: null,    // session.defaultSession.setPermissionRequestHandler
  permissionCheck: null,      // session.defaultSession.setPermissionCheckHandler
  openDialog: async () => ({ canceled: true, filePaths: [] }),
  saveDialog: async () => ({ canceled: true }),
  userData: fs.mkdtempSync(path.join(os.tmpdir(), 'de-userdata-')),
  invoke: (channel, ...args) => fake.handlers.get(channel)({ sender: null }, ...args),
};

const ready = Promise.resolve();
export const app = {
  whenReady: () => ready,
  on() {},
  quit() {},
  setPath(name, p) { if (name === 'userData') fake.userData = p; },
  getPath: name => (name === 'temp' ? os.tmpdir() : fake.userData),
};
export class BrowserWindow {
  constructor(options) {
    this.options = options;
    this.events = {};
    this.webContents = {
      handlers: {},
      on: (e, fn) => { this.webContents.handlers[e] = fn; },
      setWindowOpenHandler: fn => { this.webContents.windowOpen = fn; },
      send() {},
    };
    fake.windows.push(this);
  }
  static getFocusedWindow() { return null; }
  on(e, fn) { this.events[e] = fn; }
  loadFile(f) { this.loaded = f; }
  loadURL(u) { this.loaded = u; }
  focus() {}
  setTitle() {}
  setDocumentEdited() {}
  setRepresentedFilename() {}
}
export const ipcMain = {
  handle: (channel, fn) => fake.handlers.set(channel, fn),
  on: (channel, fn) => fake.listeners.set(channel, fn),
};
export const dialog = {
  showOpenDialog: (...a) => fake.openDialog(a.at(-1)),
  showSaveDialog: (...a) => fake.saveDialog(a.at(-1)),
  showMessageBox: async () => ({ response: 1 }),
  showMessageBoxSync: () => 1,
};
export const Menu = { buildFromTemplate: t => t, setApplicationMenu() {} };
export const net = { fetch: async () => { throw new Error('no network in tests'); } };
export const safeStorage = {
  isEncryptionAvailable: () => true,
  encryptString: s => Buffer.from('enc:' + s),
  decryptString: b => { const s = b.toString(); if (!s.startsWith('enc:')) throw new Error('not sealed'); return s.slice(4); },
};
export const session = {
  defaultSession: {
    setPermissionRequestHandler: fn => { fake.permissionRequest = fn; },
    setPermissionCheckHandler: fn => { fake.permissionCheck = fn; },
  },
};
export const powerSaveBlocker = { start: () => 1, stop() {} };
export const protocol = { registerSchemesAsPrivileged() {}, handle() {} };
export const shell = { showItemInFolder() {}, openPath: async () => '', openExternal: async () => {} };
