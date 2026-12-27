import React, { useEffect, useState } from 'react';
import { Keyboard, View } from 'react-native';
import { Button, Field, Group, Notice, Pill, Readout, Row, Text, space, type Tone } from '@apps-hub/ui';
import DeputyAgent, { type Gate, type RunEvent, type RunSnapshot, type RunStatus, type ServiceState } from 'deputy-agent';
import { ENDING_LABELS, costLabel, endingActions, stepDetails, stepLine, type EndingAction } from './runText';
import { canRun } from './setup';
import { SpeakTask } from './SpeakTask';
import { UntrustedWifiLine } from './UntrustedWifiLine';

const VERDICTS: Record<Extract<RunEvent, { type: 'step' }>['verdict'], { label: string; tone: Tone }> = {
  allow: { label: 'Allowed', tone: 'neutral' },
  confirm: { label: 'Asked you', tone: 'warn' },
  deny: { label: 'Refused', tone: 'danger' },
  none: { label: 'No action', tone: 'neutral' },
  question: { label: 'Question', tone: 'accent' },
};

const ENDINGS: Record<RunStatus, { title: string; tone: Tone }> = {
  done: { title: 'Task done', tone: 'ok' },
  failed: { title: 'Task failed', tone: 'danger' },
  stopped: { title: 'You stopped the task', tone: 'neutral' },
  declined: { title: 'You said no, so Deputy stopped', tone: 'neutral' },
  capped: { title: 'Deputy hit a limit', tone: 'warn' },
  interrupted: { title: 'The task was cut off', tone: 'warn' },
};

// The run the Task field started and its exact text: only that one gets Try again (see endingActions). Kept outside the
// component so it outlives a tab switch, and only in memory: it is gone when Deputy's process ends.
const own: { last: { runId: string; task: string } | null } = { last: null };

export function RunPanel({ state, refresh, onRaiseLimit }: { state: ServiceState; refresh: () => void; onRaiseLimit: () => void }) {
  const [task, setTask] = useState('');
  const [run, setRun] = useState<RunSnapshot>(() => DeputyAgent.getRun());
  const [error, setError] = useState<string | null>(null);
  const [details, setDetails] = useState(false);

  useEffect(() => setRun(DeputyAgent.getRun()), [state]);
  useEffect(() => {
    const sub = DeputyAgent.addListener('onRunEvent', () => setRun(DeputyAgent.getRun()));
    return () => sub.remove();
  }, []);

  const start = (text: string) => {
    const { runId, error } = DeputyAgent.startRun(text.trim());
    if (runId) own.last = { runId, task: text.trim() };
    setError(error);
    setRun(DeputyAgent.getRun());
    refresh();
  };

  const steps = run.events.filter((e) => e.type === 'step');
  const end = run.events.find((e) => e.type === 'finished');
  const cost = run.events.reduce((usd, e) => ('costUsd' in e ? e.costUsd : usd), 0);
  const ownStart = own.last !== null && own.last.runId === run.runId;
  // The text of the last run, for Change the task: this field's own, else History's record of it.
  const lastText = () => (ownStart ? own.last?.task : DeputyAgent.listRuns(5).find((r) => r.runId === run.runId)?.task) ?? '';
  const act = (a: EndingAction) => {
    if (a === 'retry') start(own.last?.task ?? '');
    else if (a === 'edit') setTask(lastText());
    else onRaiseLimit();
  };
  const actions = end?.type === 'finished' && !run.active ? endingActions(end.status, ownStart) : [];

  return (
    <>
      <Group
        title="Task"
        footer={state.runActive ? 'Deputy is doing a task. Stop it to start another.' : canRun(state) ? undefined : 'Finish the setup rows marked To do first.'}
      >
        <View style={{ padding: space.lg, gap: space.md }}>
          <SpeakTask onHeard={setTask} disabled={!canRun(state)} />
          <Field label="Or type it" value={task} onChangeText={setTask} placeholder="Open the clock app and tell me my next alarm" multiline />
          <Button label="Run" onPress={() => start(task)} disabled={!canRun(state) || task.trim() === ''} block />
          {error && (
            <Notice tone="danger" title="Deputy didn't start">
              {error}
            </Notice>
          )}
        </View>
      </Group>
      {run.runId && (
        <Group title={run.active ? 'Current task' : 'Last task'}>
          <View style={{ padding: space.lg, gap: space.md }}>
            {run.gate && <GateCard key={run.gate.id} gate={run.gate} onAnswered={() => setRun(DeputyAgent.getRun())} />}
            {end?.type === 'finished' && (
              <Notice tone={ENDINGS[end.status].tone} title={ENDINGS[end.status].title}>
                {end.summary ?? ''}
              </Notice>
            )}
            {actions.length > 0 && (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                {actions.map((a, i) => (
                  <Button
                    key={a}
                    label={ENDING_LABELS[a]}
                    variant={i === 0 ? 'primary' : 'secondary'}
                    onPress={() => act(a)}
                    disabled={a === 'retry' && (!canRun(state) || state.runActive)}
                  />
                ))}
              </View>
            )}
            <Readout value={costLabel(cost)} label={run.active ? 'Cost so far' : 'Cost'} />
            {run.active && <Button label="Stop" variant="danger" onPress={() => DeputyAgent.stopRun()} block />}
          </View>
          {steps.map((s, i) => (s.type === 'step' ? <StepRow key={i} step={s} details={details} /> : null))}
          {steps.length > 0 && <DetailsRow open={details} onToggle={() => setDetails((d) => !d)} />}
        </Group>
      )}
    </>
  );
}

/** A step as the owner reads it: the action and its result. With Details open, how long it took as a second line. */
export function StepRow({ step: s, details = false }: { step: Extract<RunEvent, { type: 'step' }>; details?: boolean }) {
  const timing = details ? stepDetails(s) : '';
  return <Row title={`${s.n}. ${s.action}`} subtitle={timing ? `${stepLine(s)}\n${timing}` : stepLine(s)} trailing={<Pill {...VERDICTS[s.verdict]} />} />;
}

/** The one row that shows or hides the step timings (P2: developer numbers stay out of the owner's first view). */
export function DetailsRow({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <Row
      title={open ? 'Hide details' : 'Details'}
      subtitle={open ? undefined : 'How long each step took'}
      onPress={onToggle}
      accessibilityState={{ expanded: open }}
      accessibilityHint={open ? 'Hides the step timings' : 'Shows how long Deputy thought and acted at each step'}
    />
  );
}

function GateCard({ gate, onAnswered }: { gate: Gate; onAnswered: () => void }) {
  const [text, setText] = useState('');
  const [stale, setStale] = useState(false);
  const answer = (approve: boolean, reply: string | null) => {
    // Taps reach Send with the keyboard up; the run's one Back would only close it and Deputy would stay in front.
    Keyboard.dismiss();
    setStale(!DeputyAgent.resolveGate(gate.id, approve, reply));
    onAnswered();
  };

  if (gate.kind === 'question') {
    return (
      <Notice tone="accent" title="Deputy has a question">
        <View style={{ gap: space.sm }}>
          <Text>{gate.action}</Text>
          {gate.options.map((o) => (
            <Button key={o} label={o} variant="secondary" onPress={() => answer(false, o)} block />
          ))}
          <Field label="Your answer" value={text} onChangeText={setText} />
          <Button label="Send answer" onPress={() => answer(false, text.trim())} disabled={text.trim() === ''} block />
          {stale && <Text tone="muted">That question has expired or was already answered.</Text>}
        </View>
      </Notice>
    );
  }
  return (
    <Notice tone="warn" title="Deputy needs your OK">
      <View style={{ gap: space.sm }}>
        <Text>{`${gate.action}${gate.target ? ` "${gate.target}"` : ''} in ${gate.app}`}</Text>
        {gate.details && <Text>{gate.details}</Text>}
        {gate.draftText && <Text>{`Text: ${gate.draftText}`}</Text>}
        {gate.reason && <Text tone="muted">{`Deputy says: ${gate.reason}`}</Text>}
        <Button label="Approve" onPress={() => answer(true, null)} block />
        <Button label="Deny" variant="secondary" onPress={() => answer(false, null)} block />
        {/* Below the buttons, so the line appearing never moves Approve or Deny under a finger. */}
        {gate.payment === true && <UntrustedWifiLine />}
        {stale && <Text tone="muted">That request has expired or was already answered.</Text>}
      </View>
    </Notice>
  );
}
