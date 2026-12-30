// Which photos a reel may use and how good each one is for it (docs/design-editor/reel-redesign.md, section 4).
// Everything here runs on the phone over numbers the phone measured; nothing is sent anywhere.

// A face box in the photo, as shares of its displayed width and height (0..1, top-left origin).
export interface Box { x: number; y: number; w: number; h: number }

// Pixel signals from a 256 px thumbnail (design-media core/ReelSignals.kt).
export interface PixelSignals {
  paper: number; // share of near-white, unsaturated pixels (a page or a receipt)
  colour: number; // Hasler-Susstrunk colourfulness (0 grey, about 15 dull, over 30 lively)
  edges: number; // share of strong edges
  rhythm: number; // 0..1: how strongly the row brightness repeats like lines of text
  flat: number; // share of pixels in the 8 most common 4-bit colours (screens, memes, stickers)
}

// CLIP zero-shot kinds from the photo's stored vector (design-media core/ReelPrompts.kt): probabilities that sum to 1 over all prompts.
export interface KindScores { document: number; screen: number; graphic: number; people: number; place: number; event: number }

// What Clean up says about the photo (core/ReelQuality.kt).
export interface CleanupVerdict { blurry: boolean; dark: boolean; group: string | null; best: boolean }

export interface ReelCandidate {
  uri: string;
  takenAt: number;
  width: number; // displayed size (EXIF orientation applied)
  height: number;
  mime: string;
  folder: string; // MediaStore RELATIVE_PATH, such as "DCIM/Camera/"
  camera: boolean; // EXIF Make or Model present (a camera original)
  screenSized: boolean; // the size of a phone screen, either way round
  sharpness?: number | null; // Laplacian variance (Clean up's measure); null when not measured
  pixels?: PixelSignals | null;
  kinds?: KindScores | null; // null without the photo search tool
  relevance?: number | null; // cosine to the query words, null when the query has none
  verdict?: CleanupVerdict | null;
  vec?: Int8Array | null; // the CLIP vector, for "not too alike" and "photos like this one"
  faces?: Box[] | null; // null until faces were looked for
  area?: Box | null; // the picture without the black bars baked in around it; null when there are none
}

export type LeftOutReason =
  | 'screenshot' | 'document' | 'graphic' | 'small' | 'blurry' | 'dark' | 'repeat' | 'own' | 'never-folder' | 'never-kind' | 'like-this';

// Plain words for each reason, shown under a left-out photo.
export const REASON_TEXT: Record<LeftOutReason, string> = {
  screenshot: 'Screenshot.',
  document: 'Looks like a receipt or document.',
  graphic: 'Looks like a meme, sticker or graphic.',
  small: 'Too small for a video.',
  blurry: 'Blurry.',
  dark: 'Too dark or too bright.',
  repeat: 'A repeat of another photo.',
  own: 'Made by Design Editor.',
  'never-folder': 'From a folder you never pick.',
  'never-kind': 'A kind of photo you never pick.',
  'like-this': 'Looks like a photo you never pick.',
};

// One and several of each reason, for the lines that count them. The owner's own rules share one entry, so they are counted together.
const NEVER: [string, string] = ['you never pick', 'you never pick'];
export const REASON_COUNTED: Record<LeftOutReason, [string, string]> = {
  screenshot: ['screenshot', 'screenshots'],
  document: ['receipt or document', 'receipts or documents'],
  graphic: ['meme or graphic', 'memes or graphics'],
  own: ['picture made by Design Editor', 'pictures made by Design Editor'],
  small: ['photo too small for a video', 'photos too small for a video'],
  blurry: ['blurry photo', 'blurry photos'],
  dark: ['too dark or bright photo', 'too dark or bright photos'],
  repeat: ['repeat photo', 'repeat photos'],
  'never-folder': NEVER, 'never-kind': NEVER, 'like-this': NEVER,
};

export type NeverKind = 'screenshots' | 'documents' | 'graphics';

// The owner's "never pick" rules (reel-prefs.ts stores them).
export interface NeverRules { folders: string[]; kinds: NeverKind[]; like: Int8Array[] }
export const NO_RULES: NeverRules = { folders: [], kinds: [], like: [] };

// Thresholds. They start from the spec; tools/reel-bench (Mac) is where they get measured.
export const MIN_SHORT_SIDE = 540; // WhatsApp sends a wide phone photo at 1280x591
export const DOC_CUT = 0.6; // CLIP document + screen + graphic probability
export const DOC_CUT_WITH_FACES = 0.8; // a photo with a face needs more before it is called a screenshot or a graphic
export const GRAPHIC_CUT = 0.5;
export const PAPER_CUT = 0.45;
export const DULL_COLOUR = 15;
export const RHYTHM_HIGH = 0.5;
export const FLAT_CUT = 0.7;
export const LIKE_COSINE = 0.9;

// Folders a reel never takes from: screenshots, documents, stickers, downloads, scans and the app's own output.
const SCREEN_FOLDER = /(^|\/)(screenshots?|screen ?recordings?|screen ?captures?)(\/|$)/i;
// Whole folders, then folder words that start a word and end it (a plural or "-s" allowed): "My Scans" and "Invoices 2024"
// go, "Scandinavia 2024", "Documentary shoot" and "Stickerbook" stay. CamScanner is a scanning app's own folder.
const DOC_FOLDER = /(^|\/)(whatsapp documents|whatsapp stickers|telegram documents|downloads?|camscanner)(\/|$)|(^|[^a-z])(receipts?|invoices?|scans?|scanned|documents?|stickers?)(?![a-z])/i;
const OWN_FOLDER = /(^|\/)(design editor|nexus)(\/|$)/i;

export function folderOf(relativePath: string): string {
  return relativePath.replace(/\/+$/, '');
}

// The last part of a folder path, as the owner knows it ("Camera", "WhatsApp Images").
export function folderName(relativePath: string): string {
  const parts = folderOf(relativePath).split('/');
  return parts[parts.length - 1] || folderOf(relativePath);
}

export function cosine(a: Int8Array, b: Int8Array): number {
  if (a.length !== b.length || !a.length) return 0;
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

const faceCount = (c: ReelCandidate) => c.faces?.length ?? 0;
const textCovers = (p?: PixelSignals | null) => !!p && p.paper >= PAPER_CUT && p.colour < DULL_COLOUR && p.rhythm >= RHYTHM_HIGH;
// CLIP takes some portraits for documents, so a photo with a face counts as one only when text covers it.
const portrait = (c: ReelCandidate) => faceCount(c) > 0 && !textCovers(c.pixels);
const documentScore = (c: ReelCandidate) => (c.kinds && !portrait(c) ? c.kinds.document : 0);

// What kind of non-photo this looks like, from CLIP when there is a vector, else from the pixels. null: a real photo.
export function lookKind(c: ReelCandidate): 'document' | 'screen' | 'graphic' | null {
  const k = c.kinds;
  if (k) {
    const document = documentScore(c);
    if (document + k.screen + k.graphic < (portrait(c) ? DOC_CUT_WITH_FACES : DOC_CUT)) return null;
    if (k.graphic >= document && k.graphic >= k.screen) return 'graphic';
    if (k.screen <= document) return 'document';
    return c.camera ? null : 'screen'; // the camera takes no screenshots; a photo of a screen only ranks low (scorePhoto)
  }
  const p = c.pixels;
  if (!p) return null;
  if (textCovers(p)) return 'document';
  if (!c.camera && p.flat >= FLAT_CUT && faceCount(c) === 0) return 'graphic';
  return null;
}

// Why the photo is never picked, or null when it may be. Rules run cheapest and surest first.
export function hardExclude(c: ReelCandidate, rules: NeverRules = NO_RULES): LeftOutReason | null {
  const folder = folderOf(c.folder);
  if (OWN_FOLDER.test(folder)) return 'own';
  if (SCREEN_FOLDER.test(folder)) return 'screenshot';
  if (rules.folders.some(f => folderOf(f).toLowerCase() === folder.toLowerCase())) return 'never-folder';
  if (c.screenSized && /png/i.test(c.mime) && !c.camera) return 'screenshot';
  if (DOC_FOLDER.test(folder)) return 'document';
  if (Math.min(c.width * (c.area?.w ?? 1), c.height * (c.area?.h ?? 1)) < MIN_SHORT_SIDE) return 'small';
  const kind = lookKind(c);
  if (kind === 'screen') return rules.kinds.includes('screenshots') ? 'never-kind' : 'screenshot';
  if (kind === 'document') return rules.kinds.includes('documents') ? 'never-kind' : 'document';
  if (kind === 'graphic') return rules.kinds.includes('graphics') ? 'never-kind' : 'graphic';
  if (c.verdict?.blurry) return 'blurry';
  if (c.verdict?.dark) return 'dark';
  if (c.vec && rules.like.some(v => cosine(v, c.vec!) >= LIKE_COSINE)) return 'like-this';
  // A softer "never" on a whole kind: the owner said so, so even a likely one goes.
  const k = c.kinds;
  if (k && rules.kinds.includes('documents') && documentScore(c) >= 0.35) return 'never-kind';
  if (k && rules.kinds.includes('graphics') && k.graphic >= 0.35) return 'never-kind';
  if (k && !c.camera && rules.kinds.includes('screenshots') && k.screen >= 0.35) return 'never-kind';
  return null;
}

export const WEIGHTS = {
  relevance: 1.0, people: 0.8, placeEvent: 0.5, quality: 0.5, camera: 0.3, colour: 0.2, doc: 1.5, graphic: 1.0,
} as const;

// 0..1: where v falls among the values (ties count half).
export function percentile(values: number[], v: number): number {
  if (values.length < 2) return 0.5;
  let below = 0, same = 0;
  for (const x of values) { if (x < v) below++; else if (x === v) same++; }
  return (below + (same - 1) / 2) / (values.length - 1);
}

export interface ScoreContext { sharpness: number[]; colour: number[]; bestRelevance: number }

export function scoreContext(cands: ReelCandidate[]): ScoreContext {
  return {
    sharpness: cands.map(c => c.sharpness).filter((s): s is number => typeof s === 'number'),
    colour: cands.map(c => c.pixels?.colour).filter((s): s is number => typeof s === 'number'),
    bestRelevance: Math.max(0, ...cands.map(c => c.relevance ?? 0)),
  };
}

export const cameraOriginal = (c: ReelCandidate): number =>
  c.camera ? 1 : /whatsapp images/i.test(c.folder) ? 0.4 : 0;

// 0..1 how much the photo is about people: faces (three or more count fully), blended with CLIP's people kinds when there are any.
export function peopleScore(c: ReelCandidate): number {
  const faces = Math.min(1, faceCount(c) / 3);
  return c.kinds ? 0.5 * faces + 0.5 * Math.min(1, c.kinds.people * 2) : faces;
}

// The spec's score (section 4.4); higher is better. Only photos that passed hardExclude are scored.
export function scorePhoto(c: ReelCandidate, ctx: ScoreContext): number {
  const k = c.kinds;
  const rel = c.relevance != null && ctx.bestRelevance > 0 ? Math.max(0, c.relevance) / ctx.bestRelevance : 0;
  const quality = typeof c.sharpness === 'number' ? percentile(ctx.sharpness, c.sharpness) : 0.5;
  const colour = c.pixels ? percentile(ctx.colour, c.pixels.colour) : 0.5;
  const placeEvent = k ? Math.min(1, 2 * Math.max(k.place, k.event)) : 0;
  return WEIGHTS.relevance * rel
    + WEIGHTS.people * peopleScore(c)
    + WEIGHTS.placeEvent * placeEvent
    + WEIGHTS.quality * quality
    + WEIGHTS.camera * cameraOriginal(c)
    + WEIGHTS.colour * colour
    - WEIGHTS.doc * (k ? documentScore(c) + k.screen : 0)
    - WEIGHTS.graphic * (k ? k.graphic : 0);
}

// Decodes a CLIP vector sent from the phone as base64 int8.
export function vecFromBase64(b64: string): Int8Array | null {
  if (!b64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) return null;
  const bin = atob(b64);
  const out = new Int8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = (bin.charCodeAt(i) << 24) >> 24;
  return out;
}

export function vecToBase64(v: Int8Array): string {
  let s = '';
  for (let i = 0; i < v.length; i++) s += String.fromCharCode(v[i] & 0xff);
  return btoa(s);
}
