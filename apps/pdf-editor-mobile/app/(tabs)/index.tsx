import { foldGone, type ChatTurn, type Job, type LostTurns } from '@apps-hub/knowledge-core';
import type { Item } from '@apps-hub/library-core';
import { Button, Empty, Header, JarvisButton, Notice, Pill, Progress, radius, Screen, Segmented, space, Text, UndoBar, useDeferredDelete, useTheme } from '@apps-hub/ui';
import Ionicons from '@expo/vector-icons/Ionicons';
import { AudioModule, RecordingPresets, setAudioModeAsync, useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { NexusLinks } from 'nexus-links';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, AppState, FlatList, Pressable, ScrollView, TextInput, View } from 'react-native';

import { addActions } from '../../src/library/add-actions';
import { addPdf } from '../../src/library/files';
import { IconButton } from '../../src/library/icon-button';
import { openItem } from '../../src/library/open-item';
import { acceptResult, nextRequestId } from '../../src/library/read-order';
import { flushOnLeave, removalsDone } from '../../src/library/remove-items';
import { removeStored } from '../../src/library/remove-stored';
import { errorMessage } from '../../src/library/use-library';
import { hubState, phoneOffline } from '../../src/nexus/ai';
import { ChatFooter, LostTurnsView, TurnView, useAskChat, useFollow } from '../../src/nexus/ask-chat';
import { jarvisLink } from '../../src/nexus/hub-binding';
import { BusyNotice, HubNotice, OfflineNotice, WaitingNotice } from '../../src/nexus/hub-notice';
import { pauseOf, type HubState } from '../../src/nexus/hub-state';
import { addPhoto, addRecording, captureNote } from '../../src/nexus/capture';
import { canRetry, jobLabel } from '../../src/nexus/labels';
import { currentMeeting, meetingStatus, meetingSupported } from '../../src/nexus/meeting';
import type { MeetingState } from '../../src/nexus/meeting-session';
import { shortcutCapture } from '../../src/nexus/shortcuts';
import { askExamples, bringQuestion, fillIfBlank, runCaught, takeAskWords, takeBeside, type Box, type Mode } from '../../src/nexus/stream-ux';
import { UnsavedMeeting } from '../../src/nexus/unsaved-meeting';
import { kick, onQueueChange, openKnowledge } from '../../src/nexus/worker';

const VOICE = { ...RecordingPresets.HIGH_QUALITY, numberOfChannels: 1, bitRate: 64_000 }; // speech: 64 kbps mono keeps ~50 min under the 25 MB upload limit
const RECENT = 50;

interface Card {
  item: Item;
  job: Job | null;
  found: { ideas: number; links: number };
  ideas: string[];
  keptOut: boolean;
}

function useCards() {
  const [cards, setCards] = useState<Card[]>([]);
  const [ai, setAi] = useState<HubState>('ready');
  const [offline, setOffline] = useState(false);
  const [meeting, setMeeting] = useState<MeetingState>('none');
  // Every queue change reloads, so loads overlap: only the newest may show, or a card's status could step back.
  const latest = useRef(0);
  const load = useCallback(async () => {
    const mine = nextRequestId(latest);
    currentMeeting()
      .then(setMeeting)
      .catch((err) => console.warn('Could not check the meeting recording', err));
    try {
      await removalsDone();
      const kn = await openKnowledge();
      const items = await kn.lib.list({ everywhere: true, limit: RECENT, ownOnly: true }); // source items live in Library and Ask (R12)
      const keptOut = await kn.excludedIds();
      const next: Card[] = [];
      for (const item of items) {
        const job = await kn.job(item.id);
        next.push({
          item,
          job,
          found: await kn.summary(item.id),
          ideas: job?.status === 'done' ? (await kn.ideas(item.id)).map((i) => i.text) : [],
          keptOut: keptOut.has(item.id),
        });
      }
      const hub = await hubState();
      if (!acceptResult(latest.current, mine)) return;
      setCards(next);
      setAi(hub);
      setOffline(phoneOffline());
    } catch (err) {
      console.warn('Stream did not load', err);
    }
  }, []);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );
  useEffect(() => {
    const stop = onQueueChange(() => void load());
    return () => {
      stop();
      nextRequestId(latest);
    };
  }, [load]);
  return { cards, ai, offline, meeting, load };
}

interface CardProps {
  card: Card;
  ai: HubState;
  offline: boolean;
  /** null: not selecting. */
  selected: boolean | null;
  onSelect: () => void;
  onDelete: () => void;
}

function CaptureCard({ card, ai, offline, selected, onSelect, onDelete }: CardProps) {
  const { c } = useTheme();
  const [open, setOpen] = useState(false);
  const status = jobLabel(card.job, card.item.kind, ai, card.found, card.keptOut, offline);
  const retry = async () => {
    const kn = await openKnowledge();
    await kn.retry(card.item.id);
    await kick();
  };
  return (
    <Pressable
      onPress={selected === null ? () => setOpen(!open) : onSelect}
      onLongPress={onSelect}
      accessibilityRole={selected === null ? 'button' : 'checkbox'}
      accessibilityState={selected === null ? { expanded: open } : { checked: selected }}
      accessibilityHint={selected === null ? 'Shows the ideas Nexus found. Hold to select several.' : 'Selects it for deleting'}
      style={{ backgroundColor: c.surface, borderRadius: radius.group, padding: space.lg, gap: space.sm, borderWidth: 1, borderColor: c.line }}
    >
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        {selected === null ? null : <Ionicons name={selected ? 'checkbox' : 'square-outline'} size={24} color={selected ? c.accent : c.muted} />}
        <Text variant="bodyStrong" numberOfLines={2} style={{ flex: 1 }}>
          {card.item.title}
        </Text>
      </View>
      <View style={{ flexDirection: 'row' }}>
        <Pill label={status.label} tone={status.tone} />
      </View>
      {open && selected === null ? (
        <View style={{ gap: space.sm }}>
          {card.ideas.slice(0, 5).map((idea, i) => (
            <Text key={i} variant="meta">
              {`• ${idea}`}
            </Text>
          ))}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            <Button label="Open" size="sm" variant="secondary" onPress={() => void openItem(card.item)} />
            {canRetry(card.job) ? <Button label="Try again" size="sm" variant="secondary" onPress={() => void retry()} /> : null}
            {card.item.kind === 'pdf' || card.item.kind === 'scan' ? (
              <Button label="Ideas and links" size="sm" variant="secondary" onPress={() => router.push({ pathname: '/item', params: { id: card.item.id } })} />
            ) : null}
            <Button label="Delete" size="sm" variant="danger" onPress={onDelete} accessibilityHint="Removes it from Stream and Library" />
          </View>
        </View>
      ) : null}
    </Pressable>
  );
}

export default function StreamScreen() {
  const { c } = useTheme();
  const { cards, ai, offline, meeting, load } = useCards();
  const [box, setBox] = useState<Box>({ capture: '', ask: '', mode: 'capture', beside: [] });
  const { mode, beside } = box;
  const text = box[mode];
  const setMode = (next: Mode) => setBox((was) => ({ ...was, mode: next }));
  const write = (draft: Mode, words: (now: string) => string) => setBox((was) => ({ ...was, [draft]: words(was[draft]) }));
  const [busy, setBusy] = useState(false);
  const chat = useAskChat(mode === 'ask');
  const follow = useFollow<Card | ChatTurn | LostTurns>(mode === 'ask', chat.waiting);
  const recorder = useAudioRecorder(VOICE);
  const recording = useAudioRecorderState(recorder);
  const wideBox = mode === 'capture' && !recording.isRecording;
  const input = useRef<TextInput>(null);
  const [offerVoice, setOfferVoice] = useState(false);
  const takeJarvisQuestion = () => {
    const question = NexusLinks?.takeQuestion();
    if (question) setBox((was) => bringQuestion(was, question));
  };
  const capture = shortcutCapture(useLocalSearchParams<{ capture?: string }>().capture);

  const [selected, setSelected] = useState<ReadonlySet<string> | null>(null);
  // Kept hidden from the moment the delete starts, so a card does not flash back while it runs.
  const [deleted, setDeleted] = useState<ReadonlySet<string>>(new Set());
  const removal = useDeferredDelete<string[]>((ids) => {
    setDeleted((was) => new Set([...was, ...ids]));
    removeStored(ids)
      .catch((err) => {
        setDeleted((was) => new Set([...was].filter((id) => !ids.includes(id))));
        Alert.alert('Could not delete', errorMessage(err));
      })
      .finally(() => void load());
  });
  const shown = cards.filter((card) => !deleted.has(card.item.id) && !removal.pending?.includes(card.item.id));
  const chosen = shown.filter((card) => selected?.has(card.item.id)).map((card) => card.item.id);
  const toggle = (id: string) =>
    setSelected((was) => {
      const next = new Set(was);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const remove = (ids: string[]) => {
    setSelected(null);
    removal.remove(ids);
  };
  // Leaving Stream ends the Undo time, so Library never lists something already deleted here.
  const flush = useRef(removal.flush);
  flush.current = removal.flush;
  useFocusEffect(useCallback(() => () => flush.current(), []));
  useEffect(() => flushOnLeave(AppState, () => flush.current()), []);

  // A launcher shortcut only opens this screen: New note puts the cursor in the note box, and Voice note offers
  // Start recording. The widget's Ask puts it in the question box. Jarvis's question waits in memory and goes into the box, or beside it while
  // something is typed there. Nothing records, saves or asks until the owner taps. The link parameter is cleared so a later tap of
  // the same shortcut acts again.
  useEffect(() => {
    if (!capture) return;
    if (capture === 'jarvis') takeJarvisQuestion();
    else {
      setMode(capture === 'ask' ? 'ask' : 'capture');
      setOfferVoice(capture === 'voice');
    }
    if (capture !== 'voice') setTimeout(() => input.current?.focus(), 300);
    router.setParams({ capture: undefined });
  }, [capture]);

  // Library's "Ask Nexus instead" hands its search words here in memory. They only fill the question box; nothing is
  // asked until the owner taps Ask. This screen stays mounted, so a question may be typed there already: then it is kept.
  useFocusEffect(
    useCallback(() => {
      const words = takeAskWords();
      if (words !== null) {
        setBox((was) => ({ ...was, ask: fillIfBlank(was.ask, words) ?? was.ask, mode: 'ask' }));
        setTimeout(() => input.current?.focus(), 300);
      }
      // The owner stayed on another screen when Jarvis's link came: its question waited for this.
      takeJarvisQuestion();
    }, []),
  );

  const guard = async (title: string, work: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await work();
    } catch (err) {
      Alert.alert(title, errorMessage(err));
    } finally {
      setBusy(false);
      void load();
    }
  };

  const send = () => {
    const value = text.trim();
    if (!value) return;
    if (mode === 'capture') {
      write('capture', () => '');
      return void guard('Could not save the note', () =>
        captureNote(value).catch((err) => {
          write('capture', () => value); // keep the thought so it can be saved again
          throw err;
        }),
      );
    }
    if (chat.waiting) return; // the question stays in the box until the last one has its answer
    write('ask', () => '');
    const back = () => write('ask', (now) => fillIfBlank(now, value) ?? now); // not asked after all: the question goes back, unless something new is typed
    chat.ask(value).then(
      (asked) => asked || back(),
      (err) => {
        back();
        Alert.alert('Could not ask', errorMessage(err));
      },
    );
  };

  const toggleRecording = async () => {
    if (recording.isRecording) {
      await recorder.stop();
      await setAudioModeAsync({ allowsRecording: false, allowsBackgroundRecording: false });
      const uri = recorder.uri;
      if (uri) await guard('Could not save the recording', () => addRecording(uri));
      return;
    }
    if (meetingStatus()?.recording) {
      Alert.alert('A meeting is recording', 'Stop the meeting first, then record a voice note.');
      return;
    }
    const permission = await AudioModule.requestRecordingPermissionsAsync();
    if (!permission.granted) {
      Alert.alert('Microphone is off', 'Allow the microphone for Nexus in Android settings to record voice notes.');
      return;
    }
    // On Android, expo-audio pauses every recorder when the app leaves the screen unless shouldPlayInBackground is set.
    await setAudioModeAsync({ allowsRecording: true, allowsBackgroundRecording: true, playsInSilentMode: true, shouldPlayInBackground: true });
    await recorder.prepareToRecordAsync();
    recorder.record();
  };

  const photo = () =>
    Alert.alert('Add a photo', undefined, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Choose a photo', onPress: () => void pickPhoto(false) },
      { text: 'Take a photo', onPress: () => void pickPhoto(true) },
    ]);
  const pickPhoto = (camera: boolean) =>
    guard('Could not add the photo', async () => {
      if (camera && !(await ImagePicker.requestCameraPermissionsAsync()).granted) throw new Error('Allow the camera for Nexus in Android settings to take photos.');
      const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.7 };
      const res = camera ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
      const asset = res.assets?.[0];
      if (!res.canceled && asset) await addPhoto(asset.uri);
    });
  const pdf = () =>
    guard('Could not add the PDF', async () => {
      const res = await DocumentPicker.getDocumentAsync({ type: ['application/pdf'] });
      const asset = res.assets?.[0];
      if (res.canceled || !asset) return;
      await openItem(await addPdf(asset.uri, null, asset.name)); // the editor reads its pages, then Nexus queues it
    });

  const seconds = Math.floor(recording.durationMillis / 1000);
  // Built on the phone from the owner's own newest items; a chip only fills the question box.
  const examples = askExamples(shown.map((card) => ({ kind: card.item.kind, title: card.item.title, ready: card.job?.status === 'done', keptOut: card.keptOut })));
  const fill = (question: string) => {
    write('ask', (now) => fillIfBlank(now, question) ?? now); // a typed question is never replaced by a chip
    input.current?.focus();
  };
  const empty = (
    <Empty
      title={mode === 'capture' ? 'Nothing captured yet' : 'Ask your library'}
      body={
        mode === 'capture'
          ? 'Type a thought, record a voice note, scan a document, or add a photo or PDF. Nexus files it and finds the ideas in it.'
          : examples.length
            ? 'Ask about anything you saved, or start from one of these. Answers cite the page or the moment in a recording.'
            : 'Ask about anything you saved. Answers cite the page or the moment in a recording.'
      }
      action={
        mode === 'ask' && examples.length ? (
          <View style={{ gap: space.sm, alignItems: 'center' }}>
            {examples.map((q) => (
              <Button key={q} label={q} size="sm" variant="secondary" onPress={() => fill(q)} accessibilityHint="Puts this question in the box when it is empty. Tap Ask to send it." />
            ))}
          </View>
        ) : undefined
      }
    />
  );
  const scanAction = addActions.find((a) => a.key === 'scan');
  const waiting = cards.flatMap((card) => (card.job?.status === 'queued' ? [card.job.error] : []));
  const pause = ai === 'ready' && waiting.length > 0 ? pauseOf(waiting, offline) : null;

  const header = (
    <View style={{ gap: space.lg, paddingBottom: space.lg }}>
      <Header
        title="Stream"
        trailing={
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            {mode === 'capture' && shown.length && selected === null ? <Button label="Select" size="sm" variant="ghost" onPress={() => setSelected(new Set())} /> : null}
            {jarvisLink && !recording.isRecording && meeting !== 'recording' ? <JarvisButton jarvis={jarvisLink} /> : null}
            <IconButton icon="settings-outline" label="AI settings" onPress={() => router.push('/settings')} />
          </View>
        }
      />
      <HubNotice state={ai} />
      {pause === 'offline' ? <OfflineNotice /> : null}
      {pause === 'waiting' ? <WaitingNotice /> : null}
      {pause === 'busy' ? <BusyNotice /> : null}
      {meeting === 'recording' ? (
        <Notice tone="danger" title="Recording a meeting" action={<Button label="Open" size="sm" onPress={() => router.push('/meeting')} />}>
          It keeps recording until you stop it.
        </Notice>
      ) : null}
      {meeting === 'unsaved' ? <UnsavedMeeting reason={meetingStatus()?.error} onDone={() => void load()} /> : null}
      {offerVoice && mode === 'capture' && !recording.isRecording ? (
        <Notice
          title="Record a voice note"
          action={
            <View style={{ flexDirection: 'row', gap: space.sm }}>
              <Button
                label="Start recording"
                size="sm"
                onPress={() => {
                  setOfferVoice(false);
                  void toggleRecording().catch((err) => Alert.alert('Could not record', errorMessage(err)));
                }}
              />
              <Button label="Not now" size="sm" variant="ghost" onPress={() => setOfferVoice(false)} />
            </View>
          }
        >
          Recording starts when you tap Start recording. Tap the stop button to save it.
        </Notice>
      ) : null}
      {beside.map((b, i) => (
        <Notice
          key={b.words}
          title={b.jarvis ? 'A question from Jarvis' : 'Kept from the box'}
          action={
            <View style={{ flexDirection: 'row', gap: space.sm }}>
              <Button
                label={b.jarvis ? 'Use it' : 'Put it back'}
                size="sm"
                onPress={() => setBox((was) => takeBeside(was, i))}
                accessibilityHint="Puts it in the box. What is in the box now is kept here. Nothing is sent."
              />
              {b.jarvis ? <Button label="Not now" size="sm" variant="ghost" onPress={() => setBox((was) => ({ ...was, beside: was.beside.filter((x) => x !== b) }))} accessibilityHint="Removes this question" /> : null}
            </View>
          }
        >
          {b.words}
        </Notice>
      ))}
      <Segmented<Mode>
        accessibilityLabel="Mode"
        options={[
          { key: 'capture', label: 'Capture' },
          { key: 'ask', label: 'Ask Nexus' },
        ]}
        value={mode}
        onChange={(next) => {
          setSelected(null);
          setMode(next);
        }}
      />
    </View>
  );

  return (
    <Screen>
      {/* In a chat the switch back to Capture stays in reach, however far down it is. Not as a sticky header in the list: React Native 0.81 takes the buttons of
          a stuck one to be where they were before the scroll, so a finger's tap is dropped (AnimatedWithChildren.js, __callListeners). It scrolls when it is taller than the room left. */}
      {mode === 'ask' ? (
        <ScrollView keyboardShouldPersistTaps="handled" style={{ flexGrow: 0 }} contentContainerStyle={{ padding: space.lg, paddingBottom: 0 }}>
          {header}
        </ScrollView>
      ) : null}
      <FlatList<Card | ChatTurn | LostTurns>
        {...follow}
        style={{ flex: 1 }}
        // The same in both modes: an Android list that loses its clipping while it is on the screen drops every view that came in the
        // same update (ReactViewGroup.kt, removeClippedSubviews), and Ask opened blank.
        removeClippedSubviews={false}
        data={mode === 'capture' ? shown : foldGone(chat.turns)}
        keyExtractor={(row) => ('item' in row ? row.item.id : String(row.id))}
        renderItem={({ item: row }) =>
          'item' in row ? (
            <CaptureCard
              card={row}
              ai={ai}
              offline={offline}
              selected={selected === null ? null : selected.has(row.item.id)}
              onSelect={() => toggle(row.item.id)}
              onDelete={() => remove([row.item.id])}
            />
          ) : 'lost' in row ? (
            <LostTurnsView lost={row.lost} />
          ) : (
            <TurnView turn={row} onRetry={chat.retry} />
          )
        }
        ItemSeparatorComponent={() => <View style={{ height: space.md }} />}
        ListEmptyComponent={empty}
        ListFooterComponent={mode === 'ask' ? <ChatFooter started={chat.turns.length > 0} questions={chat.questions} onClear={chat.clear} /> : null}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: space.lg, paddingTop: mode === 'ask' ? 0 : space.lg }}
        ListHeaderComponent={mode === 'capture' ? header : null}
      />
      {busy || (mode === 'ask' && chat.waiting) ? <Progress value={null} /> : null}
      {removal.pending ? (
        <View style={{ padding: space.sm }}>
          <UndoBar message={removal.pending.length === 1 ? 'Deleted from Stream and Library.' : `Deleted ${removal.pending.length} items from Stream and Library.`} onUndo={() => void removal.undo()} />
        </View>
      ) : null}
      {mode === 'capture' && selected !== null ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm, padding: space.sm }}>
          <Text variant="meta" style={{ flexGrow: 1 }} accessibilityLiveRegion="polite">{`${chosen.length} selected`}</Text>
          <Button label="Cancel" size="sm" variant="ghost" onPress={() => setSelected(null)} />
          <Button label="Delete" size="sm" variant="danger" disabled={chosen.length === 0} onPress={() => remove(chosen)} accessibilityHint="Removes the selected items from Stream and Library" />
        </View>
      ) : null}
      {/* Capture's five buttons and Save go on a line under a full-width box: beside it they squeezed it to a word a line */}
      <View style={{ flexDirection: 'row', flexWrap: wideBox ? 'wrap' : 'nowrap', justifyContent: wideBox ? 'space-between' : 'flex-start', alignItems: 'flex-end', gap: space.xs, padding: space.sm, borderTopWidth: 1, borderTopColor: c.line, backgroundColor: c.surface }}>
        {recording.isRecording ? (
          <Text style={{ flex: 1, padding: space.md }} accessibilityLiveRegion="polite">
            {`Recording ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`}
          </Text>
        ) : (
          <TextInput
            ref={input}
            value={text}
            onChangeText={(words) => write(mode, () => words)}
            placeholder={mode === 'capture' ? 'Write a thought' : 'Ask a question'}
            placeholderTextColor={c.faint}
            selectionColor={c.accent}
            accessibilityLabel={mode === 'capture' ? 'Note' : 'Question'}
            multiline
            // Same basis in both modes: React Native keeps a live view's old one, which pushed the Ask button off the screen.
            // No flexGrow: Yoga gives a lone grow-and-shrink child a basis of 0, which squeezes the box beside the buttons.
            style={{ flexShrink: 1, flexBasis: '100%', maxHeight: 140, minHeight: 48, paddingHorizontal: space.md, color: c.text, fontSize: 16 }}
          />
        )}
        {/* Stop stays while a voice note records, also after the widget's Ask or the Ask tab changed the mode. */}
        {mode === 'capture' || recording.isRecording ? (
          <>
            <IconButton icon={recording.isRecording ? 'stop-circle' : 'mic-outline'} label={recording.isRecording ? 'Stop and save the recording' : 'Record a voice note'} onPress={() => void toggleRecording().catch((err) => Alert.alert('Could not record', errorMessage(err)))} />
            {recording.isRecording ? null : (
              <>
                {meetingSupported ? <IconButton icon="people-outline" label="Record a meeting" onPress={() => router.push('/meeting')} /> : null}
                {scanAction ? (
                  <IconButton
                    icon="scan-outline"
                    label="Scan a document"
                    onPress={() => void runCaught(() => scanAction.run({ folderId: null, newFolder: () => undefined }), (err) => Alert.alert('Could not start the scan', errorMessage(err)))}
                  />
                ) : null}
                <IconButton icon="image-outline" label="Add a photo" onPress={photo} />
                <IconButton icon="document-outline" label="Add a PDF" onPress={() => void pdf()} />
              </>
            )}
          </>
        ) : null}
        {recording.isRecording ? null : <IconButton icon="arrow-up-circle" label={mode === 'capture' ? 'Save the note' : 'Ask'} onPress={send} />}
      </View>
    </Screen>
  );
}
