// Only CC0 sounds: no credit is owed, so the app never has to print one.
// The query is built by hand: React Native's URL polyfill is incomplete.
export const FREESOUND_SEARCH_URL = 'https://freesound.org/apiv2/search/';
export const SONG_MIN_S = 30;
export const SONG_MAX_S = 600;
const PAGE_SIZE = 15;
// Freesound is mostly sound effects, so only sounds tagged "music" are listed; an empty search lists the most downloaded.
const POPULAR_QUERY = 'music';

export interface SongHit { id: number; name: string; mood: string | null; durationS: number; previewUrl: string }
export interface SongPage { hits: SongHit[]; hasMore: boolean }

export function songSearchUrl(query: string, token: string, page: number): string {
  const typed = query.trim();
  const filter = `license:"Creative Commons 0" duration:[${SONG_MIN_S} TO ${SONG_MAX_S}] tag:music`;
  const params: [string, string][] = [
    ['query', typed || POPULAR_QUERY], ['token', token.trim()], ['filter', filter],
    ['fields', 'id,name,duration,license,previews,tags'], ['page', String(page)], ['page_size', String(PAGE_SIZE)],
  ];
  if (!typed) params.push(['sort', 'downloads_desc']);
  return `${FREESOUND_SEARCH_URL}?${params.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')}`;
}

// Freesound writes the license as a link (".../publicdomain/zero/1.0/"); older docs name it "Creative Commons 0".
const isCc0 = (license: unknown) =>
  typeof license === 'string' && (license === 'Creative Commons 0' || /^https?:\/\/creativecommons\.org\/publicdomain\/zero\//.test(license));

// A preview is downloaded only from Freesound itself (freesound.org or a host under it, such as cdn.freesound.org), so a
// tampered or odd reply can never make the app download from, and show the phone's address to, some other server.
const FREESOUND_HOST = /^https:\/\/([a-z0-9-]+\.)*freesound\.org\//i;
export const isFreesoundUrl = (url: unknown): url is string => typeof url === 'string' && FREESOUND_HOST.test(url);

// Where the owner gets a free key (Freesound's own "apply for a key" page; it asks them to sign in first).
export const FREESOUND_KEY_PAGE = 'https://freesound.org/apiv2/apply/';

// A key pasted from the clipboard: Freesound keys are letters and digits (40 today). Spaces, quotes and a leading
// "token" or "key:" word around it are dropped; anything else (a link, a sentence, a password) is not a key.
export function songKeyFrom(text: unknown): string | null {
  if (typeof text !== 'string' || text.length > 200) return null;
  const t = text.trim().replace(/^(token|key|api key)\s*[:=]?\s*/i, '').replace(/^["'`]+|["'`]+$/g, '').trim();
  return /^[A-Za-z0-9]{20,64}$/.test(t) ? t : null;
}

// Many songs are named after their file ("NewsReportMusic.wav"): read as words. A name with spaces was written by a person.
export function songTitle(raw: string): string {
  const bare = raw.replace(/\.(wav|mp3|ogg|flac|aiff?|m4a)$/i, '').trim();
  const words = /\s/.test(bare) ? bare
    : bare.replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').trim().replace(/ [A-Z][a-z]+/g, w => w.toLowerCase());
  return words ? words[0].toUpperCase() + words.slice(1) : raw;
}

const MOODS: [string, RegExp][] = [
  ['Calm', /^(calm|relax(ed|ing)?|ambient|chill|peaceful|soft|meditation|lo-?fi)$/i],
  ['Happy', /^(happy|upbeat|fun|cheerful|joyful|uplifting)$/i],
  ['Dramatic', /^(epic|cinematic|dramatic|orchestral|trailer|suspense|tense|dark)$/i],
  ['Sad', /^(sad|melanchol(y|ic)|emotional)$/i],
  ['Lively', /^(energetic|dance|techno|house|rock|funk|edm)$/i],
];

export const songMood = (tags: unknown): string | null =>
  Array.isArray(tags) ? MOODS.find(([, is]) => tags.some(t => typeof t === 'string' && is.test(t)))?.[0] ?? null : null;

export function parseSongPage(json: unknown): SongPage {
  if (typeof json !== 'object' || json === null) return { hits: [], hasMore: false };
  const body = json as { results?: unknown; next?: unknown };
  const results = Array.isArray(body.results) ? body.results : [];
  const hits: SongHit[] = [];
  for (const r of results) {
    if (typeof r !== 'object' || r === null) continue;
    const s = r as Record<string, unknown>;
    const previews = typeof s.previews === 'object' && s.previews !== null ? (s.previews as Record<string, unknown>) : {};
    const preview = previews['preview-hq-mp3'];
    const durationS = typeof s.duration === 'number' ? s.duration : NaN;
    if (typeof s.id !== 'number' || !Number.isInteger(s.id) || typeof s.name !== 'string') continue;
    if (!isCc0(s.license) || !(durationS > 0)) continue;
    if (!isFreesoundUrl(preview)) continue;
    hits.push({ id: s.id, name: songTitle(s.name), mood: songMood(s.tags), durationS, previewUrl: preview });
  }
  return { hits, hasMore: typeof body.next === 'string' && body.next !== '' };
}
