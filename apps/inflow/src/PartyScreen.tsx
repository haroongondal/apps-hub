import React, { useCallback, useState } from 'react';
import { View } from 'react-native';
import { Button, Group, Notice, Row, Text, confirmAction, space } from '@apps-hub/ui';
import { EMPTY } from './empty.ts';
import InflowCore from 'inflow-core';
import { SAVE_ERROR } from './messages.ts';
import { RULE_NOTE, formatAmount } from './money.ts';
import { deleteRuleConfirm } from './records.ts';
import { RuleSheet, type RuleDraft } from './RuleSheet.tsx';
import { TxnsScreen } from './TxnsScreen.tsx';

type Totals = ReturnType<typeof InflowCore.partyTotals>;

// Every transaction with one person or shop (or between the owner's own accounts), all months, newest first.
export function PartyScreen({ title, name, own, onBack }: { title: string; name: string | null; own: boolean; onBack: () => void }) {
  const [totals, setTotals] = useState<Totals>([]);
  // The categories always used for this name, one way each; null when it can have none.
  const [rules, setRules] = useState<ReturnType<typeof InflowCore.nameRules>>(null);
  const [draft, setDraft] = useState<RuleDraft | null>(null);
  const [failed, setFailed] = useState(false);
  const [saves, setSaves] = useState(0);   // a changed rule moves payments: a new number loads the list again

  const loadPage = useCallback((before: number | null, limit: number, beforeId: number | null) => InflowCore.listPartyTxns(name, own, before, limit, beforeId), [name, own, saves]);
  const onReload = useCallback(() => {
    setTotals(InflowCore.partyTotals(name, own));
    setRules(own || name === null ? null : InflowCore.nameRules(name));
  }, [name, own]);

  const stop = (direction: RuleDraft['direction']) => {
    if (name === null) return;
    try {
      InflowCore.deleteRule('name', name, direction);
      setFailed(false);
    } catch {
      setFailed(true);
      return;
    }
    setSaves((n) => n + 1);
  };
  const askStop = (direction: RuleDraft['direction'], category: string) => {
    const c = deleteRuleConfirm({ kind: 'name', name: title, direction, category });
    confirmAction({ title: c.title, message: c.message, confirmLabel: c.confirmLabel, onConfirm: () => stop(direction) });
  };
  // One row for each way money went with them, and for a rule that is there.
  const ways = rules === null ? [] : (['out', 'in'] as const)
    .map((direction) => ({ direction, category: rules[direction] }))
    .filter((r) => r.category !== null || totals.some((t) => (r.direction === 'out' ? t.moneyOut : t.moneyIn) > 0));

  const header = (
    <>
      {failed && <Notice tone="danger">{SAVE_ERROR}</Notice>}
      {totals.map((t) => (
        <Group key={t.currency} title="All time">
          <Row title="Money in" trailing={<Text variant="data">{formatAmount(t.moneyIn, t.currency)}</Text>} />
          <Row title="Money out" trailing={<Text variant="data">{formatAmount(t.moneyOut, t.currency)}</Text>} />
          <Row title="Transactions" trailing={<Text variant="data">{String(t.count)}</Text>} />
        </Group>
      ))}
      {ways.length > 0 && name !== null && (
        <Group title="Always use one category" footer={RULE_NOTE}>
          {ways.map((r) => {
            const what = r.direction === 'out' ? 'Payments to them' : 'Money from them';
            const open = () => setDraft({ kind: 'name', text: name, direction: r.direction, category: r.category, saved: r.category !== null });
            return r.category === null ? (
              <Row key={r.direction} title={what} subtitle="Sorted one by one" onPress={open} accessibilityHint="Chooses one category for all of them" />
            ) : (
              <Row key={r.direction} title={what} subtitle={`Always: ${r.category}`}>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                  <Button label="Change" size="sm" variant="secondary" accessibilityLabel={`Change ${r.category} for ${title}`} onPress={open} />
                  <Button label="Stop" size="sm" variant="secondary" accessibilityLabel={`Stop always using ${r.category} for ${title}`} onPress={() => r.category !== null && askStop(r.direction, r.category)} />
                </View>
              </Row>
            );
          })}
        </Group>
      )}
    </>
  );

  return (
    <>
      <TxnsScreen title={title} header={header} empty={EMPTY.party} loadPage={loadPage} onReload={onReload} onBack={onBack} />
      <RuleSheet
        draft={draft}
        onClose={() => setDraft(null)}
        onSaved={() => {
          setDraft(null);
          setSaves((n) => n + 1);
        }}
      />
    </>
  );
}
