import React, { useEffect, useState } from 'react';
import { Button, Field, Group, Notice, Row, Segmented, Sheet, Text } from '@apps-hub/ui';
import InflowCore, { type RuleReach, type Txn } from 'inflow-core';
import { LOAD_ERROR, SAVE_ERROR } from './messages.ts';
import { RULE_CHANGED, moveOlderLabel, reachLine } from './money.ts';

const WAIT_MS = 300;
const DIRECTIONS = [
  { key: 'out', label: 'Money out' },
  { key: 'in', label: 'Money in' },
] as const;

// saved: the rule is there already, so only its category can change.
export interface RuleDraft {
  kind: 'name' | 'words';
  text: string;
  direction: Txn['direction'];
  category: string | null;
  saved?: boolean;
}

// "Always this category" for a name or for words in the message. Nothing is saved before the person has seen how many older payments would move.
export function RuleSheet({ draft, onClose, onSaved }: { draft: RuleDraft | null; onClose: () => void; onSaved: () => void }) {
  const [text, setText] = useState('');
  const [direction, setDirection] = useState<Txn['direction']>('out');
  const [category, setCategory] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [names, setNames] = useState<{ out: string[]; in: string[] }>({ out: [], in: [] });
  const [reach, setReach] = useState<RuleReach | null>(null);
  const [changed, setChanged] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (draft === null) return;
    setText(draft.text);
    setDirection(draft.direction);
    setCategory(draft.category);
    setPicking(draft.category === null || draft.saved === true);
    try {
      setNames(InflowCore.categories());
    } catch {
      setError(LOAD_ERROR);
    }
  }, [draft]);

  useEffect(() => {
    setReach(null);
    setChanged(false);
    setError(null);
    if (draft === null || category === null || text.trim() === '') return;
    const t = setTimeout(() => {
      try {
        const r = InflowCore.ruleReach(draft.kind, text, direction, category);
        setReach(r.error === null ? r : null);
        setError(r.error);
      } catch {
        setError(LOAD_ERROR);
      }
    }, WAIT_MS);
    return () => clearTimeout(t);
  }, [draft, text, direction, category]);

  const save = (older: number | null) => {
    if (draft === null || category === null) return;
    try {
      const moves = InflowCore.saveRule(draft.kind, text, direction, category, older);
      if (moves !== null) {
        setChanged(true);
        setReach(InflowCore.ruleReach(draft.kind, text, direction, category));
        return;
      }
    } catch {
      setError(SAVE_ERROR);
      return;
    }
    onSaved();
  };

  const title = draft === null || draft.kind === 'words' ? 'Sort by words' : `Always for ${draft.text}`;
  return (
    <Sheet visible={draft !== null} onClose={onClose} title={title} doneLabel="Cancel">
      {error !== null && <Notice tone="danger">{error}</Notice>}
      {draft?.kind === 'words' && draft.saved !== true && (
        <>
          <Field
            label="Words"
            hint="Whole words, as they are in the bank's message or the name. For example: petrol pump"
            value={text}
            onChangeText={setText}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="done"
          />
          <Segmented
            accessibilityLabel="Money out or money in"
            options={DIRECTIONS}
            value={direction}
            onChange={(d) => {
              if (d === direction) return;
              setDirection(d);
              setCategory(null);   // money in has its own categories
              setPicking(true);
            }}
          />
        </>
      )}
      <Group>
        <Row title="Category" subtitle={category ?? 'Not chosen yet'} onPress={() => setPicking((p) => !p)} accessibilityHint="Choose a category" />
      </Group>
      {picking && (
        <Group title="Choose a category">
          {names[direction].map((name) => (
            <Row
              key={name}
              title={name}
              onPress={() => {
                setCategory(name);
                setPicking(false);
              }}
              accessibilityState={{ selected: category === name }}
              trailing={category === name ? <Text variant="meta" tone="accent">Selected</Text> : undefined}
            />
          ))}
        </Group>
      )}
      {reach !== null && category !== null && !picking && (
        <>
          {changed && <Notice tone="warn">{RULE_CHANGED}</Notice>}
          <Text accessibilityLiveRegion="polite">{reachLine(reach, category)}</Text>
          <Button label={reach.moves === 0 ? 'Save' : 'Only from now on'} onPress={() => save(null)} block />
          {reach.moves > 0 && <Button label={moveOlderLabel(reach.moves)} variant="secondary" onPress={() => save(reach.moves)} block />}
        </>
      )}
    </Sheet>
  );
}
