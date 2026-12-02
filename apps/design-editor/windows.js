// What every Design Editor window gets. The page runs sandboxed and isolated with no Node, so it reaches the
// main process only through preload.cjs. Electron grants any permission a page asks for (camera, microphone,
// location, notifications, handing a link to another app) unless a handler says no, so only full screen (the
// media player's button) and clipboard writes are allowed.
import path from 'node:path';

export const ALLOWED_PERMISSIONS = new Set(['fullscreen', 'clipboard-sanitized-write']);

export const webPreferences = () => ({
  preload: path.join(import.meta.dirname, 'preload.cjs'),
  contextIsolation: true,
  nodeIntegration: false,
  sandbox: true,
});

export function denyPermissions(session) {
  session.setPermissionRequestHandler((_contents, permission, callback) => callback(ALLOWED_PERMISSIONS.has(permission)));
  session.setPermissionCheckHandler((_contents, permission) => ALLOWED_PERMISSIONS.has(permission));
}
