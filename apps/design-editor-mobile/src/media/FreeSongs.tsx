import { FREESOUND_KEY_PAGE, isFreesoundUrl, PRESETS, songKeyFrom, type SongHit } from '@apps-hub/media-core';
import { Button, Field, Group, Notice, Row, Text, space } from '@apps-hub/ui';
import DesignMedia, { type SongPreviewEvent } from 'design-media';
import { useEffect, useRef, useState } from 'react';
import { Linking, View } from 'react-native';

import { plainError } from './errors';
import { bundledSong, downloadSong, loadToken, saveToken, searchSongs } from './songs';
import { BUNDLED_SONGS, type AppSong, type BundledSong } from '../reel/bundled-songs';
import { newestOnly } from '../timeline/latest';
import { timeText } from './tools';

export type PickedSong = AppSong;
type OnPick = (song: PickedSong) => Promise<void>;

const say = (e: unknown) => plainError(e, 'Something went wrong. Try again.');

// Where a person adds music: the songs that come with the app, then the search.
export function FreeSongs({ onPick }: { onPick: OnPick }) {
  return (
    <>
      <AppSongs onPick={onPick} />
      <FreesoundSearch onPick={onPick} />
    </>
  );
}

function AppSongs({ onPick }: { onPick: OnPick }) {
  const [adding, setAdding] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function add(s: BundledSong) {
    setError(null);
    setAdding(s.file);
    try { await onPick(await bundledSong(s)); } catch (e) { setError(say(e)); } finally { setAdding(null); }
  }
  return (
    <Group title="Songs in this app" footer="Ready to use, with no internet and no credit needed.">
      {error ? <Notice tone="warn">{error}</Notice> : null}
      {BUNDLED_SONGS.map(s => (
        <Row
          key={s.file}
          title={s.name}
          subtitle={`${PRESETS[s.style].label} · ${timeText(s.durationS)}`}
          trailing={<Button label="Add" variant="secondary" size="sm" busy={adding === s.file} disabled={adding !== null} onPress={() => { void add(s); }} accessibilityLabel={`Add ${s.name}`} />}
        />
      ))}
    </Group>
  );
}

// The free songs: the person's own Freesound key, a search, and one song added at the line.
function FreesoundSearch({ onPick }: { onPick: OnPick }) {
  const [token, setToken] = useState<string | null>(null);
  const [keyDraft, setKeyDraft] = useState('');
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SongHit[]>([]);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState<number | null>(null);
  const [heard, setHeard] = useState<SongPreviewEvent | null>(null); // the song Play is on, and how far it got

  useEffect(() => { loadToken().then(setToken, () => setToken('')); }, []);

  // Play streams the preview only while this panel is open; leaving it (or the app going to the background) stops it.
  useEffect(() => {
    const sub = DesignMedia.addListener('onSongPreview', e => {
      // a late "stopped" for the song before must not clear the one now loading
      setHeard(h => (e.state === 'loading' || e.state === 'playing' ? e : h && h.id !== e.id ? h : null));
      if (e.state === 'error') setError("This song couldn't play. Check the internet and try again, or try another song.");
    });
    return () => { sub.remove(); DesignMedia.stopSong().catch(() => undefined); };
  }, []);

  function listen(hit: SongHit) {
    setError(null);
    const id = String(hit.id);
    if (heard?.id === id) { DesignMedia.stopSong().catch(() => undefined); setHeard(null); return; }
    if (!isFreesoundUrl(hit.previewUrl)) return setError("This song can't be played. Try another one.");
    setHeard({ id, state: 'loading' });
    DesignMedia.playSong(id, hit.previewUrl).catch(e => { setHeard(null); setError(say(e)); });
  }

  async function run(job: () => Promise<void>) {
    setError(null);
    setBusy(true);
    try { await job(); } catch (e) { setError(say(e)); } finally { setBusy(false); }
  }

  // The keyboard's search key works while a search runs (the opening popular list, or More songs): only the newest
  // search may fill the list, and page 2 adds to the list it was asked for.
  const searches = useRef(newestOnly()).current;

  const keep = async (key: string) => { await saveToken(key); setToken(key); setKeyDraft(''); };

  const saveKey = () => run(async () => {
    if (!keyDraft.trim()) throw new Error('Paste your Freesound key first.');
    await keep(keyDraft.trim());
  });

  // Reads the clipboard only on this tap, and keeps what it read only when it looks like a key.
  const pasteKey = () => run(async () => {
    const key = songKeyFrom(await DesignMedia.pasteText());
    if (!key) throw new Error("What you copied doesn't look like a Freesound key. Copy the key on Freesound's page, then tap Paste again.");
    await keep(key);
  });

  const openKeyPage = () => { Linking.openURL(FREESOUND_KEY_PAGE).catch(() => setError("Couldn't open Freesound. Open freesound.org/apiv2/apply in your browser.")); };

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
    if (heard) { DesignMedia.stopSong().catch(() => undefined); setHeard(null); }
    setAdding(hit.id);
    try { await onPick(await downloadSong(hit)); } finally { setAdding(null); }
  });

  if (token === null) return null;
  if (!token) {
    return (
      <Group title="Free songs" footer="Free songs come from Freesound. The key stays on this phone; Paste reads what you copied only when you tap it.">
        <Notice tone="accent" title="Add a free Freesound key once">Open Freesound's key page, sign up or sign in, and copy the key it shows. Then come back and tap Paste.</Notice>
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          <View style={{ flex: 1 }}><Button label="Open Freesound's key page" variant="secondary" block onPress={openKeyPage} accessibilityHint="Opens freesound.org in your browser" /></View>
          <View style={{ flex: 1 }}><Button label="Paste" block busy={busy} onPress={pasteKey} accessibilityHint="Reads the key you copied and saves it on this phone" /></View>
        </View>
        <Field label="Or type the key" value={keyDraft} onChangeText={setKeyDraft} autoCapitalize="none" autoCorrect={false} secureTextEntry />
        {keyDraft.trim() ? <Button label="Save key" variant="secondary" busy={busy} onPress={saveKey} /> : null}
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
      {hits.map(hit => {
        const on = heard?.id === String(hit.id) ? heard.state : null;
        return (
          <Row
            key={hit.id}
            title={hit.name}
            subtitle={adding === hit.id ? 'Getting this song. This can take a moment.' : on === 'loading' ? 'Loading the song' : on === 'playing' ? `Playing · ${timeText(hit.durationS)}` : [hit.mood, timeText(hit.durationS)].filter(Boolean).join(' · ')}
            trailing={(
              <View style={{ flexDirection: 'row', gap: space.xs }}>
                <Button label={on ? 'Stop' : 'Play'} variant="ghost" size="sm" onPress={() => listen(hit)} accessibilityHint={on ? 'Stops this song' : 'Plays this song from Freesound before you add it'} />
                <Button label="Add" variant="secondary" size="sm" busy={busy} onPress={() => add(hit)} accessibilityHint="Adds this song at the line" />
              </View>
            )}
          />
        );
      })}
      {hasMore ? <Button label="More songs" variant="ghost" busy={busy} onPress={() => search(page + 1)} /> : null}
    </Group>
  );
}
