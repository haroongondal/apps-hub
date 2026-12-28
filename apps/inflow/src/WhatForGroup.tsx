import React, { useState } from 'react';
import { View } from 'react-native';
import { Button, Group, Notice, Row, Text, space } from '@apps-hub/ui';
import InflowCore, { type MoneyQuestion } from 'inflow-core';
import { CategorySheet } from './CategorySheet.tsx';
import { whenLabel } from './format.ts';
import { SAVE_ERROR } from './messages.ts';
import { formatAmount, rememberNote } from './money.ts';

const TITLE = 'What was this for?';

// Money > Overview: payments to people that have no purpose yet, one tap each. Native decides which ones, and never asks about one twice.
export function WhatForGroup({ questions, now, onChanged }: { questions: MoneyQuestion[]; now: number; onChanged: () => void }) {
  const [more, setMore] = useState<MoneyQuestion | null>(null);
  const [failed, setFailed] = useState(false);
  // The payment just answered. Leaving the screen, or answering another, is "Just this once".
  const [remember, setRemember] = useState<{ q: MoneyQuestion; category: string; older: number } | null>(null);

  const save = (job: () => void) => {
    try {
      job();
      setFailed(false);
    } catch {
      setFailed(true);
    }
    onChanged();
  };
  const answer = (q: MoneyQuestion, category: string) => {
    setMore(null);
    setRemember(null);
    save(() => setRemember({ q, category, older: InflowCore.answerMoneyQuestion(q.txnId, category) }));
  };

  // Only what was said moves: when the number of older payments changed meanwhile, the line shows the new one and waits for another tap.
  const yes = (r: NonNullable<typeof remember>) => {
    setRemember(null);
    save(() => {
      const older = InflowCore.rememberPerson(r.q.txnId, r.older);
      if (older !== null) setRemember({ ...r, older });
    });
  };

  if (questions.length === 0 && remember === null && !failed) return null;
  return (
    <View style={{ gap: space.md }}>
      {failed && <Notice tone="danger">{SAVE_ERROR}</Notice>}
      {(questions.length > 0 || remember !== null) && (
        <Group title={TITLE}>
          {remember !== null && (
            <Row title={`Remember for ${remember.q.name}?`} subtitle={rememberNote(remember.category, remember.older)}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                <Button label="Yes" size="sm" accessibilityLabel={`Yes, remember ${remember.category} for ${remember.q.name}`} onPress={() => yes(remember)} />
                <Button label="Just this once" size="sm" variant="secondary" onPress={() => setRemember(null)} />
              </View>
            </Row>
          )}
          {questions.map((q) => (
            <Row
              key={q.txnId}
              title={q.name}
              subtitle={`${q.account} · ${whenLabel(q.at, now)}`}
              trailing={<Text variant="data">{formatAmount(q.amount, q.currency)}</Text>}
            >
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                {q.choices.map((c) => (
                  <Button key={c} label={c} size="sm" variant="secondary" accessibilityLabel={`${c}, for the payment to ${q.name}`} onPress={() => answer(q, c)} />
                ))}
                <Button label="More" size="sm" variant="secondary" accessibilityLabel={`More categories for the payment to ${q.name}`} onPress={() => setMore(q)} />
                <Button label="Not now" size="sm" variant="ghost" accessibilityLabel={`Not now, don't ask again about the payment to ${q.name}`} onPress={() => save(() => InflowCore.putAwayMoneyQuestion(q.txnId))} />
              </View>
            </Row>
          ))}
        </Group>
      )}
      <CategorySheet visible={more !== null} title={TITLE} onPick={(c) => more !== null && answer(more, c)} onClose={() => setMore(null)} />
    </View>
  );
}
