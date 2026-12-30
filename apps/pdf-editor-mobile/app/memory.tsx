import { isHealthText, MAX_OPEN, Memories, Questions, type Memory, type Question, type Reply } from '@apps-hub/knowledge-core';
import { Button, Field, Group, Header, Notice, RecordMenu, Row, Screen, Sheet, space, Switch, Text, UndoBar, useDeferredDelete } from '@apps-hub/ui';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, AppState, View } from 'react-native';

import { IconButton } from '../src/library/icon-button';
import { acceptResult, nextRequestId } from '../src/library/read-order';
import { flushOnLeave, removalsDone, trackRemoval } from '../src/library/remove-items';
import { errorMessage } from '../src/library/use-library';
import { askLeave, goBack, useUnsaved } from '../src/library/use-unsaved';
import { heldNotes, MEMORY_LEAVES, readForFacts } from '../src/nexus/consent-copy';
import { memoryDetail } from '../src/nexus/labels';
import { openCitation } from '../src/nexus/open-citation';
import { kick, onQueueChange, openKnowledge } from '../src/nexus/worker';

const MAX = 2000;
const memories = async () => new Memories(await openKnowledge());
const asking = async () => new Questions(await openKnowledge());

function EditMemory({ memory, onClose, onSaved }: { memory: Memory; onClose: () => void; onSaved: () => void }) {
  const [text, setText] = useState(memory.text);
  // null: the words decide, until the owner or a reading has set it.
  const [health, setHealth] = useState<boolean | null>(memory.marked);
  const [error, setError] = useState<string | null>(null);
  const words = ['Leave this memory?', 'Your changes to it are not saved and will be lost.'] as const;
  const changed = text !== memory.text || health !== memory.marked;
  useUnsaved(changed, ...words);
  // Android's Back and a tap beside the sheet both close it.
  const close = () => (changed ? void askLeave(...words).then((yes) => yes && onClose()) : onClose());
  const save = async () => {
    try {
      await (await memories()).edit(memory.id, text, health);
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
    }
  };
  return (
    <Sheet visible title="Edit memory" doneLabel="Save" onClose={close} onDone={() => void save()}>
      <Field label="What Nexus should know" value={text} onChangeText={setText} multiline maxLength={MAX} textAlignVertical="top" style={{ minHeight: 96, maxHeight: 240 }} error={error ?? undefined} />
      <Row
        title="About health"
        subtitle="Sent only with a question about health"
        trailing={<Switch value={health ?? isHealthText(text)} onValueChange={setHealth} accessibilityLabel="About health" accessibilityHint="When on, this is sent only with a question about health" />}
      />
    </Sheet>
  );
}

function QuestionCard({ question, more, onReply, onSkip, onStop }: { question: Question; more: number; onReply: (reply: Reply) => void; onSkip: () => void; onStop: () => void }) {
  const [text, setText] = useState('');
  useUnsaved(!!text.trim(), 'Leave this page?', 'What you typed is not saved and will be lost.');
  return (
    <Group title="Nexus is not sure" footer={more ? (more < MAX_OPEN - 1 ? `${more} more after this one.` : 'More after this one.') : undefined}>
      <View style={{ padding: space.lg, gap: space.md }}>
        <Text>{question.text}</Text>
        {question.options.map((o) => (
          <Button key={o.id} label={o.label} variant="secondary" onPress={() => onReply(o.id)} />
        ))}
        {question.write ? (
          <>
            <Field label="Or in your own words" value={text} onChangeText={setText} maxLength={80} placeholder="sister" />
            <Button label="Save" variant="secondary" disabled={!text.trim()} onPress={() => onReply({ text })} />
          </>
        ) : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          <Button label="Skip" size="sm" variant="ghost" onPress={onSkip} accessibilityHint="Nexus does not ask this again" />
          <Button label="Stop asking" size="sm" variant="ghost" onPress={onStop} accessibilityHint="Turns all questions off. You can turn them on again below." />
        </View>
      </View>
    </Group>
  );
}

/** Items are read for facts only when the owner says so, with the number of requests told first, and they can stop it at any time. */
function OlderItems() {
  const [left, setLeft] = useState<{ items: number; requests: number; held?: number }>({ items: 0, requests: 0 });
  const [waiting, setWaiting] = useState(0);
  const count = useCallback(async () => {
    try {
      const kn = await openKnowledge();
      const n = await kn.factsWaiting();
      setWaiting(n);
      if (n === 0) setLeft(await kn.factsLeft());
    } catch (err) {
      console.warn('Could not count the items', err);
    }
  }, []);
  useFocusEffect(
    useCallback(() => {
      void count();
    }, [count]),
  );
  const busy = waiting > 0;
  useEffect(() => (busy ? onQueueChange(() => void count()) : undefined), [busy, count]); // counting what is left reads every waiting text, so not on each step of the queue
  const act = (title: string, work: () => Promise<unknown>) =>
    void work()
      .catch((err) => Alert.alert(title, errorMessage(err)))
      .finally(() => void count());
  const start = async () => {
    await (await openKnowledge()).readForFacts();
    await kick();
  };
  const stop = async () => (await openKnowledge()).stopFacts();
  const ask = () =>
    Alert.alert('Look for facts in these items?', readForFacts(left.items, left.requests), [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Look for facts', onPress: () => act('Could not start', start) },
    ]);
  if (!left.items && !left.held && !waiting) return null;
  return (
    <Group title="Items not read for facts">
      <View style={{ padding: space.lg, gap: space.md }}>
        {waiting ? (
          <>
            <Text tone="muted">{`${waiting === 1 ? 'One item is' : `${waiting} items are`} waiting to be read. New facts show up here, and it goes on whenever Nexus is open.`}</Text>
            <Button label="Stop" variant="secondary" onPress={() => act('Could not stop', stop)} accessibilityHint="Sends no more of them. What was found stays." />
          </>
        ) : left.items ? (
          <>
            <Text tone="muted">{`${left.items === 1 ? 'One item was' : `${left.items} items were`} not read for facts yet. Reading ${left.items === 1 ? 'it' : 'them'} takes about ${left.requests === 1 ? 'one request' : `${left.requests} requests`}.`}</Text>
            <Button label="Look for facts" variant="secondary" onPress={ask} accessibilityHint="Asks first, then sends their text to the AI" />
          </>
        ) : null}
        {!waiting && left.held ? <Text tone="muted">{heldNotes(left.held)}</Text> : null}
      </View>
    </Group>
  );
}

function AddMemory({ onAdded }: { onAdded: () => void }) {
  const [draft, setDraft] = useState('');
  useUnsaved(!!draft.trim(), 'Leave this page?', 'What you typed is not saved and will be lost.');
  const add = async () => {
    try {
      await (await memories()).add(draft);
      setDraft('');
      onAdded();
    } catch (err) {
      Alert.alert('Could not save it', errorMessage(err));
    }
  };
  return (
    <Group title="Tell Nexus something">
      <View style={{ padding: space.lg, gap: space.md }}>
        <Field label="One thing at a time" value={draft} onChangeText={setDraft} multiline maxLength={MAX} placeholder="My sister is Sara" />
        <Button label="Add" variant="secondary" disabled={!draft.trim()} onPress={() => void add()} />
      </View>
    </Group>
  );
}

export default function MemoryScreen() {
  const [list, setList] = useState<Memory[] | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [on, setOn] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Memory | null>(null);
  // Kept hidden from the moment the delete starts, so a line does not flash back while it runs.
  const [deleted, setDeleted] = useState<ReadonlySet<string>>(new Set());
  const latest = useRef(0);
  const load = useCallback(async () => {
    const mine = nextRequestId(latest);
    try {
      await removalsDone();
      const next = await (await memories()).list();
      const q = await asking();
      const [open, isOn] = [await q.open(), await q.isOn()];
      if (!acceptResult(latest.current, mine)) return;
      setList(next);
      setQuestions(open);
      setOn(isOn);
      setError(null);
    } catch (err) {
      if (acceptResult(latest.current, mine)) setError(errorMessage(err));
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
  const removal = useDeferredDelete<string>((id) => {
    setDeleted((was) => new Set([...was, id]));
    trackRemoval(memories().then((m) => m.remove(id)))
      .catch((err) => {
        setDeleted((was) => new Set([...was].filter((x) => x !== id)));
        Alert.alert('Could not delete it', errorMessage(err));
      })
      .finally(() => void load());
  });
  const flush = useRef(removal.flush);
  flush.current = removal.flush;
  useEffect(() => flushOnLeave(AppState, () => flush.current()), []);

  const settle = (work: (q: Questions) => Promise<void>) =>
    void asking()
      .then((q) => trackRemoval(work(q)))
      .then(kick) // an answer may send its item to be read again
      .catch((err) => Alert.alert('Could not save your answer', errorMessage(err)))
      .finally(() => void load());

  const shown = (list ?? []).filter((m) => m.id !== removal.pending && !deleted.has(m.id)).reverse();
  const groups = [
    ['You told Nexus', shown.filter((m) => m.own)],
    ['Found in your library', shown.filter((m) => !m.own)],
  ] as const;
  const open = (m: Memory) => m.source && openCitation({ ...m.source, text: '', origin: null }).catch((err) => Alert.alert('Could not open it', errorMessage(err)));

  return (
    <View style={{ flex: 1 }}>
      <Screen scroll>
        <Header title="What Nexus knows" trailing={<IconButton icon="close" label="Close" onPress={goBack} />} />
        <Text tone="muted">{MEMORY_LEAVES}</Text>
        {error ? <Notice tone="danger" action={<Button label="Try again" size="sm" variant="secondary" onPress={() => void load()} />}>{`Could not read what Nexus knows. ${error}`}</Notice> : null}
        {questions.length ? <QuestionCard key={questions[0].key} question={questions[0]} more={questions.length - 1} onReply={(r) => settle((q) => q.answer(questions[0].key, r))} onSkip={() => settle((q) => q.skip(questions[0].key))} onStop={() => settle((q) => q.setOn(false))} /> : null}
        <AddMemory onAdded={() => void load()} />
        {groups.map(([title, lines]) =>
          lines.length ? (
            <Group key={title} title={title}>
              {lines.map((m) => (
                <Row
                  key={m.id}
                  title={<Text>{m.text}</Text>}
                  subtitle={memoryDetail(m)}
                  onPress={m.source ? () => void open(m) : undefined}
                  accessibilityHint={m.source ? 'Opens where it was found' : undefined}
                  trailing={
                    <RecordMenu
                      title="This memory"
                      accessibilityLabel={`Edit or delete: ${m.text}`}
                      actions={[
                        { label: 'Edit', onPress: () => setEditing(m) },
                        { label: 'Delete', onPress: () => removal.remove(m.id) },
                      ]}
                    />
                  }
                />
              ))}
            </Group>
          ) : null,
        )}
        {list && !shown.length && !error ? (
          <Text tone="muted">Nothing yet. Add what your answers should take into account, such as family names or where you work.</Text>
        ) : null}
        <OlderItems key={on ? 'on' : 'off'} />{/* what can be read changes with the switch, so it counts again */}
        <Group>
          <Row
            title="Ask me when something is unclear"
            subtitle="This page shows five at a time at most"
            trailing={<Switch value={on} onValueChange={(v) => settle((q) => q.setOn(v))} accessibilityLabel="Ask me when something is unclear" />}
          />
        </Group>
      </Screen>
      {removal.pending ? (
        <View style={{ padding: space.sm }}>
          <UndoBar message="Memory deleted." onUndo={() => void removal.undo()} />
        </View>
      ) : null}
      {editing ? (
        <EditMemory
          memory={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void load();
          }}
        />
      ) : null}
    </View>
  );
}
