import type { SongHit } from '@apps-hub/media-core';
import { Button, Field, Group, Notice, Row, Text } from '@apps-hub/ui';
import { useEffect, useRef, useState } from 'react';

import { plainError } from './errors';
import { downloadSong, loadToken, saveToken, searchSongs } from './songs';
import { newestOnly } from '../timeline/latest';
import { timeText } from './tools';

export interface PickedSong { uri: string; name: string; durationS: number }

const say = (e: unknown) => plainError(e, 'Something went wrong. Try again.');

// The Sound section's free songs: the person's own Freesound key, a search, and one song added at the line.
export function FreeSongs({ onPick }: { onPick: (song: PickedSong) => Promise<void> }) {
  const [token, setToken] = useState<string | null>(null);
  const [keyDraft, setKeyDraft] = useState('');
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SongHit[]>([]);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState<number | null>(null);

  useEffect(() => { loadToken().then(setToken, () => setToken('')); }, []);

  async function run(job: () => Promise<void>) {
    setError(null);
    setBusy(true);
    try { await job(); } catch (e) { setError(say(e)); } finally { setBusy(false); }
  }

  // The keyboard's search key works while a search runs (the opening popular list, or More songs): only the newest
  // search may fill the list, and page 2 adds to the list it was asked for.
  const searches = useRef(newestOnly()).current;

  const saveKey = () => run(async () => {
    if (!keyDraft.trim()) throw new Error('Paste your Freesound key first.');
    await saveToken(keyDraft);
    setToken(keyDraft.trim());
    setKeyDraft('');
  });

  const search = (next: number) => run(async () => {
    const current = searches.take();
    const got = await searchSongs(query, token ?? '', next);
    if (!current()) return;
    setHits(prev => (next === 1 ? got.hits : [...prev, ...got.hits]));
    setPage(next);
    setHasMore(got.hasMore);
  });

  // With a key saved, open on the most popular songs instead of an empty list.
  useEffect(() => { if (token) search(1); }, [token]);

  const add = (hit: SongHit) => run(async () => {
    setAdding(hit.id);
    try { await onPick(await downloadSong(hit)); } finally { setAdding(null); }
  });

  if (token === null) return null;
  if (!token) {
    return (
      <Group title="Free songs" footer="Free songs come from Freesound. The key stays on this phone.">
        <Notice tone="accent">No songs show until you add a free key. Make a free account at freesound.org, open its key page, copy your key and paste it below. Then the songs appear here.</Notice>
        <Field label="Freesound key" value={keyDraft} onChangeText={setKeyDraft} autoCapitalize="none" autoCorrect={false} secureTextEntry />
        <Button label="Save key" variant="secondary" busy={busy} onPress={saveKey} />
        {error ? <Notice tone="warn">{error}</Notice> : null}
      </Group>
    );
  }
  return (
    <Group title="Free songs" footer="Popular songs are listed first. Type words to search. Only songs with no credit needed (Creative Commons 0) are listed.">
      <Field label="Search songs" value={query} onChangeText={setQuery} returnKeyType="search" onSubmitEditing={() => search(1)} />
      <Button label="Search" variant="secondary" busy={busy} onPress={() => search(1)} accessibilityHint="Finds free songs that match the words" />
      {error ? <Notice tone="warn">{error}</Notice> : null}
      {page > 0 && !hits.length ? <Text tone="muted">No free songs match that. Try other words.</Text> : null}
      {hits.map(hit => (
        <Row
          key={hit.id}
          title={hit.name}
          subtitle={adding === hit.id ? 'Getting this song. This can take a moment.' : timeText(hit.durationS)}
          trailing={<Button label="Add" variant="secondary" size="sm" busy={busy} onPress={() => add(hit)} accessibilityHint="Adds this song at the line" />}
        />
      ))}
      {hasMore ? <Button label="More songs" variant="ghost" busy={busy} onPress={() => search(page + 1)} /> : null}
    </Group>
  );
}
