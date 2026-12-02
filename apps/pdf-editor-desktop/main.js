import { app, BrowserWindow, session } from 'electron';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Electron grants any permission a page asks for (camera, microphone, location, notifications, handing a link
// to another app) unless a handler says no. The editor needs none of them; full screen stays.
const allowed = permission => permission === 'fullscreen';

app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler((_contents, permission, callback) => callback(allowed(permission)));
  session.defaultSession.setPermissionCheckHandler((_contents, permission) => allowed(permission));
  const win = new BrowserWindow({
    width: 1280, height: 900, title: 'PDF Editor',
    // a PDF is untrusted input: the page has no Node and no preload, and these stay set whatever Electron's defaults become
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  // a missed drop or stray link would navigate away and lose unsaved edits
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  // the editor UI lives in the shared engine package: still plain file://
  const page = fileURLToPath(new URL('../../packages/pdf-editor-engine/desktop.html', import.meta.url));
  win.loadURL(pathToFileURL(page).href);
});
app.on('window-all-closed', () => app.quit());
