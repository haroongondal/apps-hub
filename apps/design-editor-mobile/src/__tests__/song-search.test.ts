import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mock, test } from 'node:test';
import { parseSongPage } from '@apps-hub/media-core';
import { SONG_SEARCH_TIMEOUT_MS, searchSongPage } from '../media/song-search.ts';

const sample = () => JSON.parse(readFileSync(new URL('../../../../packages/media-core/fixtures/freesound/search-page.json', import.meta.url), 'utf8')) as unknown;

// React Native's fetch never gives up by itself: a search Freesound takes and never answers must not spin forever.
test('a search Freesound never answers is given up after the deadline', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    let signal: AbortSignal | undefined;
    const silent = ((_url: string, init?: RequestInit) => {
      signal = init?.signal ?? undefined;
      return new Promise((_, reject) => signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))));
    }) as typeof fetch;
    const pending = searchSongPage(silent, 'piano', 'tok', 1);
    mock.timers.tick(SONG_SEARCH_TIMEOUT_MS - 1);
    assert.equal(signal?.aborted, false);
    mock.timers.tick(1);
    await assert.rejects(pending, /^Error: Freesound did not answer\. Try again in a minute\.$/);
  } finally {
    mock.timers.reset();
  }
});

test('a search reads the page, and each failure says what happened in plain words', async () => {
  const asked: string[] = [];
  const reply = (status: number, body: string) => (async (url: string) => {
    asked.push(url);
    return new Response(body, { status });
  }) as typeof fetch;
  assert.deepEqual(await searchSongPage(reply(200, JSON.stringify(sample())), '', 'tok', 1), parseSongPage(sample()));
  assert.match(asked[0]!, /^https:\/\/freesound\.org\/apiv2\/search\/\?/);
  await assert.rejects(searchSongPage(reply(401, ''), 'a', 'tok', 1), /did not accept this key/);
  await assert.rejects(searchSongPage(reply(429, ''), 'a', 'tok', 1), /Freesound is busy/);
  await assert.rejects(searchSongPage(reply(500, ''), 'a', 'tok', 1), /^Error: Couldn't search Freesound\. Try again\.$/);
  await assert.rejects(searchSongPage(reply(200, '<html>'), 'a', 'tok', 1), /^Error: Couldn't search Freesound\. Try again\.$/);
  const offline = (async () => {
    throw new TypeError('Network request failed');
  }) as typeof fetch;
  await assert.rejects(searchSongPage(offline, 'a', 'tok', 1), /Couldn't reach Freesound/);
});
