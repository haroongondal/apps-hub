import {
  audioSourceFrom, cleanupLinks, defaultTitle, folderName, folderOf, fromRaw, leftOutSummary, leftOutText, lookKind, mergeOrder, movePick, needFaces,
  neverFolder, neverKind, neverLike, parseReelQuery, pickFor, planReel, PRESETS, REASON_TEXT, reelPhotos, rulesOf,
  swapChoices, swapPick, windowText, withFaces, EMPTY_PREFS, dayCountsFrom, suggestReelsFromDays,
  anotherVersion, beatGridFrom, beatLine, keptPicks, NEXT_PRESET, scoreContext, storyboard, tileLabel, whyPicked,
  copiesNeeded, focusAt, markAt, SIZES,
  type BeatState, type ReelOptions, type MediaInfo, type NeverKind, type ReelCandidate, type ReelChip, type ReelLength, type ReelPreset, type ReelPrefs,
  type ReelSize, type CopyAsk, type PhotoCopies, type PhotoEdit, type PhotoEdits, type Turn,
} from '@apps-hub/media-core';
import { Button, Field, Group, Header, Notice, Pill, Progress, Row, Screen, Segmented, Sheet, Text, radius, space, useTheme } from '@apps-hub/ui';
import DesignMedia, { CompositionView } from 'design-media';
import { router } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Image, Platform, Pressable, View, useWindowDimensions } from 'react-native';

import { plainError } from '../src/media/errors';
import { FreeSongs } from '../src/media/FreeSongs';
import { bundledSong, nextSongTurn } from '../src/media/songs';
import { pickFiles, startJobs } from '../src/media/jobs';
import { isBusy, useQueue } from '../src/media/queue';
import { timeText } from '../src/media/tools';
import { DEPUTY_APPS, DEPUTY_TEXT, deputyDraft, NEXUS_TEXT, nexusProblem } from '../src/reel/links';
import { REEL_NEEDS_TOOL } from '../src/photos/view';
import { BUNDLED_SONGS, reelIntro, reelSong, songForStyle, type AppSong } from '../src/reel/bundled-songs';
import { freshCopies } from '../src/reel/copies';
import { forgetReelPrefs, loadReelPrefs, saveReelPrefs } from '../src/reel/prefs-file';
import { gridTile, reelSections } from '../src/reel/sections';

const PRESET_OPTIONS = (['calm', 'upbeat', 'cinematic'] as ReelPreset[]).map(k => ({ key: k, label: PRESETS[k].label }));
type LengthKey = '15' | '30' | '60' | 'fit';
const LENGTHS: { key: LengthKey; label: string; a11yLabel: string }[] = [
  { key: '15', label: '15 s', a11yLabel: '15 seconds' }, { key: '30', label: '30 s', a11yLabel: '30 seconds' },
  { key: '60', label: '1 min', a11yLabel: '1 minute' }, { key: 'fit', label: 'All', a11yLabel: 'As long as the photos need' },
];
const SIZE_OPTIONS: { key: ReelSize; label: string; a11yLabel: string }[] = [
  { key: 'reel', label: '9:16', a11yLabel: 'Tall, for reels and stories' }, { key: 'post', label: '4:5', a11yLabel: 'Post' },
  { key: 'square', label: '1:1', a11yLabel: 'Square' }, { key: 'wide', label: '16:9', a11yLabel: 'Wide' },
];
type FpsKey = '30' | '60';
const FPS: { key: FpsKey; label: string }[] = [{ key: '30', label: '30 fps' }, { key: '60', label: '60 fps' }];
type StartKey = 'best' | 'start';
const MUSIC_START: { key: StartKey; label: string; a11yLabel: string }[] = [
  { key: 'best', label: 'Best part', a11yLabel: 'Music starts at the best part of the song' },
  { key: 'start', label: 'From the start', a11yLabel: 'Music starts at the beginning of the song' },
];
const NEVER_KIND: Record<'document' | 'screen' | 'graphic', { kind: NeverKind; label: string }> = {
  screen: { kind: 'screenshots', label: 'Never pick screenshots' },
  document: { kind: 'documents', label: 'Never pick receipts and documents' },
  graphic: { kind: 'graphics', label: 'Never pick memes and graphics' },
};
const DAY = 86_400_000;
const SHEET_SIDE = 240; // the square a photo is shown in on its sheet

const makeCopy = (a: CopyAsk) => DesignMedia.reelCopy(a.uri, a.turn, a.area, a.fit?.width ?? 0, a.fit?.height ?? 0);

const say = (e: unknown) => plainError(e, 'Something went wrong. Try again.');

function Tile({ uri, size, label, hint, badge, dim, onPress }: { uri: string; size: number; label: string; hint: string; badge?: string; dim?: boolean; onPress: () => void }) {
  const { c } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      style={{ width: size, height: size, borderRadius: radius.control, overflow: 'hidden', backgroundColor: c.raised, opacity: dim ? 0.5 : 1 }}
    >
      <Image source={{ uri }} resizeMethod="resize" resizeMode="cover" style={{ width: size, height: size }} />
      {badge ? (
        <View style={{ position: 'absolute', left: space.xs, top: space.xs, paddingHorizontal: space.xs, borderRadius: radius.control, backgroundColor: c.bg }}>
          <Text variant="caption">{badge}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

export default function MakeAReel() {
  const { c } = useTheme();
  const width = useWindowDimensions().width;
  const tile = gridTile(width, space.lg, space.xs);
  const [query, setQuery] = useState('');
  const [chips, setChips] = useState<ReelChip[]>([]);
  const [finding, setFinding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [about, setAbout] = useState('');
  const [cands, setCands] = useState<ReelCandidate[] | null>(null);
  const [prefs, setPrefs] = useState<ReelPrefs>(EMPTY_PREFS);
  const [removed, setRemoved] = useState<string[]>([]);
  const [forced, setForced] = useState<string[]>([]);
  const [order, setOrder] = useState<string[] | null>(null);
  const [keep, setKeep] = useState<string[] | null>(null); // "Make another version": these photos, whatever the style
  const [seed, setSeed] = useState(0);
  const [edits, setEdits] = useState<PhotoEdits>({}); // Rotate and "keep in view", by photo
  const [copies, setCopies] = useState<PhotoCopies>({});
  const [showLeft, setShowLeft] = useState(false);
  const [sheetFor, setSheetFor] = useState<string | null>(null);
  const [leftFor, setLeftFor] = useState<string | null>(null);
  const [preset, setPreset] = useState<ReelPreset>('calm');
  const [length, setLength] = useState<LengthKey>('30');
  const [size, setSize] = useState<ReelSize>('reel');
  const [fps, setFps] = useState<FpsKey | null>(null); // null: the preset's own
  const [title, setTitle] = useState('');
  const [chosenSong, setSong] = useState<AppSong | 'none' | null>(null);
  const [turn, setTurn] = useState(0); // this reel's place in line: a style's songs take turns
  const [styleSong, setStyleSong] = useState<AppSong | null>(null);
  const song = reelSong(chosenSong, styleSong);
  const [songsOpen, setSongsOpen] = useState(false);
  const [beats, setBeats] = useState<BeatState | null>(null);
  const [musicStart, setMusicStart] = useState<StartKey>('best');
  const [playing, setPlaying] = useState(false);
  const [previewBroken, setPreviewBroken] = useState(false);
  const remade = useRef<string | null>(null); // the plan whose copies were made again after its preview failed
  const [starting, setStarting] = useState(false);
  const [jobId, setJobId] = useState<string | null>(null);
  const [nexusNote, setNexusNote] = useState<string | null>(null);
  const [target, setTarget] = useState('');
  const [caption, setCaption] = useState('');
  const [app, setApp] = useState('');
  const [asking, setAsking] = useState(false);
  const [deputy, setDeputy] = useState<{ tone: 'ok' | 'warn' | 'danger'; text: string } | null>(null);
  const job = useQueue().find(j => j.id === jobId);

  // Suggested reels from the last 90 days, and the owner's "never pick" choices.
  useEffect(() => {
    void loadReelPrefs().then(setPrefs);
    const now = Date.now();
    // Every photo counted per day (a sample of photo times got the counts wrong); Android only.
    if (Platform.OS !== 'android') return setChips([]);
    DesignMedia.photoDayCounts(now - 91 * DAY, now + DAY)
      .then(days => setChips(suggestReelsFromDays(dayCountsFrom(days), new Date())))
      .catch(() => setChips([]));
  }, []);

  const lengthValue: ReelLength = length === 'fit' ? 'fit' : (Number(length) as 15 | 30 | 60);
  const rules = useMemo(() => rulesOf(prefs), [prefs]);
  const picked = useMemo(
    () => (cands ? pickFor(cands, preset, lengthValue, { rules, removed, forced, seed }) : null),
    [cands, preset, lengthValue, rules, removed, forced, seed],
  );
  const picks = useMemo(
    () => (keep && cands ? keptPicks(keep, cands) : picked ? mergeOrder(order, picked.picks) : []),
    [keep, cands, order, picked],
  );
  const byUri = useMemo(() => new Map((cands ?? []).map(x => [x.uri, x])), [cands]);
  const ctx = useMemo(() => scoreContext(cands ?? []), [cands]);
  // An edit to the photos: on another version it changes the kept photos, else the owner's order over the picker's picks.
  const edit = (fn: (p: string[]) => string[]) => (keep ? setKeep(fn(picks)) : setOrder(fn(picks)));

  // The style's own bundled song; without one (or if it cannot be read) the reel is simply silent.
  useEffect(() => {
    const s = songForStyle(BUNDLED_SONGS, preset, turn);
    if (!s) return setStyleSong(null);
    let live = true;
    bundledSong(s).then(f => { if (live) setStyleSong(f); }, () => { if (live) setStyleSong(null); });
    return () => { live = false; };
  }, [preset, turn]);

  // The song's beats, found on the phone (Android) and cached there by the song; a song with no steady beat gets an even pace.
  useEffect(() => {
    setMusicStart('best');
    if (!song || Platform.OS !== 'android') return setBeats(null);
    let live = true;
    setBeats({ state: 'finding' });
    DesignMedia.reelBeats(song.uri)
      .then(raw => {
        if (!live) return;
        const grid = beatGridFrom(raw, song.durationS);
        setBeats(grid ? { state: 'found', grid } : { state: 'none' });
      })
      .catch(() => { if (live) setBeats({ state: 'none' }); });
    return () => { live = false; };
  }, [song]);
  const grid = beats?.state === 'found' ? beats.grid : null;

  // Faces for the photos in the reel, and for those left out as documents (a face brings a portrait back), looked for on
  // the phone the first time each is needed.
  useEffect(() => {
    if (!cands) return;
    const missing = needFaces(cands, picks, picked?.leftOut);
    if (!missing.length) return;
    let live = true;
    const none = missing.map(uri => ({ uri, faces: [] as number[][] }));
    DesignMedia.reelFaces(missing)
      .then(found => { if (live) setCands(cs => (cs ? withFaces(withFaces(cs, none), found) : cs)); })
      .catch(() => { if (live) setCands(cs => (cs ? withFaces(cs, none) : cs)); });
    return () => { live = false; };
  }, [cands, picks, picked]);

  // Turned photos, and groups shown whole over a blurred copy: made on the phone one at a time before the reel is planned.
  const frame = SIZES[size];
  const ask = useMemo(
    () => (cands && !needFaces(cands, picks).length ? copiesNeeded(cands, picks, frame, edits).find(a => !(a.key in copies)) : undefined),
    [cands, picks, frame, edits, copies],
  );
  useEffect(() => {
    if (!ask) return;
    let live = true;
    const keepCopy = (made: PhotoCopies[string]) => { if (live) setCopies(c => ({ ...c, [ask.key]: made })); };
    makeCopy(ask).then(keepCopy, () => keepCopy(null));
    return () => { live = false; };
  }, [ask]);

  const options = useMemo<ReelOptions>(() => ({
    preset, length: lengthValue, size, fps: fps ? (Number(fps) as 30 | 60) : undefined,
    title: title.trim() ? { text: title, sub: '' } : null, seed: seed + 1,
    song: song ? { uri: song.uri, name: song.name, durationS: song.durationS, volume: song.volume, grid, fromStart: musicStart === 'start' } : null,
  }), [preset, lengthValue, size, fps, title, song, seed, grid, musicStart]);
  const planned = useMemo(() => {
    if (!cands || picks.length === 0 || needFaces(cands, picks).length || ask) return null;
    return planReel(reelPhotos(cands, picks, frame, edits, copies), options);
  }, [cands, picks, frame, edits, copies, ask, options]);
  const story = useMemo(() => (previewBroken && planned?.ok ? storyboard(planned.plan) : []), [previewBroken, planned]);
  const planJson = useMemo(() => (planned?.ok ? JSON.stringify(planned.plan) : null), [planned]);
  // What the plan did, not only what the grid says: a steady beat that does not fit falls back to an even pace (W25 review 3).
  const beatText = beatLine(beats, planned?.ok === true && planned.onBeat);
  useEffect(() => { setPlaying(false); setPreviewBroken(false); }, [planJson]);

  function resetPicks() { setRemoved([]); setForced([]); setOrder(null); setKeep(null); setSeed(0); setShowLeft(false); setEdits({}); setCopies({}); }

  // A copy may have left the phone's cache: make them again once, then say the preview cannot play.
  function previewFailed() {
    setPlaying(false);
    if (Object.keys(copies).length && remade.current !== planJson) { remade.current = planJson; return setCopies({}); }
    setPreviewBroken(true);
  }

  // The same photos in the next style, ready to make again.
  function makeAnother() {
    const v = anotherVersion(preset, picks);
    setKeep(v.keep);
    setPreset(v.preset);
    void nextSongTurn().then(setTurn);
    setFps(null);
    setJobId(null);
    setDeputy(null);
    setNexusNote(null);
  }

  async function find(text = query) {
    setError(null);
    setNexusNote(null);
    const q = parseReelQuery(text, new Date());
    if (!q.words && !q.window) return setError(q.hint ?? 'Type what to look for, like the beach trip or last weekend.');
    setFinding(true);
    try {
      // Words with no dates: the photo search's best matches. Dates: every photo then, scored against the words too.
      if (q.words && !q.window && !(await DesignMedia.photoIndexState()).modelsReady) return setError(REEL_NEEDS_TOOL);
      const only = q.words && !q.window ? await DesignMedia.searchPhotos(q.words) : null;
      const raw = only && !only.length ? [] : await DesignMedia.reelCandidates(q.window?.fromMs ?? 0, q.window?.toMs ?? Number.MAX_SAFE_INTEGER, only, q.words || null);
      setCands(raw.map(fromRaw));
      setAbout([q.words && `Photos of ${q.words}`, q.window && `${q.words ? 'from' : 'Photos from'} ${windowText(q.window)}`].filter(Boolean).join(' '));
      setTitle(defaultTitle(text, q));
      resetPicks();
      setTurn(await nextSongTurn());
      setJobId(null);
      setDeputy(null);
    } catch (e) {
      setError(plainError(e, "The search didn't work. Try again."));
    } finally {
      setFinding(false);
    }
  }

  function remember(next: ReelPrefs) { setPrefs(next); void saveReelPrefs(next); setSheetFor(null); }

  async function addSong() {
    setError(null);
    try {
      const [info] = await pickFiles(['audio'], false);
      if (!info) return;
      const s = audioSourceFrom(info);
      if (!s) return setError('That file has no sound. Pick a music or sound file.');
      setSong(s);
    } catch (e) { setError(say(e)); }
  }

  async function make() {
    setError(null);
    if (!planned || !cands) return;
    if (!planned.ok) return setError(planned.reason);
    setStarting(true);
    setPlaying(false);
    try {
      const name = title.trim() || 'Reel';
      const ready = planReel(reelPhotos(cands, picks, frame, edits, await freshCopies(copiesNeeded(cands, picks, frame, edits), makeCopy)), options);
      if (!ready.ok) return setError(ready.reason);
      const [id] = await startJobs([{ info: { id: picks[0], name } as MediaInfo, plan: ready.plan }]);
      setJobId(id);
      setDeputy(null);
    } catch (e) { setError(say(e)); } finally { setStarting(false); }
  }

  async function stop() {
    if (!jobId) return;
    try { await DesignMedia.cancel(jobId); } catch (e) { setError(say(e)); }
  }

  async function sendToNexus() {
    setNexusNote(null);
    try {
      setNexusNote(NEXUS_TEXT[await DesignMedia.sendToNexus(picks.slice(0, 10))]);
    } catch (e) { setNexusNote(plainError(e, 'Nexus could not be opened. Try again.')); }
  }

  async function askDeputy() {
    const draft = deputyDraft(target, caption, app, output?.name ?? '');
    if (!draft.ok) return setDeputy({ tone: 'danger', text: draft.reason });
    setAsking(true);
    try {
      setDeputy(DEPUTY_TEXT[await DesignMedia.proposeDeputyTask(draft.extras.task, draft.extras.apps ?? [])]);
    } catch (e) { setDeputy({ tone: 'danger', text: plainError(e, 'Deputy could not be opened. Try again.') }); } finally { setAsking(false); }
  }

  const output = job?.state === 'done' ? job.outputs[0] : undefined;
  const busy = !!job && isBusy(job);
  const summary = picked ? leftOutText(leftOutSummary(picked.leftOut)) : null;
  const sheetPhoto = sheetFor ? byUri.get(sheetFor) : undefined;
  const sheetIndex = sheetFor ? picks.indexOf(sheetFor) : -1;
  const sheetEdit: PhotoEdit = (sheetFor && edits[sheetFor]) || {};
  const sheetTurn: Turn = sheetEdit.turn ?? 0;
  const mark = sheetPhoto && sheetEdit.focus ? markAt(sheetEdit.focus, SHEET_SIDE, sheetPhoto, sheetTurn) : null;
  const editPhoto = (e: PhotoEdit) => { if (sheetFor) setEdits(all => ({ ...all, [sheetFor]: { ...all[sheetFor], ...e } })); };
  const swaps = sheetFor && picked && cands ? swapChoices(cands, { ...picked, picks }, sheetFor, undefined, removed) : [];
  const leftPhoto = leftFor ? picked?.leftOut.find(l => l.uri === leftFor) : undefined;
  const nexusHint = picks.length ? nexusProblem(Math.min(10, picks.length)) : null;
  const previewH = Math.min(420, (width - 2 * space.lg) * (planned?.ok ? planned.plan.height / planned.plan.width : 16 / 9));
  const kindLabel = sheetPhoto ? lookKind(sheetPhoto) : null;
  const choices = prefs.folders.length + prefs.kinds.length + prefs.like.length;
  const sections = reelSections({ searched: !!(cands && picked), picks: picks.length, leftOut: picked?.leftOut.length ?? 0, choices });

  return (
    <Screen scroll>
      <Button label="Back" variant="ghost" onPress={() => router.back()} />
      <Header title="Make a reel from my photos" subtitle={reelIntro(BUNDLED_SONGS.length)} />

      <Field
        label="What should the reel show?"
        placeholder="last weekend, the beach trip, Eid"
        value={query}
        onChangeText={setQuery}
        onSubmitEditing={() => { void find(); }}
        returnKeyType="search"
        hint="Words find photos by what is in them. Dates, like last weekend or March, keep photos taken then."
      />
      {chips.length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
          {chips.map(ch => (
            <Button key={ch.query} label={ch.label} variant="secondary" size="sm" accessibilityHint={`Finds the ${ch.count} photos from then`} onPress={() => { setQuery(ch.query); void find(ch.query); }} />
          ))}
        </View>
      ) : null}
      <Button label="Find photos" busy={finding} onPress={() => { void find(); }} accessibilityHint="Looks through your photos on this phone" />
      {error ? <Notice tone="danger">{error}</Notice> : null}

      {sections.noPhotos ? (
        <Notice tone="warn" title="No photos for a reel">
          {summary ?? 'Try other words or dates. On the Photos tab, check that Design Editor may see your photos.'}
          {sections.never ? ' Photos you chose never to pick may be the reason: tap Forget below to bring them back.' : ''}
        </Notice>
      ) : null}

      {picked && sections.group ? (
        <Group title={about} footer={sections.grid ? [`${picks.length} photos in the reel. Tap one to swap, move or remove it.`, summary].filter(Boolean).join(' ') : undefined}>
          {sections.grid && picked.short ? <Notice tone="warn">Only a few good photos matched, so the reel is shorter.</Notice> : null}
          {sections.grid ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
              {picks.map((u, i) => (
                <Tile
                  key={u} uri={u} size={tile} badge={`${i + 1}`}
                  label={tileLabel(i, picks.length, byUri.get(u) ? whyPicked(byUri.get(u)!, ctx, forced.includes(u)) : '')}
                  hint="Opens swap, move and remove" onPress={() => setSheetFor(u)}
                />
              ))}
            </View>
          ) : null}
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            {sections.grid ? (
              <View style={{ flex: 1 }}><Button label="Pick others" variant="secondary" block onPress={() => { setOrder(null); setKeep(null); setSeed(s => s + 1); }} accessibilityHint="Picks a different mix of your best photos" /></View>
            ) : null}
            {sections.leftOut ? (
              <View style={{ flex: 1 }}><Button label={showLeft ? 'Hide left out' : `Show left out (${picked.leftOut.length})`} variant="secondary" block onPress={() => setShowLeft(v => !v)} /></View>
            ) : null}
          </View>
          {showLeft && sections.leftOut ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
              {picked.leftOut.map(l => (
                <Tile key={l.uri} uri={l.uri} size={tile} dim label={REASON_TEXT[l.reason]} hint="Opens Use it anyway" onPress={() => setLeftFor(l.uri)} />
              ))}
            </View>
          ) : null}
          {showLeft && sections.leftOut ? cleanupLinks(picked.leftOut).map(link => (
            <Row
              key={link.kind}
              title={link.title}
              subtitle={link.subtitle}
              onPress={() => router.push({ pathname: '/cleanup/[kind]', params: { kind: link.kind } })}
              accessibilityHint="Opens Clean up, where you choose what to remove"
            />
          )) : null}
          {sections.never ? (
            <Row
              title="Photos you never pick"
              subtitle={`${choices} ${choices === 1 ? 'choice' : 'choices'}, kept on this phone`}
              trailing={<Button label="Forget" variant="ghost" size="sm" onPress={() => { setPrefs(EMPTY_PREFS); void forgetReelPrefs(); }} accessibilityHint="Lets the reel pick those photos again" />}
            />
          ) : null}
        </Group>
      ) : null}

      {picks.length ? (
        <Group title="Style" footer={planned?.ok ? `${timeText(planned.lengthS)}, ${planned.plan.width} x ${planned.plan.height} at ${planned.plan.fps} fps.` : undefined}>
          <Segmented options={PRESET_OPTIONS} value={preset} onChange={p => { setPreset(p); setFps(null); setOrder(null); }} accessibilityLabel="Style" />
          <Text tone="muted">{preset === 'calm' ? 'Slow moves and soft fades.' : preset === 'upbeat' ? 'Quick cuts, slides and zooms.' : 'Slow pushes, soft fades and a film look.'}</Text>
          <Segmented options={LENGTHS} value={length} onChange={l => { setLength(l); setOrder(null); setKeep(null); }} accessibilityLabel="Length" />
          <Segmented options={SIZE_OPTIONS} value={size} onChange={s => { setSize(s); setCopies({}); }} accessibilityLabel="Shape" />
          <Segmented options={FPS} value={fps ?? (`${PRESETS[preset].fps}` as FpsKey)} onChange={setFps} accessibilityLabel="Frame rate" />
          <Field label="Title" placeholder="No title" value={title} onChangeText={setTitle} maxLength={40} hint="Shown over the first photo. Leave it empty for none." />
          {song ? (
            <>
              <Row title={song.name} subtitle={`Music, ${timeText(song.durationS)}. ${planned?.ok && planned.plan.music.length > 1 ? 'It starts again to fill the reel, and fades in and out.' : 'It fades in and out with the reel.'}`} trailing={<Button label="Remove" variant="ghost" size="sm" onPress={() => setSong('none')} />} />
              {beatText ? <Text tone="muted" accessibilityLiveRegion="polite">{beatText}</Text> : null}
              {grid ? (
                <Segmented options={MUSIC_START} value={musicStart} onChange={setMusicStart} accessibilityLabel="Music starts" />
              ) : null}
            </>
          ) : (
            <Text tone="muted">No music yet. Without a song, the reel is saved with no sound.</Text>
          )}
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <View style={{ flex: 1 }}><Button label="Music from this phone" variant="secondary" block onPress={() => { void addSong(); }} /></View>
            <View style={{ flex: 1 }}><Button label={songsOpen ? 'Hide free songs' : 'Free songs'} variant="secondary" block onPress={() => setSongsOpen(o => !o)} accessibilityHint="Shows the songs in this app and a search for more" /></View>
          </View>
          {songsOpen ? <FreeSongs onPick={async s => { setSong(s); setSongsOpen(false); }} /> : null}

          {planned && !planned.ok ? <Notice tone="warn">{planned.reason}</Notice> : null}
          {planJson && !previewBroken ? (
            <CompositionView
              plan={planJson}
              playing={playing}
              onEnded={() => setPlaying(false)}
              onError={previewFailed}
              accessibilityLabel="Preview of your reel"
              style={{ height: previewH, borderRadius: radius.control, overflow: 'hidden', backgroundColor: c.raised }}
            />
          ) : (
            <View style={{ minHeight: 120, borderRadius: radius.control, backgroundColor: c.raised, justifyContent: 'center', padding: space.md, gap: space.sm }}>
              <Text tone="muted" align="center">{previewBroken ? 'The preview cannot play here, so here is the reel shot by shot. Making the reel may still work.' : 'Getting the preview ready…'}</Text>
              {story.map((s, i) => (
                <View key={`${i}-${s.uri}`} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }} accessible accessibilityLabel={s.label}>
                  <Image source={{ uri: s.uri }} resizeMethod="resize" resizeMode="cover" style={{ width: 48, height: 48, borderRadius: radius.control, opacity: s.title ? 0.6 : 1 }} />
                  <Text variant="caption" style={{ flex: 1 }}>{s.label}</Text>
                </View>
              ))}
            </View>
          )}
          <Button label={playing ? 'Pause' : 'Play the preview'} variant="secondary" block disabled={!planJson || previewBroken || busy} onPress={() => setPlaying(p => !p)} />

          {busy ? (
            <View style={{ gap: space.sm }}>
              <Text>{job?.state === 'running' ? 'Making your reel' : 'Your reel is waiting in the Queue'}</Text>
              <Progress value={job?.state === 'running' ? job.progress : null} />
              <Button label="Stop" variant="secondary" tone="danger" block onPress={() => { void stop(); }} accessibilityHint="Stops making the reel; nothing is saved" />
            </View>
          ) : (
            <Button label="Make the reel" busy={starting} disabled={!planned?.ok} onPress={() => { void make(); }} accessibilityHint="Makes the video on this phone and saves it with your videos" />
          )}
          {job?.state === 'failed' ? <Notice tone="danger" title="The reel was not made">{job.error ?? 'Try again.'}</Notice> : null}
          {job?.state === 'cancelled' ? <Notice>Making your reel stopped. Nothing was saved.</Notice> : null}
        </Group>
      ) : null}

      {output ? (
        <Group title="Your reel is ready" footer="It is saved in your Movies folder, under Design Editor.">
          {output.note ? <Notice tone="warn">{output.note}</Notice> : null}
          <Row title={output.name} onPress={() => { DesignMedia.open(output.ref).catch(e => setError(say(e))); }} accessibilityHint="Plays the reel" />
          <Button label="Share" variant="secondary" block onPress={() => { DesignMedia.share(output.ref).catch(e => setError(say(e))); }} />
          <Button
            label={`Make another version: ${PRESETS[NEXT_PRESET[preset]].label}`}
            variant="secondary" block onPress={makeAnother}
            accessibilityHint="Uses the same photos in another style; this reel stays saved"
          />
          <Field label="Send it to" placeholder="the Family group on WhatsApp" value={target} onChangeText={setTarget} />
          <Field label="Caption" placeholder="Optional" value={caption} onChangeText={setCaption} />
          {DEPUTY_APPS.map(a => (
            <Row
              key={a.label}
              title={a.label}
              trailing={app === a.key ? <Pill label="Chosen" tone="accent" /> : undefined}
              onPress={() => setApp(a.key)}
              accessibilityHint={`Deputy uses ${a.label}`}
            />
          ))}
          <Button label="Send it with Deputy" busy={asking} onPress={() => { void askDeputy(); }} accessibilityHint="Opens a draft in Deputy; nothing is sent until you start it there" />
          <Text tone="muted">Deputy opens a draft with your words. Nothing is sent until you tap Start in Deputy, and it asks you again before it sends.</Text>
          {deputy ? <Notice tone={deputy.tone}>{deputy.text}</Notice> : null}
          <Button label="Send the photos to Nexus" variant="secondary" block disabled={!!nexusHint} onPress={() => { void sendToNexus(); }} accessibilityHint="Opens Nexus, which asks before it adds up to 10 of the reel's photos" />
          {nexusNote ? <Notice>{nexusNote}</Notice> : null}
        </Group>
      ) : null}

      <Sheet visible={!!sheetPhoto} onClose={() => setSheetFor(null)} title={sheetIndex >= 0 ? `Photo ${sheetIndex + 1} of ${picks.length}` : 'Photo'}>
        {sheetPhoto ? (
          <View style={{ gap: space.sm }}>
            <Pressable
              onPress={e => editPhoto({ focus: focusAt(e.nativeEvent.locationX, e.nativeEvent.locationY, SHEET_SIDE, sheetPhoto, sheetTurn) })}
              accessibilityRole="imagebutton"
              accessibilityLabel="The photo"
              accessibilityHint="Tap the part to keep in view"
              style={{ width: SHEET_SIDE, height: SHEET_SIDE, alignSelf: 'center', borderRadius: radius.control, overflow: 'hidden', backgroundColor: c.raised }}
            >
              <View pointerEvents="none" style={{ width: SHEET_SIDE, height: SHEET_SIDE }}>
                <Image source={{ uri: sheetPhoto.uri }} resizeMode="contain" style={{ width: SHEET_SIDE, height: SHEET_SIDE, transform: [{ rotate: `${sheetTurn}deg` }] }} accessibilityIgnoresInvertColors />
                {mark ? <View style={{ position: 'absolute', left: mark.x - 14, top: mark.y - 14, width: 28, height: 28, borderRadius: radius.pill, borderWidth: 3, borderColor: c.accent }} /> : null}
              </View>
            </Pressable>
            <Text variant="caption" tone="muted" align="center">Tap the part to keep in view.</Text>
            <View style={{ flexDirection: 'row', gap: space.sm }}>
              <View style={{ flex: 1 }}><Button label="Rotate" variant="secondary" block onPress={() => editPhoto({ turn: ((sheetTurn + 90) % 360) as Turn })} accessibilityHint="Turns the photo a quarter turn to the right in this reel; the photo on your phone stays as it is" /></View>
              <View style={{ flex: 1 }}><Button label="Undo changes" variant="secondary" block disabled={!sheetTurn && !sheetEdit.focus} onPress={() => editPhoto({ turn: 0, focus: undefined })} accessibilityHint="Shows the photo as it was" /></View>
            </View>
            <View style={{ flexDirection: 'row', gap: space.sm }}>
              <View style={{ flex: 1 }}><Button label="Earlier" variant="secondary" block disabled={sheetIndex <= 0} onPress={() => edit(p => movePick(p, sheetPhoto.uri, -1))} accessibilityHint="Moves this photo one place earlier" /></View>
              <View style={{ flex: 1 }}><Button label="Later" variant="secondary" block disabled={sheetIndex >= picks.length - 1} onPress={() => edit(p => movePick(p, sheetPhoto.uri, 1))} accessibilityHint="Moves this photo one place later" /></View>
            </View>
            <Button label="Remove from this reel" variant="secondary" tone="danger" block onPress={() => { const u = sheetPhoto.uri; setRemoved(r => [...r, u]); setForced(f => f.filter(x => x !== u)); if (keep) edit(p => p.filter(x => x !== u)); setSheetFor(null); }} />
            {swaps.length ? (
              <>
                <Text variant="caption" tone="muted">Swap for another photo from the same time</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
                  {swaps.map(u => (
                    <Tile key={u} uri={u} size={tile * 0.9} label="Another photo" hint="Puts this photo in its place" onPress={() => {
                      edit(p => swapPick(p, sheetPhoto.uri, u));
                      setForced(f => [...f.filter(x => x !== sheetPhoto.uri), u]);
                      setRemoved(r => [...r, sheetPhoto.uri]);
                      setSheetFor(u);
                    }} />
                  ))}
                </View>
              </>
            ) : null}
            <Text variant="caption" tone="muted">Never pick photos like this</Text>
            {kindLabel ? <Row title={NEVER_KIND[kindLabel].label} onPress={() => remember(neverKind(prefs, NEVER_KIND[kindLabel].kind))} /> : null}
            {sheetPhoto.folder && folderOf(sheetPhoto.folder) !== 'DCIM/Camera' ? (
              <Row title={`Never pick from ${folderName(sheetPhoto.folder)}`} onPress={() => remember(neverFolder(prefs, folderOf(sheetPhoto.folder)))} />
            ) : null}
            {sheetPhoto.vec ? <Row title="Never pick photos that look like this one" onPress={() => remember(neverLike(prefs, sheetPhoto.vec!))} /> : null}
          </View>
        ) : null}
      </Sheet>

      <Sheet visible={!!leftPhoto} onClose={() => setLeftFor(null)} title="Left out">
        {leftPhoto ? (
          <View style={{ gap: space.sm }}>
            <Image source={{ uri: leftPhoto.uri }} resizeMode="contain" style={{ width: '100%', height: 200, borderRadius: radius.control, backgroundColor: c.raised }} accessibilityIgnoresInvertColors />
            <Text>{REASON_TEXT[leftPhoto.reason]}</Text>
            <Button label="Use it anyway" block onPress={() => { const u = leftPhoto.uri; setForced(f => [...f, u]); setRemoved(r => r.filter(x => x !== u)); if (keep) edit(p => [...p, u]); setLeftFor(null); }} accessibilityHint="Puts this photo in the reel" />
          </View>
        ) : null}
      </Sheet>
    </Screen>
  );
}
