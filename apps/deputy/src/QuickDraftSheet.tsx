import React, { useState } from 'react';
import { Button, Field, Group, Notice, Row, Sheet, Text } from '@apps-hub/ui';
import DeputyAgent, { type QuickDraft, type ServiceState } from 'deputy-agent';
import { canStartQuick, initialText, quickDraftCopy } from './quickDraft';
import { canRun } from './setup';
import { SpeakTask } from './SpeakTask';

/**
 * The draft the Quick Settings tile (empty) or a pinned saved-task shortcut (that task's text) opens. Only the Start button starts it,
 * through the same startRun as the Run buttons, so the confirmation gate is unchanged. Closing it keeps nothing.
 */
export function QuickDraftSheet({ input, state, onClose, refresh }: { input: QuickDraft; state: ServiceState; onClose: () => void; refresh: () => void }) {
  const [task, setTask] = useState(() => initialText(input));
  const [apps, setApps] = useState(input.kind === 'task' ? input.apps : []);
  const [error, setError] = useState<string | null>(null);
  const copy = quickDraftCopy(input);

  if (input.kind === 'deleted') {
    return (
      <Sheet visible onClose={onClose} title={copy.title} doneLabel="Close" onDone={onClose}>
        <Notice tone="neutral" title={copy.title}>
          {copy.hint}
        </Notice>
      </Sheet>
    );
  }

  const start = () => {
    const r = DeputyAgent.startRun(task.trim(), apps.map((a) => a.pkg));
    if (r.error) return setError(r.error);
    refresh();
    onClose();
  };

  return (
    <Sheet visible onClose={onClose} title={copy.title} doneLabel="Close" onDone={onClose}>
      {input.kind === 'new' && <SpeakTask onHeard={setTask} disabled={!canRun(state)} button="Start" />}
      <Field label={copy.label} hint={copy.hint} value={task} onChangeText={setTask} placeholder="Open the clock app and tell me my next alarm" multiline />
      {apps.length > 0 && (
        <Group title="Apps it may use" footer="Deputy uses only these apps for this task. Remove them all to let it use any app you allow.">
          {apps.map((a) => (
            <Row
              key={a.pkg}
              title={a.label}
              trailing={<Button label="Remove" variant="ghost" size="sm" accessibilityLabel={`Remove ${a.label}`} onPress={() => setApps((list) => list.filter((x) => x.pkg !== a.pkg))} />}
            />
          ))}
        </Group>
      )}
      <Notice tone="neutral" title="Deputy will ask you before it pays or sends anything">
        It stops and waits for your OK, as with any task you give it.
      </Notice>
      <Button label="Start" onPress={start} disabled={!canStartQuick(state, input, task)} block />
      {!canRun(state) && (
        <Text variant="meta" tone="muted">
          {state.runActive ? 'Deputy is doing a task. Stop it to start another.' : 'Finish the setup rows marked To do in Settings first.'}
        </Text>
      )}
      {error && (
        <Notice tone="danger" title="Deputy didn't start">
          {error}
        </Notice>
      )}
    </Sheet>
  );
}
