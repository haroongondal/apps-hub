// The owner's "Never pick photos like this" choices, kept in files/reel-prefs.json on the phone only. The file is read as untrusted
// input: anything that is not the expected shape is dropped, and a file that is not ours at all reads as no choices.
import { vecFromBase64, vecToBase64, type NeverKind, type NeverRules } from './reel-score.ts';

export const PREFS_VERSION = 1;
export const MAX_LIKE = 200;
export const MAX_FOLDERS = 100;
export const VEC_DIM = 512;
const KINDS: NeverKind[] = ['screenshots', 'documents', 'graphics'];

export interface ReelPrefs { version: 1; folders: string[]; kinds: NeverKind[]; like: string[] } // like: base64 int8 vectors, oldest first

export const EMPTY_PREFS: ReelPrefs = { version: PREFS_VERSION, folders: [], kinds: [], like: [] };

const cleanFolder = (f: unknown): string | null => {
  if (typeof f !== 'string') return null;
  const t = f.replace(/[\u0000-\u001f\u007f]/g, '').trim().replace(/\/+$/, '');
  return t && t.length <= 256 ? t : null;
};

export function parseReelPrefs(text: string | null | undefined): ReelPrefs {
  let raw: unknown;
  try { raw = JSON.parse(text ?? ''); } catch { return EMPTY_PREFS; }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || (raw as { version?: unknown }).version !== PREFS_VERSION) return EMPTY_PREFS;
  const o = raw as Record<string, unknown>;
  const list = (v: unknown) => (Array.isArray(v) ? v : []);
  const folders = [...new Set(list(o.folders).map(cleanFolder).filter((f): f is string => f !== null))].slice(-MAX_FOLDERS);
  const kinds = KINDS.filter(k => list(o.kinds).includes(k));
  const like = list(o.like).filter((v): v is string => typeof v === 'string' && vecFromBase64(v)?.length === VEC_DIM).slice(-MAX_LIKE);
  return { version: PREFS_VERSION, folders, kinds, like };
}

export const prefsText = (p: ReelPrefs): string => JSON.stringify(p);

export function neverFolder(p: ReelPrefs, folder: string): ReelPrefs {
  const f = cleanFolder(folder);
  if (!f || p.folders.includes(f)) return p;
  return { ...p, folders: [...p.folders, f].slice(-MAX_FOLDERS) };
}

export function neverKind(p: ReelPrefs, kind: NeverKind): ReelPrefs {
  return p.kinds.includes(kind) ? p : { ...p, kinds: KINDS.filter(k => k === kind || p.kinds.includes(k)) };
}

// Keeps the newest MAX_LIKE; the oldest go first.
export function neverLike(p: ReelPrefs, vec: Int8Array): ReelPrefs {
  if (vec.length !== VEC_DIM) return p;
  const b64 = vecToBase64(vec);
  if (p.like.includes(b64)) return p;
  return { ...p, like: [...p.like, b64].slice(-MAX_LIKE) };
}

export function rulesOf(p: ReelPrefs): NeverRules {
  return { folders: p.folders, kinds: p.kinds, like: p.like.map(vecFromBase64).filter((v): v is Int8Array => !!v) };
}

export const hasChoices = (p: ReelPrefs): boolean => p.folders.length + p.kinds.length + p.like.length > 0;
