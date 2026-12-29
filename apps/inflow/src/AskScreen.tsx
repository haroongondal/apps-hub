import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { Button, Field, Group, Header, Markdown, Notice, Screen, Text, confirmAction, space } from '@apps-hub/ui';
import InflowCore, { type AskTurn } from 'inflow-core';
import { AiErrorNotice, HubIssueNotice, useHubIssue } from './AiHubNotice.tsx';
import { AI_OFF_ASK } from './aiHub.ts';
import { askBasis } from './ai.ts';
import { ASK_EXAMPLES, ASK_FAILED, CHAT_NOTE, isWaiting, newChatConfirm, TURN_ON_AI } from './ask.ts';
import { LOAD_ERROR } from './messages.ts';

const POLL_MS = 300;

// The one place an answer is drawn. No link in it opens: a message can carry one that lies about where it goes.
function Answer({ text }: { text: string }) {
  return <Markdown text={text} />;
}

function Turn({ turn, onLayout }: { turn: AskTurn; onLayout?: (y: number) => void }) {
  return (
    <View style={{ gap: space.sm }} onLayout={onLayout && ((e) => onLayout(e.nativeEvent.layout.y))}>
      <Text variant="bodyStrong" selectable>
        {turn.question}
      </Text>
      {turn.error !== null ? (
        <AiErrorNotice text={turn.error} />
      ) : turn.answer === null ? (
        <Text tone="muted" accessibilityLiveRegion="polite">
          Inflow is working on the answer…
        </Text>
      ) : (
        <>
          <Answer text={turn.answer} />
          <Text variant="caption" tone="muted">
            {askBasis(turn.items, turn.txns, turn.from, turn.to, Date.now())}
          </Text>
        </>
      )}
    </View>
  );
}

// One continuing chat. A lock takes this screen away; the turns are read again after the fingerprint.
export function AskScreen({ onTurnOnAi }: { onTurnOnAi: () => void }) {
  const [on, setOn] = useState<boolean | null>(null);
  const [turns, setTurns] = useState<AskTurn[]>([]);
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scroller = useRef<ScrollView>(null);
  const hubIssue = useHubIssue();

  const read = useCallback(() => {
    try {
      setTurns(InflowCore.askChat());
    } catch {
      setError(LOAD_ERROR);
    }
  }, []);
  useEffect(() => {
    read();
    try {
      setOn(InflowCore.aiStatus().on);
    } catch {
      setOn(false);
      setError(LOAD_ERROR);
    }
  }, [read]);

  // Also for a question asked before a lock: its answer may still be on the way when this screen opens again.
  const busy = asking || turns.some(isWaiting);
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(read, POLL_MS);
    return () => clearInterval(t);
  }, [busy, read]);

  const ask = (text = question) => {
    const q = text.trim();
    if (q === '' || busy || on !== true) return;
    setAsking(true);
    setError(null);
    setQuestion('');
    InflowCore.ask(q)
      .catch(() => setError(ASK_FAILED))
      .finally(() => {
        setAsking(false);
        read();
      });
  };

  const startNew = () => {
    try {
      InflowCore.newAskChat();
      setError(null);
    } catch {
      setError(LOAD_ERROR);
    }
    read();
  };
  const askNew = () => {
    const c = newChatConfirm(turns.length);
    confirmAction({ title: c.title, message: c.message, confirmLabel: c.confirmLabel, onConfirm: startNew });
  };

  // A new question, or the start of its answer, is brought to the top of the screen.
  const show = (y: number) => scroller.current?.scrollTo({ y: Math.max(0, y - space.sm), animated: true });

  return (
    <Screen>
      <ScrollView ref={scroller} style={{ flex: 1 }} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingTop: space.lg, paddingBottom: space.lg, paddingHorizontal: space.lg, gap: space.xl }}>
        <Header title="Ask AI" trailing={turns.length > 0 && <Button label="New chat" variant="secondary" size="sm" onPress={askNew} />} />
        {on === false && (
          <Notice action={<Button label={TURN_ON_AI} size="sm" onPress={onTurnOnAi} accessibilityHint="Opens Settings at Use AI" />}>{AI_OFF_ASK}</Notice>
        )}
        {hubIssue !== null && <HubIssueNotice issue={hubIssue} />}
        <Text variant="caption" tone="muted">
          Questions use your saved SMS, emails and transactions.
        </Text>
        {turns.length === 0 && on === true && (
          <Group title="Try one of these">
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
              {ASK_EXAMPLES.map((q) => (
                <Button key={q} label={q} variant="secondary" size="sm" disabled={busy} onPress={() => ask(q)} accessibilityHint="Asks this question" />
              ))}
            </View>
          </Group>
        )}
        {turns.map((t, i) => (
          <Turn key={t.id} turn={t} onLayout={i === turns.length - 1 ? show : undefined} />
        ))}
        {turns.length > 0 && (
          <Text variant="caption" tone="muted">
            {CHAT_NOTE}
          </Text>
        )}
      </ScrollView>
      <View style={{ paddingHorizontal: space.lg, paddingVertical: space.md, gap: space.md }}>
        {error !== null && <Notice tone="danger">{error}</Notice>}
        <Field
          label="Your question"
          placeholder={turns.length === 0 ? 'How much did I spend this month?' : 'Ask about this, or something else'}
          value={question}
          onChangeText={setQuestion}
          multiline
          editable={on === true}
          returnKeyType="send"
        />
        <Button label="Ask" busy={busy} disabled={on !== true || question.trim() === ''} onPress={() => ask()} block />
      </View>
    </Screen>
  );
}
