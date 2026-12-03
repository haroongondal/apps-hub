import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, View } from 'react-native';
import { Button, Header, Notice, Screen, TabBar, ThemeProvider, useTheme } from '@apps-hub/ui';
import DeputyAgent, { type Draft, type QuickDraft } from 'deputy-agent';
import { AppsScreen } from './src/AppsScreen';
import { Drafts } from './src/Drafts';
import { History } from './src/History';
import { QuickDraftSheet } from './src/QuickDraftSheet';
import { Repeating } from './src/Repeating';
import { RunPanel } from './src/RunPanel';
import { SavedTasks } from './src/SavedTasks';
import { SettingsScreen } from './src/SettingsScreen';
import { SharedTextSheet, type SharedInput } from './src/SharedTextSheet';
import { draftsWaiting, newestDraft } from './src/runText';
import { setupComplete, setupRows, stopped } from './src/setup';
import { draftRow } from './src/share';

type Tab = 'tasks' | 'repeat' | 'apps' | 'settings';

const TABS: ReadonlyArray<{ key: Tab; label: string }> = [
  { key: 'tasks', label: 'Tasks' },
  { key: 'repeat', label: 'Repeating' },
  { key: 'apps', label: 'Apps' },
  { key: 'settings', label: 'Settings' },
];

export default function App() {
  return (
    <ThemeProvider brand="deputy">
      <Home />
    </ThemeProvider>
  );
}

function Home() {
  const { c } = useTheme();
  const [state, setState] = useState(() => DeputyAgent.getServiceState());
  const [tab, setTab] = useState<Tab>('tasks');
  // Where Settings should scroll to when it opens: Limits, from a capped task's "Raise the limit".
  const [settingsAt, setSettingsAt] = useState<'limits' | null>(null);
  const raiseLimit = useCallback(() => {
    setSettingsAt('limits');
    setTab('settings');
  }, []);
  const settingsReached = useCallback(() => setSettingsAt(null), []);

  const [drafts, setDrafts] = useState<Draft[]>(() => DeputyAgent.listDrafts());
  const [shared, setShared] = useState<{ key: number; input: SharedInput } | null>(null);
  const [quick, setQuick] = useState<{ key: number; input: QuickDraft } | null>(null);

  const refresh = useCallback(() => setState(DeputyAgent.getServiceState()), []);

  // A new share replaces whatever sheet is open (the app that proposed a replaced task hears it was not kept); the key resets its typed instruction.
  const proposal = useRef<string | null>(null);
  const open = useCallback((input: SharedInput) => {
    if (proposal.current) DeputyAgent.settleProposal(proposal.current, false);
    proposal.current = input.proposalId;
    setQuick(null);
    setTab('tasks');
    setShared({ key: Date.now(), input });
  }, []);
  const close = useCallback((kept: boolean) => {
    if (proposal.current) DeputyAgent.settleProposal(proposal.current, kept);
    proposal.current = null;
    setShared(null);
  }, []);
  const takeShare = useCallback(() => {
    const s = DeputyAgent.takeSharedText();
    if (s) open({ id: null, instruction: '', ...s, source: null, apps: [], proposalId: null });
  }, [open]);
  const takeProposal = useCallback(() => {
    const p = DeputyAgent.takeProposal();
    if (p) open({ id: null, instruction: p.instruction, text: p.text, subject: null, cut: false, source: p.source, apps: p.apps, proposalId: p.id });
  }, [open]);

  // The tile or a pinned saved task: a draft sheet only. It replaces an open share sheet the way a new share does.
  const takeQuick = useCallback(() => {
    const q = DeputyAgent.takeQuickDraft();
    if (!q) return;
    close(false);
    setTab('tasks');
    setQuick({ key: Date.now(), input: q });
  }, [close]);

  useEffect(() => {
    takeShare();
    takeProposal();
    takeQuick();
    const subs = [
      DeputyAgent.addListener('onShare', takeShare),
      DeputyAgent.addListener('onProposal', takeProposal),
      DeputyAgent.addListener('onQuickDraft', takeQuick),
    ];
    return () => subs.forEach((s) => s.remove());
  }, [takeShare, takeProposal, takeQuick]);

  useEffect(() => DeputyAgent.setPalette(JSON.stringify(c)), [c]);
  // Here, not in RunPanel: a run can end while another tab is open.
  useEffect(() => {
    const sub = DeputyAgent.addListener('onRunEvent', (e) => e.type === 'finished' && refresh());
    return () => sub.remove();
  }, [refresh]);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => s === 'active' && refresh());
    return () => sub.remove();
  }, [refresh]);

  const openSetup = <Button label="Open setup" variant="secondary" size="sm" onPress={() => setTab('settings')} />;
  const openDraft = useCallback(
    (d: Draft) => open({ id: d.id, instruction: d.instruction, text: d.text, subject: d.subject, cut: false, source: d.source, apps: d.apps, proposalId: null }),
    [open],
  );
  // P4: drafts wait below the fold, so a notice above the task field says so. Opening a draft only shows its sheet.
  const waiting = draftsWaiting(drafts.map((d) => ({ ...draftRow(d), createdAt: d.createdAt })));
  const newest = newestDraft(drafts);

  return (
    <>
      <View style={{ flex: 1 }}>
        {tab === 'tasks' && (
          <Screen scroll>
            <Header title="Deputy" subtitle="Tell Deputy a task, and it works your phone's apps to do it." />
            {!state.accessibilityEnabled ? (
              <Notice tone="danger" title="Deputy is off" action={openSetup}>
                Turn on the Deputy accessibility service. Without it Deputy cannot read or tap other apps.
              </Notice>
            ) : stopped(state) ? (
              <Notice tone="danger" title="Deputy was stopped" action={openSetup}>
                The accessibility service is switched on but not running. Switch it off and on again in Accessibility settings.
              </Notice>
            ) : (
              !setupComplete(setupRows(state)) && (
                <Notice tone="warn" title="Setup isn't finished" action={openSetup}>
                  Finish the rows marked To do in Settings.
                </Notice>
              )
            )}
            {waiting && (
              <Notice tone="accent" title={waiting.title} action={<Button label="Open" variant="secondary" size="sm" onPress={() => newest && openDraft(newest)} />}>
                {waiting.body}
              </Notice>
            )}
            <RunPanel state={state} refresh={refresh} onRaiseLimit={raiseLimit} />
            <Drafts
              drafts={drafts}
              onOpen={openDraft}
              onDelete={(d) => {
                DeputyAgent.deleteDraft(d.id);
                setDrafts(DeputyAgent.listDrafts());
              }}
            />
            <SavedTasks state={state} refresh={refresh} />
            <History state={state} refresh={refresh} />
          </Screen>
        )}
        {tab === 'repeat' && <Repeating state={state} />}
        {tab === 'apps' && <AppsScreen />}
        {tab === 'settings' && <SettingsScreen state={state} refresh={refresh} at={settingsAt} onAt={settingsReached} />}
      </View>
      <TabBar tabs={TABS} value={tab} onChange={setTab} />
      {shared && (
        <SharedTextSheet
          key={shared.key}
          input={shared.input}
          state={state}
          onClose={close}
          onSaved={() => setDrafts(DeputyAgent.listDrafts())}
          refresh={refresh}
        />
      )}
      {quick && <QuickDraftSheet key={quick.key} input={quick.input} state={state} onClose={() => setQuick(null)} refresh={refresh} />}
    </>
  );
}
