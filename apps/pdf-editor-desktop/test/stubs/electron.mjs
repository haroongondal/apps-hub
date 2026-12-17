// As much of Electron's main-process API as main.js touches; tests read what it set through `fake`.
export const fake = { windows: [], permissionRequest: null, permissionCheck: null };
export const app = { whenReady: () => Promise.resolve(), on() {} };
export class BrowserWindow {
  constructor(options) {
    this.options = options;
    this.webContents = {
      handlers: {},
      on: (e, fn) => { this.webContents.handlers[e] = fn; },
      setWindowOpenHandler: fn => { this.webContents.windowOpen = fn; },
    };
    fake.windows.push(this);
  }
  loadURL(url) { this.loaded = url; }
}
export const session = {
  defaultSession: {
    setPermissionRequestHandler: fn => { fake.permissionRequest = fn; },
    setPermissionCheckHandler: fn => { fake.permissionCheck = fn; },
  },
};
