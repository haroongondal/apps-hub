import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { Button, Empty, Group, Header, Notice, Pill, Row, Screen, Text, space } from '@apps-hub/ui';
import type { State, SuggestionRow } from '@apps-hub/autopilot-contract';
import InflowCore, { addSuggestionsListener, type PaidHint } from 'inflow-core';
import { ACTION_ERRORS, groupByState, paidHintsFor, paidPrompt, payWithDeputyMessage, runDoneMessage, runWill, sourceOf, suggestionSubtitle, TRY_AGAIN } from './autopilot.ts';
import { EMPTY } from './empty.ts';
import { LOAD_ERROR } from './messages.ts';
import { useHardwareBack } from './useHardwareBack.ts';
import { UntrustedWifiLine } from './UntrustedWifiLine.tsx';

const DONE_GONE = 'That bill is no longer waiting, so nothing changed.';
const STATE_LABEL: Record<State, string> = { waiting: 'Waiting', started: 'Started', done: 'Done', skipped: 'Skipped', expired: 'Expired' };

export interface ActionMessage {
  tone: 'neutral' | 'danger';
  text: string;
  // Repeats the call that failed (Try again).
  retry?: () => void;
}

// A message, with Try again when the call can be repeated.
export function ActionNotice({ message }: { message: ActionMessage }) {
  const { retry } = message;
  return (
    <Notice tone={message.tone} action={retry ? <Button label={TRY_AGAIN} size="sm" onPress={retry} /> : undefined}>
      {message.text}
    </Notice>
  );
}

const bankAppIsSet = (): boolean => {
  try {
    return InflowCore.autopilotSettings().bankApp !== null;
  } catch {
    return false;
  }
};

// "Looks paid?" hints for the waiting bills; a failed read only means no prompt.
export function loadPaidHints(rows: SuggestionRow[]): Map<number, PaidHint> {
  try {
    return paidHintsFor(rows, InflowCore.looksPaid());
  } catch {
    return new Map();
  }
}

export interface SuggestionActions {
  run: (row: SuggestionRow) => void;
  skip: (id: number) => void;
  pay: (id: number) => void;
  done: (id: number) => void;
  notYet: (hint: PaidHint) => void;
  message: ActionMessage | null;
}

// Run, Skip, Done and Not yet for any list of suggestions; onChanged reloads the list after each one.
export function useSuggestionActions(onChanged: () => void): SuggestionActions {
  const [message, setMessage] = useState<ActionMessage | null>(null);
  const paying = useRef(false);
  const run = (row: SuggestionRow) => {
    try {
      // null: it started. Text: why it could not, written for the owner.
      const reason = InflowCore.runSuggestion(row.id);
      setMessage(reason === null ? { tone: 'neutral', text: runDoneMessage(row.kind, bankAppIsSet()) } : { tone: 'danger', text: reason });
    } catch {
      setMessage({ tone: 'danger', text: ACTION_ERRORS.run, retry: () => run(row) });
    }
    onChanged();
  };
  const skip = (id: number) => {
    try {
      InflowCore.skipSuggestion(id);
      setMessage(null);
    } catch {
      setMessage({ tone: 'danger', text: ACTION_ERRORS.skip, retry: () => skip(id) });
    }
    onChanged();
  };
  // Pay with Deputy: the answer comes once the owner is done in Deputy, so a second tap meanwhile is ignored.
  const pay = (id: number) => {
    if (paying.current) return;
    paying.current = true;
    InflowCore.proposeToDeputy(id)
      .then((outcome) => setMessage(payWithDeputyMessage(outcome)))
      .catch(() => setMessage({ tone: 'danger', text: ACTION_ERRORS.pay, retry: () => pay(id) }))
      .finally(() => {
        paying.current = false;
        onChanged();
      });
  };
  // Done and Not yet answer "Looks paid?"; only Done moves the bill.
  const done = (id: number) => {
    try {
      setMessage(InflowCore.doneSuggestion(id) ? null : { tone: 'neutral', text: DONE_GONE });
    } catch {
      setMessage({ tone: 'danger', text: ACTION_ERRORS.done, retry: () => done(id) });
    }
    onChanged();
  };
  const notYet = (hint: PaidHint) => {
    try {
      InflowCore.notYetPaid(hint.suggestionId, hint.txnId);
    } catch {
      // The prompt simply shows again next time.
    }
    onChanged();
  };
  return { run, skip, pay, done, notYet, message };
}

export function SuggestionRowItem({ row, now, actions, paid }: { row: SuggestionRow; now: number; actions: SuggestionActions; paid?: PaidHint }) {
  const { run: onRun, skip: onSkip, pay: onPay } = actions;
  const waiting = row.state === 'waiting';
  // The message it came from names who and where (never its text); this list is shown only while Inflow is unlocked.
  const source = useMemo(() => {
    try {
      return sourceOf(InflowCore.getItem(row.item_id));
    } catch {
      return null;
    }
  }, [row.item_id]);
  return (
    <Row
      title={row.title}
      subtitle={suggestionSubtitle(row, source, now)}
      trailing={
        waiting ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
            <Button label="Run" size="sm" onPress={() => onRun(row)} accessibilityHint={`Run: ${row.title}`} />
            <Button label="Skip" variant="ghost" size="sm" onPress={() => onSkip(row.id)} accessibilityHint={`Skip: ${row.title}`} />
          </View>
        ) : (
          <Pill label={STATE_LABEL[row.state]} />
        )
      }
    >
      {waiting && row.kind === 'bill' && paid !== undefined && (
        <View style={{ gap: space.xs }}>
          <Text variant="caption">{paidPrompt(paid, now)}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
            <Button label="Done" variant="secondary" size="sm" onPress={() => actions.done(row.id)} accessibilityHint={`Mark as paid: ${row.title}`} />
            <Button label="Not yet" variant="ghost" size="sm" onPress={() => actions.notYet(paid)} accessibilityHint={`Not paid yet: ${row.title}`} />
          </View>
        </View>
      )}
      {waiting && row.kind === 'bill' && <Button label="Pay with Deputy" variant="ghost" size="sm" onPress={() => onPay(row.id)} accessibilityHint={`Ask Deputy to help pay: ${row.title}`} />}
      {/* Below the button, so the line appearing never moves the button under a finger. */}
      {waiting && row.kind === 'bill' && <UntrustedWifiLine />}
      {waiting && (
        <Text variant="caption" tone="muted">
          {runWill(row.kind, bankAppIsSet())}
        </Text>
      )}
    </Row>
  );
}

// Everything Autopilot suggested: what is waiting, and what was run, skipped or ran out.
export function SuggestionsScreen({ onBack, onOpenAutopilot }: { onBack: () => void; onOpenAutopilot?: () => void }) {
  useHardwareBack(onBack);
  const [rows, setRows] = useState<SuggestionRow[]>([]);
  const [paid, setPaid] = useState<Map<number, PaidHint>>(new Map());
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    try {
      const next = InflowCore.suggestions(['waiting', 'started', 'done', 'skipped', 'expired'], 200);
      setRows(next);
      setPaid(loadPaidHints(next));
      setError(null);
    } catch {
      setError(LOAD_ERROR);
    } finally {
      setLoaded(true);
    }
  }, []);
  useEffect(() => {
    load();
    const sub = addSuggestionsListener(load);
    return () => sub.remove();
  }, [load]);
  const actions = useSuggestionActions(load);
  const { message } = actions;

  const { waiting, history } = groupByState(rows);
  const now = Date.now();
  return (
    <Screen scroll>
      <Button label="Back" variant="ghost" size="sm" onPress={onBack} />
      <Header title="Suggestions" />
      {error !== null && (
        <Notice tone="danger" action={<Button label={TRY_AGAIN} size="sm" onPress={load} />}>
          {error}
        </Notice>
      )}
      {message !== null && <ActionNotice message={message} />}
      {loaded && error === null && rows.length === 0 && (
        <Empty
          title={EMPTY.suggestions.title}
          body={EMPTY.suggestions.body}
          action={onOpenAutopilot ? <Button label={EMPTY.suggestions.action} onPress={onOpenAutopilot} accessibilityHint="Opens Autopilot settings" /> : undefined}
        />
      )}
      {waiting.length > 0 && (
        <Group title="Waiting">
          {waiting.map((r) => (
            <SuggestionRowItem key={r.id} row={r} now={now} actions={actions} paid={paid.get(r.id)} />
          ))}
        </Group>
      )}
      {history.length > 0 && (
        <Group title="History">
          {history.map((r) => (
            <SuggestionRowItem key={r.id} row={r} now={now} actions={actions} />
          ))}
        </Group>
      )}
    </Screen>
  );
}
