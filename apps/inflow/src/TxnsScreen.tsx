import React, { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { FlatList, View } from 'react-native';
import { Button, Empty, Group, Header, Notice, Screen, space, useTheme } from '@apps-hub/ui';
import type { EmptyCopy } from './empty.ts';
import InflowCore, { addCapturedListener, type Txn } from 'inflow-core';
import { LOAD_ERROR, SAVE_ERROR } from './messages.ts';
import { TxnRow } from './MoneyScreen.tsx';
import { TxnEditSheet } from './TxnEditSheet.tsx';
import { TxnSheet } from './TxnSheet.tsx';

const PAGE = 50;

// One list of transactions, newest first, each with its own sheet: a person's or shop's, or a category's. A new `loadPage` loads it again.
export function TxnsScreen({
  title,
  header,
  empty,
  loadPage,
  onReload,
  onBack,
}: {
  title: string;
  header: ReactNode;
  empty: EmptyCopy;
  loadPage: (before: number | null, limit: number, beforeId: number | null) => Txn[];
  // Reads what the header shows; runs with every reload of the list, so the two never disagree.
  onReload: () => void;
  onBack: () => void;
}) {
  const { c } = useTheme();
  const [txns, setTxns] = useState<Txn[]>([]);
  const [more, setMore] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Txn | null>(null);
  const [editing, setEditing] = useState<Txn | null>(null);
  const busy = useRef(false);
  const count = useRef(0);

  const load = useCallback(
    (reset: boolean, last: Txn | null) => {
      if (busy.current) return;
      busy.current = true;
      try {
        const limit = reset ? Math.max(PAGE, count.current) : PAGE;
        const first = reset || last === null;
        const page = loadPage(first ? null : last.at, limit, first ? null : last.id);
        setTxns((prev) => (reset ? page : [...prev, ...page]));
        count.current = reset ? page.length : count.current + page.length;
        setMore(page.length >= limit);
        if (reset) onReload();
        setError(null);
      } catch {
        setError(LOAD_ERROR);
        setMore(false);
      } finally {
        busy.current = false;
        setLoaded(true);
      }
    },
    [loadPage, onReload],
  );

  useEffect(() => {
    load(true, null);
    const sub = addCapturedListener(() => load(true, null));
    return () => sub.remove();
  }, [load]);

  const remove = (txn: Txn) => {
    try {
      InflowCore.deleteTxn(txn.id);
    } catch {
      setError(SAVE_ERROR);
      return;
    }
    load(true, null);
  };

  const now = Date.now();
  const last = txns.length > 0 ? txns[txns.length - 1] : null;

  return (
    <Screen>
      <View style={{ paddingHorizontal: space.lg, gap: space.sm, paddingBottom: space.md }}>
        <Button label="Back" variant="ghost" size="sm" onPress={onBack} />
        <Header title={title} />
      </View>
      {error !== null && (
        <View style={{ paddingHorizontal: space.lg, paddingBottom: space.md }}>
          <Notice tone="danger">{error}</Notice>
        </View>
      )}
      <FlatList
        style={{ backgroundColor: c.bg }}
        data={txns}
        keyExtractor={(t) => String(t.id)}
        contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: space.xxxl, gap: space.md }}
        ListHeaderComponent={<View style={{ gap: space.xl, paddingBottom: space.lg }}>{header}</View>}
        renderItem={({ item }) => (
          <Group>
            <TxnRow txn={item} now={now} onPress={() => setSelected(item)} onEdit={() => setEditing(item)} onDelete={() => remove(item)} />
          </Group>
        )}
        onEndReached={() => more && last !== null && load(false, last)}
        onEndReachedThreshold={0.5}
        ListEmptyComponent={loaded && error === null ? <Empty title={empty.title} body={empty.body} action={<Button label={empty.action} variant="secondary" onPress={onBack} />} /> : null}
      />
      <TxnSheet
        txn={selected}
        onClose={() => setSelected(null)}
        onChanged={() => load(true, null)}
        onEdit={(t) => {
          setSelected(null);
          setEditing(t);
        }}
        onDeleted={() => {
          setSelected(null);
          load(true, null);
        }}
      />
      <TxnEditSheet
        txn={editing}
        onClose={() => setEditing(null)}
        onSaved={() => {
          setEditing(null);
          load(true, null);
        }}
      />
    </Screen>
  );
}
