import { Button, space, Text } from '@apps-hub/ui';
import { NexusLinks, type LinkAction, type LinkExtras, type LinkResult } from 'nexus-links';
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { startLink } from '../links/readers';
import { addAllOutcome, addedLine, addTodosExtras, outcomeText, type AddTodoInput } from './action-links';

const SHOW_MS = 6000;

/** Starts one action at a time and shows what came of it for a few seconds. */
function useSend() {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  const send = async <A extends LinkAction>(action: A, extras: LinkExtras[A] | null | undefined, say: (result: LinkResult) => string) => {
    if (!extras || busy) return;
    if (timer.current) clearTimeout(timer.current);
    setMessage(null);
    setBusy(true);
    const result: LinkResult = await startLink(NexusLinks, action, extras);
    setBusy(false);
    setMessage(say(result));
    timer.current = setTimeout(() => setMessage(null), SHOW_MS);
  };
  const said = message ? (
    <Text tone="muted" accessibilityLiveRegion="polite">
      {message}
    </Text>
  ) : null;
  return { busy, said, send };
}

interface Props {
  inflow: LinkExtras['com.haroon.inflow.action.ADD_TODO'] | null;
  deputy: LinkExtras['com.haroon.deputy.action.PROPOSE_TASK'] | null;
  // Only on a Minutes action item that reads as a medicine instruction (parseMedicine); absent or null hides the button.
  medicine?: LinkExtras['com.haroon.inflow.action.ADD_MEDICINE'] | null;
}

// One tap sends what this screen shows: never from a service or notification.
export function SendButtons({ inflow, deputy, medicine }: Props) {
  const { busy, said, send } = useSend();
  if (!NexusLinks) return null;
  return (
    <View style={{ gap: space.sm }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        <Button label="Add to Inflow" size="sm" variant="secondary" disabled={busy || !inflow} onPress={() => void send('com.haroon.inflow.action.ADD_TODO', inflow, (r) => outcomeText(r, 'Inflow'))} />
        {medicine ? (
          <Button label="Add medicine to Inflow" size="sm" variant="secondary" disabled={busy} onPress={() => void send('com.haroon.inflow.action.ADD_MEDICINE', medicine, (r) => outcomeText(r, 'Inflow'))} />
        ) : null}
        <Button label="Do with Deputy" size="sm" variant="secondary" disabled={busy || !deputy} onPress={() => void send('com.haroon.deputy.action.PROPOSE_TASK', deputy, (r) => outcomeText(r, 'Deputy'))} />
      </View>
      {said}
    </View>
  );
}

/** Every task of a meeting into Inflow with one unlock; Inflow shows the list and saves it only on Add. */
export function AddAllButton({ todos, undated, added, onAdded }: { todos: AddTodoInput[]; undated: number; added: boolean; onAdded: () => void }) {
  const { busy, said, send } = useSend();
  const extras = addTodosExtras(todos);
  if (!NexusLinks || !extras || extras.titles.length < 2) return null;
  if (added) return <Text tone="muted">{addedLine(todos.length)}</Text>;
  return (
    <View style={{ gap: space.sm }}>
      <Button
        label="Add all to Inflow"
        disabled={busy}
        onPress={() => void send('com.haroon.inflow.action.ADD_TODOS', extras, (r) => {
          if (r.status === 'done') onAdded();
          return addAllOutcome(r, todos.length);
        })}
        accessibilityHint="Opens Inflow with every task, to save them together"
      />
      {undated ? <Text tone="muted">{undated === 1 ? 'One task needs you to choose its date below. Without one it is added with no date.' : `${undated} tasks need you to choose their dates below. Without one they are added with no date.`}</Text> : null}
      {said}
    </View>
  );
}
