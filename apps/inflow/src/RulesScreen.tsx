import React, { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { Button, Group, Header, Notice, RecordMenu, Row, Screen, Text, space } from '@apps-hub/ui';
import InflowCore, { type CategoryRule } from 'inflow-core';
import { LOAD_ERROR, SAVE_ERROR } from './messages.ts';
import { RULE_NOTE, ruleWhat, sortedLine } from './money.ts';
import { deleteRuleConfirm } from './records.ts';
import { RuleSheet, type RuleDraft } from './RuleSheet.tsx';

const draftOf = (r: CategoryRule): RuleDraft => ({ kind: r.kind, text: r.kind === 'words' ? r.pattern : r.name, direction: r.direction, category: r.category, saved: true });

// Every "always this category" rule, to see, change or stop.
export function RulesScreen({ onBack }: { onBack: () => void }) {
  const [rules, setRules] = useState<CategoryRule[]>([]);
  const [draft, setDraft] = useState<RuleDraft | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    try {
      setRules(InflowCore.categoryRules());
      setError(null);
    } catch {
      setError(LOAD_ERROR);
    }
  }, []);
  useEffect(load, [load]);

  const stop = (r: CategoryRule) => {
    try {
      InflowCore.deleteRule(r.kind, r.pattern, r.direction);
    } catch {
      setError(SAVE_ERROR);
      return;
    }
    load();
  };

  const group = (title: string, kind: CategoryRule['kind']) => {
    const rows = rules.filter((r) => r.kind === kind);
    if (rows.length === 0) return null;
    return (
      <Group title={title}>
        {rows.map((r) => {
          const c = deleteRuleConfirm(r);
          return (
            <Row
              key={`${r.pattern}|${r.direction}`}
              title={ruleWhat(r)}
              subtitle={`${r.category} · ${sortedLine(r.sorted)}`}
              onPress={() => setDraft(draftOf(r))}
              accessibilityHint="Changes the category"
              trailing={
                <RecordMenu
                  title={ruleWhat(r)}
                  actions={[
                    { label: 'Change category', onPress: () => setDraft(draftOf(r)) },
                    { label: 'Stop', onPress: () => stop(r), destructive: true, confirmTitle: c.title, confirmMessage: c.message, confirmLabel: c.confirmLabel },
                  ]}
                />
              }
            />
          );
        })}
      </Group>
    );
  };

  return (
    <Screen scroll>
      <View style={{ gap: space.sm }}>
        <Button label="Back" variant="ghost" size="sm" onPress={onBack} />
        <Header title="Category rules" subtitle={RULE_NOTE} />
      </View>
      {error !== null && <Notice tone="danger">{error}</Notice>}
      {group('By name', 'name')}
      {group('By words', 'words')}
      {rules.length === 0 && error === null && <Text tone="muted">No rules yet.</Text>}
      <Button label="Add words" variant="secondary" onPress={() => setDraft({ kind: 'words', text: '', direction: 'out', category: null })} block />
      <Text variant="meta" tone="muted">
        For a rule by name, open a payment, or a name under People and shops.
      </Text>
      <RuleSheet
        draft={draft}
        onClose={() => setDraft(null)}
        onSaved={() => {
          setDraft(null);
          load();
        }}
      />
    </Screen>
  );
}
