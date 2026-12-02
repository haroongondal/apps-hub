import { parseSongPage, songSearchUrl, type SongPage } from '@apps-hub/media-core';

export const SONG_SEARCH_TIMEOUT_MS = 20_000;

// React Native's fetch has no timeout of its own (its OkHttp client sets 0), so a search Freesound takes and never answers
// would spin forever. The deadline covers the reply's body too. `fetchFn` is the platform fetch (a fake in tests).
export async function searchSongPage(fetchFn: typeof fetch, query: string, token: string, page: number): Promise<SongPage> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), SONG_SEARCH_TIMEOUT_MS);
  const silent = () => new Error('Freesound did not answer. Try again in a minute.');
  try {
    let res: Response;
    try {
      res = await fetchFn(songSearchUrl(query, token, page), { signal: abort.signal });
    } catch {
      throw abort.signal.aborted ? silent() : new Error("Couldn't reach Freesound. Check the connection and try again.");
    }
    if (res.status === 401 || res.status === 403) throw new Error('Freesound did not accept this key. Check it and try again.');
    if (res.status === 429) throw new Error('Freesound is busy. Wait a minute and try again.');
    if (!res.ok) throw new Error("Couldn't search Freesound. Try again.");
    let json: unknown;
    try {
      json = await res.json();
    } catch {
      throw abort.signal.aborted ? silent() : new Error("Couldn't search Freesound. Try again.");
    }
    return parseSongPage(json);
  } finally {
    clearTimeout(timer);
  }
}
