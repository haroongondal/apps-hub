// Share after Save: the bar the editor shows under the page after a design or an image is saved. Share sends that one
// file through Android's share sheet (DesignMedia.shareSaved, read grant for that file only); nothing is sent before the tap.

export interface SavedFile { path: string; ext: string }

const KIND: Record<string, string> = { json: 'Design', png: 'Picture', jpg: 'Picture', jpeg: 'Picture', pdf: 'PDF', svg: 'Drawing' };

// "Picture saved: Poster.png", with the file name only (never the folder)
export function savedLabel(saved: SavedFile): string {
  const name = saved.path.split(/[\\/]/).pop() || 'your file';
  return `${KIND[saved.ext.toLowerCase()] ?? 'File'} saved: ${name}`;
}

// what the page asked to save, and the path the phone saved it under; null when nothing was saved
export function savedFrom(ext: unknown, path: unknown): SavedFile | null {
  return typeof ext === 'string' && typeof path === 'string' && path ? { path, ext } : null;
}

export const SHARE_BAR_MS = 30_000;
