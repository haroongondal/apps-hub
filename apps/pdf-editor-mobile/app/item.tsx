import { locatorLabel, sourceLabel, type Idea, type Job, type MinutesAction, type MinutesPoint, type SavedMinutes, type Segment } from '@apps-hub/knowledge-core';
import type { Item, ItemSource, PlaceReminder } from '@apps-hub/library-core';
import { Button, confirmAction, Field, Group, Header, Notice, Pill, Progress, RecordMenu, Row, Screen, Segmented, space, Text, useTheme } from '@apps-hub/ui';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Alert, View } from 'react-native';

import { IconButton } from '../src/library/icon-button';
import { openItem } from '../src/library/open-item';
import { openLibrary } from '../src/library/open-library';
import { NameSheet } from '../src/library/sheets';
import { itemFile } from '../src/library/paths';
import { acceptResult, nextRequestId } from '../src/library/read-order';
import { errorMessage, useDebounced } from '../src/library/use-library';
import { addTodoExtras, proposeTaskExtras } from '../src/nexus/action-links';
import { addMedicineExtras } from '../src/nexus/medicine';
import { hubState, phoneOffline } from '../src/nexus/ai';
import { MINUTES_FOOTER, MINUTES_HINT, MINUTES_REPLACE } from '../src/nexus/consent-copy';
import { actionDetail, actionDue, dayText, noteDates, saidAt, type ActionDue } from '../src/nexus/due';
import { HubNotice } from '../src/nexus/hub-notice';
import type { HubState } from '../src/nexus/hub-state';
import { saveNote, saveTick } from '../src/nexus/capture';
import { checkItems, toggleItem } from '../src/nexus/checklist';
import { audioFile, languageFile, writtenAt } from '../src/nexus/content';
import { canRetry, jobLabel, minutesDetail, actionError, missingLine, seekTo, sourceText } from '../src/nexus/labels';
import { isMakingMinutes, makeMinutes } from '../src/nexus/minutes';
import { AddAllButton, SendButtons } from '../src/nexus/send-buttons';
import { PickDate } from '../src/nexus/pick-date';
import { ideaLinks } from '../src/nexus/stream-ux';
import { minutesText, transcriptText } from '../src/nexus/share-text';
import { TextActions } from '../src/nexus/text-actions';
import { dueFor, dueText, type QuickPick } from '../src/nexus/today';
import {
  canTranscribeAgain,
  LANGUAGE_OPTIONS,
  readLanguage,
  saveLanguage,
  transcribeAgainMessage,
  type LanguageChoice,
} from '../src/nexus/transcribe-language';
import { refreshTodayShare } from '../src/nexus/today-share';
import { enqueue, keepOut, kick, onQueueChange, openKnowledge, takeBack } from '../src/nexus/worker';
import { describePlace } from '../src/places/describe';
import { PlaceSheet } from '../src/places/place-sheet';
import { removePlaceReminder } from '../src/places/sync';

interface Loaded {
  offline: boolean;
  item: Item;
  job: Job | null;
  found: { ideas: number; links: number };
  ideas: Idea[];
  /** Set once the owner has edited or deleted an idea. */
  ownIdeas: { textChanged: boolean } | null;
  segments: Segment[];
  related: Item[];
  ai: HubState;
  places: PlaceReminder[];
  keptOut: boolean;
  minutes: SavedMinutes | null;
  makingMinutes: boolean;
  source: ItemSource | null;
  due: number | null;
  /** Dates read from a note's own words. */
  offer: number[];
  /** When it was written or recorded, or null when nobody knows. */
  written: number | null;
  now: number;
  language: LanguageChoice;
}

const SAVE_MS = 800;
const IDEAS_CHANGED = 'The ideas were read again since this page showed them. Try again.';
const REINDEX_MS = 5000; // PRD FR-1: re-index a note after 5 s without typing

function NoteEditor({ item, due, written, now, onSaved }: { item: Item; due: number | null; written: number | null; now: number; onSaved: () => void }) {
  const { c } = useTheme();
  const [text, setText] = useState<string | null>(null);
  const latest = useRef<string | null>(null);
  const saved = useRef<string | null>(null);
  const indexed = useRef<string | null>(null);
  latest.current = text;
  const toSave = useDebounced(text, SAVE_MS);
  const toIndex = useDebounced(text, REINDEX_MS);

  useEffect(() => {
    const file = itemFile(item.id, 'note.md');
    void (file.exists ? file.text() : Promise.resolve('')).then((t) => {
      saved.current = t;
      indexed.current = t;
      setText(t);
    });
  }, [item.id]);
  useEffect(() => {
    if (toSave === null || toSave === saved.current) return;
    saved.current = toSave;
    saveNote(item, toSave)
      .then(onSaved)
      .catch((err) => Alert.alert('Could not save the note', errorMessage(err)));
  }, [toSave, item, onSaved]);
  useEffect(() => {
    if (toIndex === null || toIndex === indexed.current) return;
    indexed.current = toIndex;
    void enqueue(item.id);
  }, [toIndex, item.id]);
  useEffect(
    () => () => {
      // Leaving inside the debounce windows must not drop the last edit or its re-index.
      const last = latest.current;
      if (last === null) return;
      const save = last === saved.current ? Promise.resolve() : saveNote(item, last);
      void save.then(() => (last === indexed.current ? undefined : enqueue(item.id))).catch((err) => console.warn('Could not save the note', err));
    },
    [item],
  );

  if (text === null) return null;
  const tick = (line: number) => {
    const next = toggleItem(text, line);
    setText(next);
    if (text !== saved.current) return; // typed a moment ago and not saved yet: the save that is coming takes the tick along
    saved.current = next;
    saveTick(item.id, next).catch((err) => {
      saved.current = text;
      Alert.alert('Could not save the note', errorMessage(err));
    });
  };
  const boxes = checkItems(text);
  return (
    <>
      {boxes.length ? (
        <Group title="Checklist" footer={`${boxes.filter((b) => b.done).length} of ${boxes.length} done`}>
          {boxes.map((b) => (
            <Row
              key={b.line}
              leading={<Ionicons name={b.done ? 'checkbox' : 'square-outline'} size={24} color={b.done ? c.accent : c.muted} />}
              title={<Text tone={b.done ? 'muted' : 'text'} style={b.done ? { textDecorationLine: 'line-through' } : undefined}>{b.text}</Text>}
              onPress={() => tick(b.line)}
              accessibilityLabel={b.text}
              accessibilityState={{ checked: b.done }}
              accessibilityHint={b.done ? 'Clears the box' : 'Ticks the box'}
            />
          ))}
        </Group>
      ) : null}
      <Field label="Note" value={text} onChangeText={setText} multiline textAlignVertical="top" style={{ minHeight: 200, paddingVertical: space.md }} />
      <SendButtons
        inflow={addTodoExtras({ text, minutesLabel: 'From a Nexus note', dueAt: due ?? noteDates(text, written, now).sure })}
        deputy={proposeTaskExtras({ text })}
      />
    </>
  );
}

const PICKS: { pick: QuickPick; label: string }[] = [
  { pick: 'today', label: 'Today' },
  { pick: 'tomorrow', label: 'Tomorrow' },
  { pick: 'week', label: 'In a week' },
];

function DueRow({ due, offer, now, onPick }: { due: number | null; offer: number[]; now: number; onPick: (dueAt: number | null) => void }) {
  return (
    <Group title="Due" footer={due === null && offer.length ? 'The first dates are read from the note.' : undefined}>
      <Row title={due === null ? 'No due date' : dueText(due, now)}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          {due === null ? offer.map((at) => <Button key={at} label={dayText(at, now)} size="sm" onPress={() => onPick(at)} />) : null}
          {PICKS.map((p) => (
            <Button key={p.pick} label={p.label} size="sm" variant="secondary" onPress={() => onPick(dueFor(p.pick, Date.now()))} />
          ))}
          <PickDate from={due ?? now} onPick={onPick} />
          {due === null ? null : <Button label="Clear" size="sm" variant="ghost" onPress={() => onPick(null)} />}
        </View>
      </Row>
    </Group>
  );
}

function MinutesSection({
  item,
  segments,
  saved,
  making,
  ai,
  playFrom,
}: {
  item: Item;
  segments: Segment[];
  saved: SavedMinutes | null;
  making: boolean;
  ai: HubState;
  playFrom: (sec: number) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [now] = useState(Date.now);
  // shortcut: a date chosen here lasts while the screen is open; keep it with the minutes if people come back to add tasks later.
  const [picked, setPicked] = useState<{ madeAt: number; at: Record<number, number> }>({ madeAt: 0, at: {} });
  const chosen = picked.madeAt === saved?.madeAt ? picked.at : {};
  const written = writtenAt(item);
  const dues = (saved?.minutes.actions ?? []).map((a, i): ActionDue =>
    chosen[i] ? { dueAt: chosen[i], ask: null } : actionDue(a, saidAt(written ?? item.createdAt, segments, seekTo(a)), written !== null),
  );
  // Kept on screen at once, and with the minutes for the next visit.
  const [added, setAdded] = useState<number | null>(null);
  const markAdded = () => {
    if (!saved) return;
    setAdded(saved.madeAt);
    openKnowledge()
      .then((kn) => kn.markAdded(item.id, saved.madeAt))
      .catch((err) => console.warn('Could not remember that the tasks were added', err));
  };
  const pick = (i: number, at: number) => saved && setPicked({ madeAt: saved.madeAt, at: { ...chosen, [i]: at } });
  const make = () => {
    setError(null);
    makeMinutes(item.id).catch((err) => setError(actionError(err)));
  };
  const again = () =>
    confirmAction({
      title: 'Replace these minutes?',
      message: MINUTES_REPLACE,
      confirmLabel: 'Replace',
      onConfirm: make,
    });
  const point = (p: MinutesPoint | MinutesAction, i: number, detail = minutesDetail(p)) => (
    <Row
      key={i}
      title={<Text>{p.text}</Text>}
      subtitle={detail}
      onPress={() => playFrom(seekTo(p))}
      accessibilityHint="Plays the recording from where this was said"
    />
  );
  const todo = (a: MinutesAction, i: number) => ({ text: a.text, minutesLabel: `From the minutes of ${item.title}`, owner: a.owner, spokenDue: a.due, dueAt: dues[i].dueAt });
  const action = (a: MinutesAction, i: number) => (
    <View key={i}>
      {point(a, i, actionDetail(a, dues[i].dueAt, now))}
      <View style={{ paddingHorizontal: space.lg, paddingBottom: space.md, gap: space.sm }}>
        {dues[i].ask ? (
          <>
            <Text tone="muted">{`Which day is “${a.due}”?`}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              {dues[i].ask.map((at) => (
                <Button key={at} label={dayText(at, now)} size="sm" variant="secondary" onPress={() => pick(i, at)} />
              ))}
              <PickDate from={now} onPick={(at) => pick(i, at)} />
            </View>
          </>
        ) : null}
        <SendButtons
          inflow={addTodoExtras(todo(a, i))}
          deputy={proposeTaskExtras({ text: a.text })}
          medicine={addMedicineExtras({ text: a.text, minutesLabel: `From the minutes of ${item.title}` })}
        />
      </View>
    </View>
  );
  const found = saved ? saved.minutes.decisions.length + saved.minutes.actions.length : 0;

  return (
    <>
      <Group
        title="Minutes"
        footer={
          saved
            ? undefined
            : MINUTES_FOOTER
        }
      >
        {saved ? <Row title={<Text selectable>{saved.minutes.summary}</Text>} /> : null}
        {making ? (
          <Row title="Making minutes…">
            <Progress value={null} />
          </Row>
        ) : null}
      </Group>
      <HubNotice state={ai} />
      {error && ai === 'ready' ? (
        <Notice tone="warn" title="Couldn't make the minutes">
          {error}
        </Notice>
      ) : null}
      {saved?.stale ? <Notice tone="warn">The transcript changed after these minutes were made. Make them again to match it.</Notice> : null}
      {saved?.minutes.missing?.length && !making ? (
        <Notice
          tone="warn"
          title="Part of the recording is missing"
          action={<Button label="Try the missing part again" size="sm" variant="secondary" onPress={make} accessibilityHint={MINUTES_HINT} />}
        >
          {`These minutes leave out ${missingLine(saved.minutes.missing)}. The rest is complete.`}
        </Notice>
      ) : null}
      {saved && found === 0 ? <Text tone="muted">No decisions or action items were found.</Text> : null}
      {saved?.minutes.decisions.length ? (
        <Group title="Decisions" footer="Tap one to play from where it was said.">
          {saved.minutes.decisions.map((d, i) => point(d, i))}
        </Group>
      ) : null}
      {saved ? <AddAllButton todos={saved.minutes.actions.map(todo)} undated={dues.filter((d) => d.ask).length} added={added === saved.madeAt || saved.added} onAdded={markAdded} /> : null}
      {saved?.minutes.actions.length ? <Group title="Action items">{saved.minutes.actions.map(action)}</Group> : null}
      {saved ? <TextActions title="Minutes" text={() => minutesText(item.title, saved.minutes)} /> : null}
      {making ? null : saved ? (
        <Button label="Make minutes again" variant="secondary" onPress={again} />
      ) : (
        <Button label="Make minutes" onPress={make} accessibilityHint={MINUTES_HINT} />
      )}
    </>
  );
}

function Recording({
  item,
  segments,
  at,
  minutes,
}: {
  item: Item;
  segments: Segment[];
  at: number | null;
  minutes?: (playFrom: (sec: number) => void) => ReactNode;
}) {
  const player = useAudioPlayer(audioFile(item.id).file.uri);
  const status = useAudioPlayerStatus(player);
  const sought = useRef(false);
  const playFrom = useCallback(
    (sec: number) => {
      void player.seekTo(sec).then(() => player.play());
    },
    [player],
  );
  useEffect(() => {
    if (at !== null && status.isLoaded && !sought.current) {
      sought.current = true;
      playFrom(at);
    }
  }, [at, status.isLoaded, playFrom]);

  return (
    <>
      <Button
        label={status.playing ? 'Pause' : 'Play'}
        onPress={() => {
          if (status.playing) player.pause();
          else if (status.didJustFinish || (status.duration > 0 && status.currentTime >= status.duration - 0.05)) playFrom(0); // ExoPlayer won't restart from the end
          else player.play();
        }}
      />
      {minutes?.(playFrom)}
      {segments.length ? (
        <Group title="Transcript" footer="Tap a line to play from there.">
          {segments.map((s, i) => (
            <Row
              key={i}
              title={<Text>{s.text}</Text>}
              subtitle={locatorLabel(s.locator)}
              onPress={() => s.locator && 'startSec' in s.locator && playFrom(s.locator.startSec)}
              accessibilityHint="Plays the recording from this line"
            />
          ))}
        </Group>
      ) : null}
      {segments.length ? <TextActions title="Transcript" text={() => transcriptText(item.title, segments)} /> : null}
    </>
  );
}

export default function ItemScreen() {
  const params = useLocalSearchParams<{ id: string; at?: string }>();
  const [data, setData] = useState<Loaded | null>(null);
  const [missing, setMissing] = useState(false);
  const [placeOpen, setPlaceOpen] = useState(false);
  const [editing, setEditing] = useState<Idea | null>(null);

  // The queue changes many times a second while Nexus works, so several loads can be in flight: only the newest may show.
  const latest = useRef(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const load = useCallback(async () => {
    const mine = nextRequestId(latest);
    try {
      const kn = await openKnowledge();
      const item = await kn.lib.getItem(params.id);
      if (!item) {
        if (acceptResult(latest.current, mine)) setMissing(true);
        return;
      }
      const job = await kn.job(item.id);
      const source = await kn.lib.sourceOf(item.id);
      const now = Date.now();
      const written = source ? null : writtenAt(item);
      const file = itemFile(item.id, 'note.md');
      const text = item.kind === 'note' && !source && file.exists ? await file.text() : '';
      const next: Loaded = {
        item,
        job,
        found: await kn.summary(item.id),
        ideas: await kn.ideas(item.id),
        ownIdeas: await kn.editedIdeas(item.id),
        segments: item.kind === 'note' && !source ? [] : await kn.segmentsOf(item.id),
        related: (await kn.related(item.id)).map((r) => r.item),
        ai: await hubState(),
        offline: phoneOffline(),
        places: await kn.lib.listReminders(item.id),
        keptOut: await kn.isExcluded(item.id),
        minutes: item.kind === 'audio' ? await kn.minutes(item.id) : null,
        makingMinutes: isMakingMinutes(item.id),
        source,
        due: source ? null : await kn.lib.getDue(item.id),
        offer: noteDates(text, written, now).offer,
        written,
        now,
        language: item.kind === 'audio' ? await readLanguage(languageFile(item.id)) : 'auto',
      };
      if (!acceptResult(latest.current, mine)) return;
      setData(next);
      setLoadError(null);
    } catch (err) {
      if (acceptResult(latest.current, mine)) setLoadError(errorMessage(err));
    }
  }, [params.id]);
  useEffect(() => {
    void load();
    const stop = onQueueChange(() => void load());
    return () => {
      stop();
      nextRequestId(latest); // nothing still in flight lands after leaving
    };
  }, [load]);

  const close = <IconButton icon="close" label="Close" onPress={() => router.back()} />;
  if (missing) {
    return (
      <Screen scroll>
        <Header title="Not found" trailing={close} />
        <Notice tone="danger">This item is no longer in your library.</Notice>
      </Screen>
    );
  }
  if (!data) {
    return loadError === null ? (
      <Screen>{null}</Screen>
    ) : (
      <Screen scroll>
        <Header title="Couldn't open this item" trailing={close} />
        <Notice tone="danger">{loadError}</Notice>
        <Button label="Try again" onPress={() => void load()} />
      </Screen>
    );
  }
  const { item, job } = data;
  const status = jobLabel(job, item.kind, data.ai, data.found, data.keptOut, data.offline);
  const retry = async () => {
    await (await openKnowledge()).retry(item.id);
    await kick();
  };
  const at = params.at ? Number(params.at) : null;
  const subtitle = data.source ? sourceLabel(data.source) : data.due === null ? null : dueText(data.due, Date.now());
  const setDue = async (dueAt: number | null) => {
    try {
      await (await openLibrary()).setDue(item.id, dueAt);
      await refreshTodayShare();
      await load();
    } catch (err) {
      Alert.alert('Could not set the due date', errorMessage(err));
    }
  };
  const changeNexus = async () => {
    try {
      await (data.keptOut ? takeBack(item.id) : keepOut(item.id));
    } catch (err) {
      Alert.alert('Could not change Nexus for it', errorMessage(err));
    }
  };
  const change = async (title: string, work: (kn: Awaited<ReturnType<typeof openKnowledge>>) => Promise<unknown>) => {
    try {
      await work(await openKnowledge());
    } catch (err) {
      Alert.alert(title, errorMessage(err));
    }
    await load();
  };
  const findAgain = () =>
    confirmAction({
      title: 'Replace your edited ideas?',
      message: 'The ideas you changed or deleted are replaced by new ones read from this item.',
      confirmLabel: 'Replace',
      onConfirm: () =>
        void change('Could not find the ideas again', async (kn) => {
          await kn.findIdeasAgain(item.id);
          await kick();
        }),
    });
  // Used by the next transcription of this recording, and by Transcribe again.
  const setLanguage = async (choice: LanguageChoice) => {
    try {
      await saveLanguage(languageFile(item.id), choice);
      await load();
    } catch (err) {
      Alert.alert('Could not save the language', errorMessage(err));
    }
  };
  // The text stage replaces the transcript only once the new one is back, so a failed run keeps the old one.
  const transcribeAgain = () =>
    Alert.alert('Transcribe again?', transcribeAgainMessage(data.language), [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Transcribe again', onPress: () => void enqueue(item.id).then(load, (err: unknown) => Alert.alert('Could not start the transcription', errorMessage(err))) },
    ]);
  const removePlace = async (place: PlaceReminder) => {
    try {
      await removePlaceReminder(place.id);
      await load();
    } catch (err) {
      Alert.alert('Could not remove the reminder', errorMessage(err));
    }
  };

  return (
    <Screen scroll>
      {/* The shared Header, but with a limit on the title: a note's is its first line, which the note below shows in full. */}
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space.md, paddingTop: space.sm }}>
        <View style={{ flex: 1, gap: space.xs }}>
          <Text variant="display" accessibilityRole="header" numberOfLines={item.kind === 'note' && !data.source ? 2 : undefined}>
            {item.title}
          </Text>
          {subtitle ? <Text tone="muted">{subtitle}</Text> : null}
        </View>
        {close}
      </View>
      <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center' }}>
        <Pill label={status.label} tone={status.tone} />
        {canRetry(job) ? <Button label="Try again" size="sm" variant="secondary" onPress={() => void retry()} /> : null}
      </View>

      {data.source ? (
        <>
          <Text selectable>{sourceText(data.segments.map((s) => s.text).join('\n\n'))}</Text>
          <Text tone="muted">A copy Nexus kept so you can ask about it. It can&apos;t be edited here.</Text>
          <Button
            label={data.keptOut ? 'Add to Nexus' : 'Keep out of Nexus'}
            variant="secondary"
            onPress={() => (data.keptOut ? void changeNexus() : confirmAction({ title: `Keep \u201c${item.title}\u201d out of Nexus?`, message: 'Its ideas and links are removed. Nexus won\u2019t read it again until you add it back.', confirmLabel: 'Keep out', onConfirm: () => void changeNexus() }))}
          />
        </>
      ) : null}
      {item.kind === 'note' && !data.source ? <NoteEditor
          item={item}
          due={data.due}
          written={data.written}
          now={data.now}
          onSaved={() => {
            void refreshTodayShare(); // a note's title follows its first line, and the title is what other apps see
            void load();
          }}
        /> : null}
      {data.source ? null : <DueRow due={data.due} offer={data.offer} now={data.now} onPick={(d) => void setDue(d)} />}
      {item.kind === 'audio' && !data.keptOut ? (
        <Group title="Language" footer="The language this recording is spoken in. Auto lets the service find it.">
          <Row title="Spoken in">
            <Segmented options={LANGUAGE_OPTIONS} value={data.language} onChange={(c) => void setLanguage(c)} accessibilityLabel="Language of the recording" />
          </Row>
        </Group>
      ) : null}
      {canTranscribeAgain({ kind: item.kind, keptOut: data.keptOut, hasTranscript: data.segments.length > 0, job }) ? (
        <Button label="Transcribe again" variant="secondary" onPress={transcribeAgain} />
      ) : null}
      {item.kind === 'audio' ? (
        <Recording
          item={item}
          segments={data.segments}
          at={Number.isFinite(at) ? at : null}
          minutes={
            data.segments.length && !data.keptOut
              ? (playFrom) => <MinutesSection item={item} segments={data.segments} saved={data.minutes} making={data.makingMinutes} ai={data.ai} playFrom={playFrom} />
              : undefined
          }
        />
      ) : null}
      {item.kind === 'image' ? (
        <>
          <Image
            source={{ uri: itemFile(item.id, 'image.jpg').uri }}
            style={{ width: '100%', aspectRatio: 3 / 4 }}
            contentFit="contain"
            accessibilityLabel={item.title}
          />
          {data.segments.length ? <Text>{data.segments.map((s) => s.text).join('\n')}</Text> : null}
        </>
      ) : null}

      <Group title="Place reminders" footer="Reminders need precise and background location.">
        {data.places.map((p) => (
          <Row
            key={p.id}
            title={describePlace(p)}
            onPress={() =>
              confirmAction({
                title: 'Remove this reminder?',
                message: describePlace(p),
                confirmLabel: 'Remove',
                onConfirm: () => void removePlace(p),
              })
            }
            accessibilityHint="Removes this reminder"
          />
        ))}
        <Row title="Add a place" onPress={() => setPlaceOpen(true)} accessibilityHint="Opens the place reminder form" />
      </Group>
      {placeOpen ? <PlaceSheet item={item} onSaved={() => void load()} onClose={() => setPlaceOpen(false)} /> : null}

      {data.ideas.length ? (
        <Group title="Ideas">
          {data.ideas.map((idea) => {
            const links = idea.task ? ideaLinks(idea.text, item.title, data.source !== null) : null;
            const { dueAt } = actionDue({ text: idea.text, due: null }, data.written ?? data.now, data.written !== null);
            return (
              <View key={idea.id}>
                <Row
                  title={<Text>{idea.text}</Text>}
                  subtitle={idea.locator ? locatorLabel(idea.locator) : undefined}
                  trailing={
                    <RecordMenu
                      title={idea.text}
                      accessibilityLabel={`Edit or delete the idea: ${idea.text}`}
                      actions={[
                        { label: 'Edit', onPress: () => setEditing(idea) },
                        {
                          label: 'Delete',
                          destructive: true,
                          confirmTitle: 'Delete this idea?',
                          confirmMessage: 'Only the idea is deleted. The note, recording or document it came from stays as it is.',
                          onPress: () =>
                            void change('Could not delete the idea', async (kn) => {
                              if (!(await kn.deleteIdea(idea))) throw new Error(IDEAS_CHANGED);
                            }),
                        },
                      ]}
                    />
                  }
                />
                {links ? (
                  <View style={{ paddingHorizontal: space.lg, paddingBottom: space.md }}>
                    <SendButtons inflow={links.inflow && dueAt !== null ? { ...links.inflow, dueAt } : links.inflow} deputy={links.deputy} />
                  </View>
                ) : null}
              </View>
            );
          })}
        </Group>
      ) : null}
      {data.ownIdeas ? (
        <>
          {data.ownIdeas.textChanged ? <Text tone="muted">The text changed since you edited these ideas.</Text> : null}
          <Button label="Find ideas again" variant="secondary" onPress={findAgain} />
        </>
      ) : null}
      {data.related.length ? (
        <Group title="Related">
          {data.related.map((r) => (
            <Row
              key={r.id}
              title={r.title}
              onPress={() => void openItem(r)}
              accessibilityHint="Opens it"
              trailing={
                <RecordMenu
                  title={r.title}
                  actions={[
                    {
                      label: 'Remove link',
                      destructive: true,
                      confirmTitle: `Remove the link to \u201c${r.title}\u201d?`,
                      confirmMessage: 'Both items stay. Nexus won\u2019t show them as related again.',
                      onPress: () => void change('Could not remove the link', (kn) => kn.unlink(item.id, r.id)),
                    },
                  ]}
                />
              }
            />
          ))}
        </Group>
      ) : null}
      {editing ? (
        <NameSheet
          title="Edit idea"
          label="Idea"
          initial={editing.text}
          multiline
          onSubmit={async (text) => {
            if (!(await (await openKnowledge()).editIdea(editing, text))) throw new Error(`${IDEAS_CHANGED} Copy your words first, then close this.`);
            await load();
          }}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </Screen>
  );
}
