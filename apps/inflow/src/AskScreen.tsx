import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Button, Field, Group, Header, Notice, Screen, Text, space } from '@apps-hub/ui';
import InflowCore from 'inflow-core';
import { AiErrorNotice, HubIssueNotice, useHubIssue } from './AiHubNotice.tsx';
import { AI_OFF_ASK } from './aiHub.ts';
import { ASK_EMPTY, askBasis } from './ai.ts';
import { addAsked, ASK_EXAMPLES, nextAskId, sessionSetter, settleAsked, TURN_ON_AI, type Asked, type AskSessions } from './ask.ts';
import { LOAD_ERROR } from './messages.ts';

// `asked` lives in App.tsx so switching tabs keeps this session's answers; App clears it when Inflow locks.
export function AskScreen({ asked, setAsked, sessions, onTurnOnAi }: { asked: Asked[]; setAsked: (f: (a: Asked[]) => Asked[]) => void; sessions: AskSessions; onTurnOnAi: () => void }) {
  const [on, setOn] = useState<boolean | null>(null);
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hubIssue = useHubIssue();

  useEffect(() => {
    try {
      setOn(InflowCore.aiStatus().on);
    } catch {
      setOn(false);
      setError(LOAD_ERROR);
    }
  }, []);

  const ask = (text = question) => {
    const q = text.trim();
    if (q === '' || busy || on !== true) return;
    const id = nextAskId(sessions);
    // Answers land only in the session they were asked in: after a lock they are dropped.
    const settle = sessionSetter(sessions, setAsked);
    setBusy(true);
    setError(null);
    setQuestion('');
    setAsked((a) => addAsked(a, q, id));
    InflowCore.ask(q)
      .then((r) => {
        if (r.error !== null) settle((a) => settleAsked(a, id, { error: r.error! }));
        else if (r.answer === null) settle((a) => settleAsked(a, id, { error: ASK_EMPTY }));
        else settle((a) => settleAsked(a, id, { answer: r.answer!, basis: askBasis(r.items, r.txns, r.from, r.to, Date.now()) }));
      })
      .catch(() => settle((a) => settleAsked(a, id, { error: ASK_EMPTY })))
      .finally(() => setBusy(false));
  };

  return (
    <Screen scroll>
      <Header title="Ask AI" />
      {on === false && (
        <Notice action={<Button label={TURN_ON_AI} size="sm" onPress={onTurnOnAi} accessibilityHint="Opens Settings at Use AI" />}>{AI_OFF_ASK}</Notice>
      )}
      {hubIssue !== null && <HubIssueNotice issue={hubIssue} />}
      {error !== null && <Notice tone="danger">{error}</Notice>}
      <Field
        label="Your question"
        placeholder="How much did I spend this month?"
        value={question}
        onChangeText={setQuestion}
        multiline
        editable={on === true}
        returnKeyType="send"
      />
      <Button label="Ask" busy={busy} disabled={on !== true || question.trim() === ''} onPress={() => ask()} block />
      <Text variant="caption" tone="muted">
        Questions use your saved SMS, emails and transactions.
      </Text>
      {asked.length === 0 && on === true && (
        <Group title="Try one of these">
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
            {ASK_EXAMPLES.map((q) => (
              <Button key={q} label={q} variant="secondary" size="sm" disabled={busy} onPress={() => ask(q)} accessibilityHint="Asks this question" />
            ))}
          </View>
        </Group>
      )}
      {asked.map((a) => (
        <View key={a.id} style={{ gap: space.xs }}>
          <Text variant="bodyStrong">{a.question}</Text>
          {a.error !== null ? (
            <AiErrorNotice text={a.error} />
          ) : a.answer === null ? (
            <Text tone="muted" accessibilityLiveRegion="polite">
              Inflow is working on the answer…
            </Text>
          ) : (
            <>
              <Text selectable>{a.answer}</Text>
              {a.basis !== null && (
                <Text variant="caption" tone="muted">
                  {a.basis}
                </Text>
              )}
            </>
          )}
        </View>
      ))}
      {asked.length > 0 && (
        <Text variant="caption" tone="muted">
          Answers stay here until Inflow locks. They are not saved.
        </Text>
      )}
    </Screen>
  );
}
