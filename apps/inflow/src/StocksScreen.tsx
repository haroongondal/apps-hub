import React, { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { Button, Group, Header, Notice, Row, Screen, Text, confirmAction, space } from '@apps-hub/ui';
import InflowCore, { addCapturedListener, type Item, type ItemFilter, type StocksMonth } from 'inflow-core';
import { whenLabel } from './format.ts';
import { ItemSheet } from './ItemSheet.tsx';
import { LOAD_ERROR, SAVE_ERROR } from './messages.ts';
import { formatAmount, monthLabel, monthRange, shiftMonth } from './money.ts';
import { itemRenameTarget } from './RecordMenus.tsx';
import { RenameSheet, type RenameTarget } from './RenameSheet.tsx';
import { AI_OFF_STOCKS, STOCK_GROUPS, STOCKS_NOTE, stockLine, stockTitle, stopStocksConfirm } from './stocks.ts';

// Trades, dividends and cash of one month, each opening the message it came from.
export function StocksScreen({ onBack, onOpen }: { onBack: () => void; onOpen: (filter: ItemFilter, title: string) => void }) {
  const today = new Date();
  const [ym, setYm] = useState({ year: today.getFullYear(), month: today.getMonth() });
  const [data, setData] = useState<StocksMonth | null>(null);
  const [aiOn, setAiOn] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Item | null>(null);
  const [renaming, setRenaming] = useState<RenameTarget | null>(null);

  const load = useCallback(() => {
    try {
      const { from, to } = monthRange(ym.year, ym.month);
      setData(InflowCore.stocks(from, to));
      setAiOn(InflowCore.aiStatus().on);
      setError(null);
    } catch {
      setError(LOAD_ERROR);
    }
  }, [ym]);
  useEffect(() => {
    load();
    const sub = addCapturedListener(load);
    return () => sub.remove();
  }, [load]);

  const openMessage = (itemId: number) => {
    try {
      setSelected(InflowCore.getItem(itemId));
    } catch {
      setError(LOAD_ERROR);
    }
  };
  const stop = (key: string) => {
    try {
      InflowCore.unmarkStockSender(key);
    } catch {
      setError(SAVE_ERROR);
      return;
    }
    load();
  };

  const now = Date.now();
  const isCurrent = ym.year === today.getFullYear() && ym.month === today.getMonth();
  const senders = data?.senders ?? [];
  const from = (sender: string | null, at: number) => `${sender ?? 'Unknown'} · ${whenLabel(at, now)}`;

  return (
    <Screen scroll>
      <View style={{ gap: space.sm }}>
        <Button label="Back" variant="ghost" size="sm" onPress={onBack} />
        <Header title="Stocks" subtitle={STOCKS_NOTE} />
      </View>
      {error !== null && <Notice tone="danger">{error}</Notice>}
      {data !== null && senders.length === 0 && (
        <Notice title="No sender yet">Open a message from your broker, then tap “This sender writes about my stocks”.</Notice>
      )}
      {senders.length > 0 && !aiOn && <Notice>{AI_OFF_STOCKS}</Notice>}
      {senders.length > 0 && (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Button label="Previous" variant="ghost" size="sm" onPress={() => setYm((p) => shiftMonth(p.year, p.month, -1))} />
          <Text variant="bodyStrong">{monthLabel(ym.year, ym.month)}</Text>
          <Button label="Next" variant="ghost" size="sm" onPress={() => setYm((p) => shiftMonth(p.year, p.month, 1))} disabled={isCurrent} />
        </View>
      )}
      {senders.length > 0 && data?.events.length === 0 && data.unsure.length === 0 && <Text tone="muted">Nothing in this month’s messages yet.</Text>}
      {STOCK_GROUPS.map((g) => {
        const rows = (data?.events ?? []).filter((e) => g.kinds.includes(e.kind));
        return (
          rows.length > 0 && (
            <Group key={g.title} title={g.title}>
              {rows.map((e) => {
                const line = stockLine(e);
                return (
                  <Row
                    key={e.id}
                    title={stockTitle(e)}
                    subtitle={
                      <View style={{ gap: 2 }}>
                        {line !== null && <Text variant="meta">{line}</Text>}
                        <Text variant="caption" tone="muted">{from(e.sender, e.at)}</Text>
                      </View>
                    }
                    trailing={e.amount !== null ? <Text variant="data">{formatAmount(e.amount, e.currency)}</Text> : undefined}
                    onPress={() => openMessage(e.itemId)}
                    accessibilityHint="Opens the message"
                  />
                );
              })}
            </Group>
          )
        );
      })}
      {data !== null && data.unsure.length > 0 && (
        <Group title="Look at these yourself" footer="Inflow wasn't sure of everything in these messages, so what it could not check is not listed above.">
          {data.unsure.map((u) => (
            <Row key={u.itemId} title={from(u.sender, u.at)} onPress={() => openMessage(u.itemId)} accessibilityHint="Opens the message" />
          ))}
        </Group>
      )}
      {senders.length > 0 && (
        <Group title="Senders">
          {senders.map((s) => {
            const c = stopStocksConfirm(s.name, s.entries, s.taken, s.held);
            return (
              <Row
                key={s.key}
                title={s.name}
                trailing={<Button label="Stop" variant="ghost" size="sm" accessibilityLabel={`Stop reading ${s.name} for stocks`} onPress={() => confirmAction({ title: c.title, message: c.message, confirmLabel: c.confirmLabel, onConfirm: () => stop(s.key) })} />}
              />
            );
          })}
        </Group>
      )}
      <ItemSheet
        item={selected}
        onClose={() => {
          setSelected(null);
          load();   // its sender may have been stopped there
        }}
        onRename={(item) => {
          setSelected(null);
          setRenaming(itemRenameTarget(item));
        }}
        onDeleted={() => {
          setSelected(null);
          load();
        }}
        onShowSender={(name) => {
          setSelected(null);
          onOpen({ kind: 'sender', name }, name);
        }}
      />
      <RenameSheet
        target={renaming}
        onClose={() => setRenaming(null)}
        onSaved={() => {
          setRenaming(null);
          load();
        }}
      />
    </Screen>
  );
}
