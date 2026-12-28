import { isProfileQuestion, type Answer, type Job } from '@apps-hub/knowledge-core';
import type { Item } from '@apps-hub/library-core';
import { Button, Empty, Header, Notice, Pill, Progress, radius, Screen, Segmented, space, Text, useTheme } from '@apps-hub/ui';
import { AudioModule, RecordingPresets, setAudioModeAsync, useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, FlatList, KeyboardAvoidingView, Pressable, TextInput, View } from 'react-native';

import { listCvs } from '../../src/cv/store';
import { addActions } from '../../src/library/add-actions';
import { addPdf } from '../../src/library/files';
import { IconButton } from '../../src/library/icon-button';
import { openItem } from '../../src/library/open-item';
import { acceptResult, nextRequestId } from '../../src/library/read-order';
import { errorMessage } from '../../src/library/use-library';
import { askContext, NAME_NUDGE } from '../../src/nexus/about-you';
import { hubState, phoneOffline } from '../../src/nexus/ai';
import { BusyNotice, HubNotice, OfflineNotice, WaitingNotice } from '../../src/nexus/hub-notice';
import { pauseOf, type HubState } from '../../src/nexus/hub-state';
import { addPhoto, addRecording, captureNote } from '../../src/nexus/capture';
import { actionError, canRetry, citationLabel, jobLabel } from '../../src/nexus/labels';
import { currentMeeting, meetingStatus, meetingSupported } from '../../src/nexus/meeting';
import type { MeetingState } from '../../src/nexus/meeting-session';
import { openCitation } from '../../src/nexus/open-citation';
import { answerText } from '../../src/nexus/share-text';
import { shortcutCapture } from '../../src/nexus/shortcuts';
import { askExamples, askOnceMore, fillIfBlank, runCaught, takeAskWords } from '../../src/nexus/stream-ux';
import { TextActions } from '../../src/nexus/text-actions';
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
interface Exchange {
  id: number;
  question: string;
  answer: Answer | null;
  error: string | null;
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

function CaptureCard({ card, ai, offline }: { card: Card; ai: HubState; offline: boolean }) {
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
      onPress={() => setOpen(!open)}
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      accessibilityHint="Shows the ideas Nexus found"
      style={{ backgroundColor: c.surface, borderRadius: radius.group, padding: space.lg, gap: space.sm, borderWidth: 1, borderColor: c.line }}
    >
      <Text variant="bodyStrong" numberOfLines={2}>
        {card.item.title}
      </Text>
      <View style={{ flexDirection: 'row' }}>
        <Pill label={status.label} tone={status.tone} />
      </View>
      {open ? (
        <View style={{ gap: space.sm }}>
          {card.ideas.slice(0, 5).map((idea, i) => (
            <Text key={i} variant="meta">
              {`• ${idea}`}
            </Text>
          ))}
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <Button label="Open" size="sm" variant="secondary" onPress={() => void openItem(card.item)} />
            {canRetry(card.job) ? <Button label="Try again" size="sm" variant="secondary" onPress={() => void retry()} /> : null}
          </View>
        </View>
      ) : null}
    </Pressable>
  );
}

function ExchangeView({ x, onRetry }: { x: Exchange; onRetry: () => void }) {
  const open = (c: Answer['citations'][number]) => openCitation(c).catch((err) => Alert.alert('Could not open it', errorMessage(err)));
  return (
    <View style={{ gap: space.sm }}>
      <Text variant="bodyStrong">{x.question}</Text>
      {x.error ? (
        <Notice tone="danger" action={<Button label="Try again" size="sm" variant="secondary" onPress={onRetry} />}>
          {x.error}
        </Notice>
      ) : null}
      {x.answer ? <Text selectable>{x.answer.text}</Text> : x.error ? null : <Text tone="muted">Thinking…</Text>}
      {x.answer?.citations.map((c) => (
        <Button key={c.n} label={citationLabel(c)} size="sm" variant="ghost" onPress={() => void open(c)} accessibilityHint="Opens the source" />
      ))}
      {x.answer ? <TextActions title="Answer" text={() => answerText(x.question, x.answer as Answer)} /> : null}
    </View>
  );
}

export default function StreamScreen() {
  const { c } = useTheme();
  const { cards, ai, offline, meeting, load } = useCards();
  const [mode, setMode] = useState<'capture' | 'ask'>('capture');
  const [text, setText] = useState('');
  // Read by the focus effect below, which is created once: it must see what is in the box now, not on the first render.
  const textRef = useRef(text);
  textRef.current = text;
  const [busy, setBusy] = useState(false);
  const [thread, setThread] = useState<Exchange[]>([]);
  const recorder = useAudioRecorder(VOICE);
  const recording = useAudioRecorderState(recorder);
  const wideBox = mode === 'capture' && !recording.isRecording;
  const input = useRef<TextInput>(null);
  const [offerVoice, setOfferVoice] = useState(false);
  const capture = shortcutCapture(useLocalSearchParams<{ capture?: string }>().capture);

  // A launcher shortcut only opens this screen: New note puts the cursor in the note box, and Voice note offers
  // Start recording. The widget's Ask puts it in the question box. Nothing records, saves or asks until the owner taps. The link parameter is cleared so a later tap of
  // the same shortcut acts again.
  useEffect(() => {
    if (!capture) return;
    setMode(capture === 'ask' ? 'ask' : 'capture');
    setOfferVoice(capture === 'voice');
    if (capture !== 'voice') setTimeout(() => input.current?.focus(), 300);
    router.setParams({ capture: undefined });
  }, [capture]);

  // Library's "Ask Nexus instead" hands its search words here in memory. They only fill the question box; nothing is
  // asked until the owner taps Ask. Capture and Ask share the box and this screen stays mounted, so the words go in
  // only while the box is blank: an unsaved thought or a typed question is kept, and the mode stays as it was.
  useFocusEffect(
    useCallback(() => {
      const words = takeAskWords();
      const next = fillIfBlank(textRef.current, words);
      if (next === null) return;
      setMode('ask');
      setText(next);
      setTimeout(() => input.current?.focus(), 300);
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
    setText('');
    if (mode === 'capture') {
      return void guard('Could not save the note', () =>
        captureNote(value).catch((err) => {
          setText(value); // keep the thought so it can be saved again
          throw err;
        }),
      );
    }
    const id = Date.now();
    setThread((t) => [{ id, question: value, answer: null, error: null }, ...t]);
    runAsk(id, value);
  };

  const runAsk = (id: number, value: string) => {
    const settle = (patch: Partial<Exchange>) => setThread((t) => t.map((x) => (x.id === id ? { ...x, ...patch } : x)));
    settle({ answer: null, error: null });
    openKnowledge()
      .then(async (kn) => {
        const ctx = await askContext(kn.lib.db, listCvs);
        const answer = await askOnceMore(() => kn.ask(value, ctx));
        return isProfileQuestion(value) && !ctx.about?.name ? { ...answer, text: `${answer.text}\n\n${NAME_NUDGE}` } : answer;
      })
      .then((answer) => settle({ answer }))
      .catch((err) => settle({ error: actionError(err) }));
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
  const examples = askExamples(cards.map((card) => ({ kind: card.item.kind, title: card.item.title, ready: card.job?.status === 'done', keptOut: card.keptOut })));
  const fill = (question: string) => {
    const next = fillIfBlank(text, question); // a typed question is never replaced by a chip
    if (next !== null) setText(next);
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

  return (
    <Screen>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <FlatList<Card | Exchange>
        data={mode === 'capture' ? cards : thread}
        keyExtractor={(row) => ('item' in row ? row.item.id : String(row.id))}
        renderItem={({ item: row }) => ('item' in row ? <CaptureCard card={row} ai={ai} offline={offline} /> : <ExchangeView x={row} onRetry={() => runAsk(row.id, row.question)} />)}
        ItemSeparatorComponent={() => <View style={{ height: space.md }} />}
        ListEmptyComponent={empty}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: space.lg }}
        ListHeaderComponent={
          <View style={{ gap: space.lg, paddingBottom: space.lg }}>
            <Header title="Stream" trailing={<IconButton icon="settings-outline" label="AI settings" onPress={() => router.push('/settings')} />} />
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
            <Segmented<'capture' | 'ask'>
              accessibilityLabel="Mode"
              options={[
                { key: 'capture', label: 'Capture' },
                { key: 'ask', label: 'Ask Nexus' },
              ]}
              value={mode}
              onChange={setMode}
            />
          </View>
        }
      />
      {busy ? <Progress value={null} /> : null}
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
            onChangeText={setText}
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
      </KeyboardAvoidingView>
    </Screen>
  );
}
