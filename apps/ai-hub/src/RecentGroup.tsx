import React, { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { Button, Group, Notice, Row, Text, confirmAction, space } from '@apps-hub/ui';
import { calls, clearCalls, type CallInfo } from 'ai-hub-core';
import { useRefreshOnForeground } from './useRefreshOnForeground.ts';
import { acceptResult, nextRequestId } from './read-order.ts';
import { plainError, recentRows, requestText } from './format.ts';
import { failureNotice, newestFailure } from './guide.ts';

export interface CallsState {
  list: CallInfo[];
  error: string | null;
  clear: () => void;
  refresh: () => void;
}

/** The request log, read once here so the notice at the top and Recent requests below show the same state. */
export function useCalls(): CallsState {
  const [list, setList] = useState<CallInfo[]>([]);
  const [error, setError] = useState<string | null>(null);

  const reads = useRef(0);
  // Only the newest read lands: one started before Clear must not bring the cleared requests back.
  const refresh = () => {
    const id = nextRequestId(reads);
    return calls().then(
      (next) => acceptResult(reads.current, id) && setList(next),
      (e) => acceptResult(reads.current, id) && setError(plainError(e)),
    );
  };
  useEffect(() => {
    refresh();
  }, []);
  useRefreshOnForeground(refresh);

  const clear = () =>
    confirmAction({
      title: 'Clear recent requests?',
      message: 'The list of which app asked for what is removed. The totals per app stay.',
      confirmLabel: 'Clear',
      onConfirm: () => {
        setError(null);
        clearCalls()
          .then(refresh)
          .catch((e) => setError(plainError(e)));
      },
    });

  return { list, error, clear, refresh };
}

/** The newest failure and its reason, at the top: at the bottom of the page nobody saw it. */
export function NewestFailure({ calls: { list } }: { calls: CallsState }) {
  const now = Date.now();
  const call = newestFailure(list, now);
  if (!call) return null;
  const { title, body } = failureNotice(call, now);
  return (
    <Notice tone="warn" title={title}>
      {body}
    </Notice>
  );
}

// (my call) The owner decides whether this log stays. It holds the app, the job, the service and the time, never what was asked or answered.
export function RecentGroup({ calls: { list, error, clear } }: { calls: CallsState }) {
  const now = Date.now();
  const [showAll, setShowAll] = useState(false);
  const { first, rest, toggle } = recentRows(list, showAll);
  const row = (call: CallInfo, i: number) => <Row key={`${call.time}-${i}`} title={call.label} subtitle={requestText(call, now)} />;
  return (
    <View style={{ gap: space.md }}>
      {/* Clear and the toggle sit above the older rows, so neither is ever 200 rows away. */}
      <Group
        title="Recent requests"
        trailing={list.length > 0 ? <Button label="Clear" accessibilityLabel="Clear recent requests" variant="ghost" size="sm" onPress={clear} /> : undefined}
      >
        {first.map(row)}
        {toggle && <Row {...toggle} onPress={() => setShowAll((all) => !all)} accessibilityState={{ expanded: showAll }} />}
        {rest.map((call, i) => row(call, first.length + i))}
      </Group>
      {list.length === 0 && <Text tone="muted">No requests yet.</Text>}
      {error && <Notice tone="danger">{error}</Notice>}
    </View>
  );
}
