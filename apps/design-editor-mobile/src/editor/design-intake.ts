// A design file another app shares or opens with Design Editor. The native side has already copied the one file into
// the app's own folder (content:// from another app only, at most 30 MB, starting with "{"); this checks it really is a
// design, names it, and hands back an offer for the "Open this design?" screen. Nothing opens until the owner taps Open.

export interface DesignRead { uri: string; name: string; bytes: number; problem: string | null }
export interface DesignDeps {
  take(): Promise<DesignRead | null>;
  read(uri: string): Promise<string>;
  remove(uri: string): Promise<void>;
}
export type DesignOffer =
  | { kind: 'offer'; uri: string; title: string; bytes: number; pages: number }
  | { kind: 'refused'; note: string };

export const DESIGN_MAX_BYTES = 30 * 1024 * 1024;
export const NOT_A_DESIGN = "That file isn't a design from Design Editor. Share a design you saved in Design Editor.";

const PROBLEMS: Record<string, string> = {
  blocked: 'Design Editor can only open a design another app sends as a file. Save it to your phone first, then open it from Files.',
  too_big: "That design is bigger than 30 MB, so it can't be opened here.",
  no_space: "There isn't enough free space on this phone to open that design. Free some space, then share it again.",
  not_design: NOT_A_DESIGN,
  unreadable: "Couldn't read that file. Share it again.",
};
export const problemNote = (problem: string) => PROBLEMS[problem] ?? PROBLEMS.unreadable;

// The same shape the editor page's parseDoc accepts: v2 { W, H, pages: [...] } or v1 { W, H, canvas }.
// The page checks it again when it opens, so this only keeps obvious non-designs off the Open screen.
export function designPages(text: string): number | null {
  let d: unknown;
  try { d = JSON.parse(text); } catch { return null; }
  if (!d || typeof d !== 'object' || Array.isArray(d)) return null;
  const doc = d as { W?: unknown; H?: unknown; pages?: unknown; canvas?: unknown };
  const list = Array.isArray(doc.pages) ? doc.pages : doc.canvas && typeof doc.canvas === 'object' ? [doc.canvas] : null;
  // The page's own limit: a side from 1 to 8000 px.
  const size = (v: unknown) => typeof v === 'number' && v >= 1 && v <= 8000;
  if (!size(doc.W) || !size(doc.H) || !list || !list.length || !list.every(p => p && typeof p === 'object' && !Array.isArray(p))) return null;
  return list.length;
}

// The file's own name without .json, with no folders, control, direction or line characters or half an emoji, at most 80 characters.
// A right-to-left override would show "Poster\u202Enosj.exe" as "Posterexe.json" here and in the saved file's name.
// Joiners stay: Urdu words and emoji need them.
export function designName(name: string): string {
  const base = (name.split(/[\\/]/).pop() ?? '').replace(/\.json$/i, '');
  const clean = Array.from(base.replace(/[\u0000-\u001f\u007f-\u009f\u061c\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069\u2028\u2029\ufeff\p{Cs}]/gu, '').trim()).slice(0, 80).join('').trim();
  return clean || 'Shared design';
}

export async function receiveDesign(deps: DesignDeps): Promise<DesignOffer | null> {
  const read = await deps.take();
  if (!read) return null;
  if (read.problem || !read.uri) {
    if (read.uri) await deps.remove(read.uri).catch(() => undefined);
    return { kind: 'refused', note: problemNote(read.problem ?? 'unreadable') };
  }
  if (read.bytes > DESIGN_MAX_BYTES) {
    await deps.remove(read.uri).catch(() => undefined);
    return { kind: 'refused', note: problemNote('too_big') };
  }
  let pages: number | null = null;
  try { pages = designPages(await deps.read(read.uri)); } catch { pages = null; }
  if (pages == null) {
    await deps.remove(read.uri).catch(() => undefined);
    return { kind: 'refused', note: NOT_A_DESIGN };
  }
  return { kind: 'offer', uri: read.uri, title: designName(read.name), bytes: read.bytes, pages };
}

// Only the copy DesignIntake made may be opened or deleted from the Open screen's parameters.
export const isDesignCopy = (uri: string, filesDir: string) =>
  uri.startsWith(`${filesDir}shared-design/`) && /^[0-9]+\.json$/.test(uri.slice(`${filesDir}shared-design/`.length));
