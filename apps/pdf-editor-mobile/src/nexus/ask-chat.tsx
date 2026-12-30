import { Chat, isProfileQuestion, Questions, type Answer, type ChatTurn, type Knowledge } from '@apps-hub/knowledge-core';
import { Button, confirmAction, Markdown, Notice, space, Text } from '@apps-hub/ui';
import { router, useFocusEffect } from 'expo-router';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { Alert, View, type FlatList, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';

import { listCvs } from '../cv/store';
import { acceptResult, nextRequestId } from '../library/read-order';
import { removalsDone, trackRemoval } from '../library/remove-items';
import { errorMessage } from '../library/use-library';

import { askContext, NAME_NUDGE } from './about-you';
import { actionError, citationLabel } from './labels';
import { openCitation } from './open-citation';
import { answerText } from './share-text';
import { askOnceMore, StreamPlace } from './stream-ux';
import { TextActions } from './text-actions';
import { onQueueChange, openKnowledge } from './worker';

const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());

async function ask(kn: Knowledge, question: string, earlier: readonly ChatTurn[], withHealth: boolean) {
  const ctx = await askContext(kn.lib.db, listCvs);
  const reply = await askOnceMore(() => kn.ask(question, { ...ctx, earlier, withHealth }));
  return { reply, note: isProfileQuestion(question) && !ctx.about?.name ? NAME_NUDGE : null };
}

let opening: Promise<Chat> | null = null;
function openChat(): Promise<Chat> {
  if (!opening) {
    opening = openKnowledge().then((kn) => new Chat(kn, { ask: (question, earlier, withHealth) => ask(kn, question, earlier, withHealth), explain: actionError, changed }));
    opening.catch(() => {
      opening = null;
    });
  }
  return opening;
}

/** A deleted CV takes the answers that used it along. */
export const forgetCv = (id: string): Promise<void> => trackRemoval(openChat().then((chat) => chat.forget(`cv:${id}`)));

/** `active`: Ask is on the screen. Reads the chat again then, since an item deleted in Capture takes its answers along. */
export function useAskChat(active: boolean) {
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [questions, setQuestions] = useState(0);
  const latest = useRef(0);
  const load = useCallback(async () => {
    const mine = nextRequestId(latest);
    try {
      await removalsDone();
      const next = await (await openChat()).turns();
      const waiting = await new Questions(await openKnowledge()).open();
      if (!acceptResult(latest.current, mine)) return;
      setTurns(next);
      setQuestions(waiting.length);
    } catch (err) {
      console.warn('The chat did not load', err);
    }
  }, []);
  useFocusEffect(
    useCallback(() => {
      if (active) void load();
    }, [active, load]),
  );
  useEffect(() => {
    const reload = () => void load();
    listeners.add(reload);
    const stop = onQueueChange(reload);
    return () => {
      listeners.delete(reload);
      stop();
      nextRequestId(latest);
    };
  }, [load]);
  return { turns, questions, waiting: turns.some((t) => t.waiting), ask: askChat, retry, clear };
}

const run = (title: string, work: (chat: Chat) => Promise<unknown>) => void openChat().then(work).catch((err) => Alert.alert(title, errorMessage(err)));
// Outside the hook, so they are the same functions every time and typing redraws no answer (TurnView).
const askChat = (question: string) => openChat().then((chat) => chat.ask(question));
const retry = (id: number, withHealth?: boolean) => run('Could not ask again', (chat) => chat.retry(id, withHealth));
const clear = () => run('Could not start a new chat', (chat) => trackRemoval(chat.clear()));

/** Keeps the newest question in view until its answer comes: the answer then starts where the owner is looking, however long it is. Capture goes back to where it was. */
export function useFollow<T>(active: boolean, waiting: boolean) {
  const list = useRef<FlatList<T>>(null);
  const follow = useRef(false);
  const waited = useRef(false);
  const place = useRef(new StreamPlace());
  const goBack = () => {
    const offset = place.current.back();
    if (offset !== null) list.current?.scrollToOffset({ offset, animated: false });
  };
  useEffect(() => {
    follow.current = active;
    if (active) place.current.leave();
    else goBack();
  }, [active]);
  useEffect(() => {
    if (waiting) follow.current = true;
    else if (waited.current) follow.current = false;
    waited.current = waiting;
  }, [waiting]);
  return {
    ref: list,
    // The header above the chat comes and grows: the list gets shorter then, its content does not change.
    onLayout: () => {
      if (active && follow.current) list.current?.scrollToEnd({ animated: false });
    },
    onContentSizeChange: () => {
      if (!active) {
        goBack();
        place.current.settle();
      } else if (follow.current) list.current?.scrollToEnd({ animated: false });
    },
    onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (!active) place.current.scrolled(e.nativeEvent.contentOffset.y);
    },
    onScrollBeginDrag: () => {
      follow.current = false;
      if (!active) place.current.settle();
    },
  };
}

export function LostTurnsView({ lost }: { lost: number }) {
  return <Text tone="muted">{`${lost} answers in a row used something you deleted, changed or took out of Nexus, or followed one that did, so they are gone.`}</Text>;
}

export const TurnView = memo(function TurnView({ turn, onRetry }: { turn: ChatTurn; onRetry: (id: number, withHealth?: boolean) => void }) {
  const open = (c: Answer['citations'][number]) => openCitation(c).catch((err) => Alert.alert('Could not open it', errorMessage(err)));
  return (
    <View style={{ gap: space.sm }}>
      <Text variant="bodyStrong">{turn.question}</Text>
      {turn.error ? (
        <Notice tone="danger" action={<Button label="Try again" size="sm" variant="secondary" onPress={() => onRetry(turn.id)} />}>
          {turn.error}
        </Notice>
      ) : null}
      {turn.waiting ? (
        <Text tone="muted" accessibilityLiveRegion="polite">
          Thinking…
        </Text>
      ) : null}
      {turn.answer ? <Markdown text={turn.answer.text} openable={turn.answer.links} /> : null}
      {turn.note ? <Text tone="muted">{turn.note}</Text> : null}
      {turn.answer?.leftOut ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
          <Text variant="meta" tone="muted">
            Sent without the health part of this chat.
          </Text>
          <Button label="Include it" size="sm" variant="ghost" onPress={() => onRetry(turn.id, true)} accessibilityHint="Asks again and sends the health part of this chat too" />
        </View>
      ) : null}
      {turn.answer?.citations.map((c) => (
        <Button key={c.n} label={citationLabel(c)} size="sm" variant="ghost" onPress={() => void open(c)} accessibilityHint="Opens the source" />
      ))}
      {turn.answer ? <TextActions title="Answer" text={() => answerText(turn.question, turn.answer as Answer)} /> : null}
    </View>
  );
});

/** Under the newest answer. `started`: there is a chat to continue or to clear. `questions`: how many wait for the owner. */
export function ChatFooter({ started, questions, onClear }: { started: boolean; questions: number; onClear: () => void }) {
  const start = () =>
    confirmAction({
      title: 'Start a new chat?',
      message: 'The questions and answers here are deleted from this phone. Your library stays as it is.',
      confirmLabel: 'New chat',
      onConfirm: onClear,
    });
  return (
    <View style={{ gap: space.sm, paddingTop: space.lg, alignItems: 'flex-start' }}>
      {started ? (
        <Text variant="meta" tone="muted">
          The next question continues this chat. It stays on this phone until you tap New chat.
        </Text>
      ) : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        {started ? <Button label="New chat" size="sm" variant="secondary" onPress={start} accessibilityHint="Asks first, then deletes this chat" /> : null}
        <Button label={!questions ? 'What Nexus knows' : questions === 1 ? 'Nexus has a question for you' : `Nexus has ${questions} questions for you`} size="sm" variant="ghost" onPress={() => router.push('/memory')} accessibilityHint="Opens what it remembers about you" />
      </View>
    </View>
  );
}
