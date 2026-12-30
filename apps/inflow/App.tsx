import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, BackHandler, View } from 'react-native';
import { Button, Header, Notice, Screen, TabBar, ThemeProvider } from '@apps-hub/ui';
import InflowCore, { type ItemFilter, type PartyTotal, type ReportRow, type Status } from 'inflow-core';
import { AppsScreen } from './src/AppsScreen.tsx';
import { AskScreen } from './src/AskScreen.tsx';
import { CategoryScreen } from './src/CategoryScreen.tsx';
import { ContactsScreen } from './src/ContactsScreen.tsx';
import { DoctorScreen } from './src/DoctorScreen.tsx';
import { HealthScreen } from './src/HealthScreen.tsx';
import { HomeScreen, type HomePlace } from './src/HomeScreen.tsx';
import { JournalScreen } from './src/JournalScreen.tsx';
import { ListScreen } from './src/ListScreen.tsx';
import { LockScreen } from './src/LockScreen.tsx';
import { appStateDecision } from './src/lockGrace.ts';
import { MedicinesScreen } from './src/MedicinesScreen.tsx';
import { MoneyScreen, type MoneyPlace } from './src/MoneyScreen.tsx';
import { partyTitle } from './src/money.ts';
import { PartyScreen } from './src/PartyScreen.tsx';
import { reportTitle } from './src/report.ts';
import { ReportScreen } from './src/ReportScreen.tsx';
import { LOAD_ERROR } from './src/messages.ts';
import { RulesScreen } from './src/RulesScreen.tsx';
import { SettingsScreen } from './src/SettingsScreen.tsx';
import { SetupScreen } from './src/SetupScreen.tsx';
import { StocksScreen } from './src/StocksScreen.tsx';
import { TodosScreen } from './src/TodosScreen.tsx';
import { VitalsScreen } from './src/VitalsScreen.tsx';
import { setupComplete, setupRows } from './src/setup.ts';
import { useAutoReceipts } from './src/useAutoReceipts.ts';

type Tab = 'home' | 'money' | 'ask' | 'settings';
type Route =
  | { kind: 'items'; filter: ItemFilter; title: string }
  | { kind: 'contacts'; pkg: string; title: string; promo: boolean }
  | { kind: 'apps' }
  | { kind: 'health' }
  | { kind: 'vitals' }
  | { kind: 'medicines' }
  | { kind: 'journal' }
  | { kind: 'doctor' }
  | { kind: 'party'; name: string | null; own: boolean; title: string }
  | { kind: 'category'; category: string | null; currency: string; year: number; month: number }
  | { kind: 'rules' }
  | { kind: 'stocks' }
  | { kind: 'report'; id: number; title: string };

const TABS: ReadonlyArray<{ key: Tab; label: string }> = [
  { key: 'home', label: 'Home' },
  { key: 'money', label: 'Money' },
  { key: 'ask', label: 'Ask AI' },
  { key: 'settings', label: 'Settings' },
];

function readStatus(): Status | null {
  try {
    return InflowCore.getStatus();
  } catch {
    return null;
  }
}

export default function App() {
  return (
    <ThemeProvider brand="inflow">
      <Root />
    </ThemeProvider>
  );
}

function Root() {
  const [locked, setLocked] = useState(true);
  const [status, setStatus] = useState(readStatus);
  const [inSetup, setInSetup] = useState(false);
  const [tab, showTab] = useState<Tab>('home');
  // Where Home and Money were left when a page opened over them. Another tab or a lock forgets it.
  const homePlace = useRef<HomePlace>({ y: 0, query: '' });
  const moneyPlace = useRef<MoneyPlace | null>(null);
  const forgetPlaces = useCallback(() => {
    homePlace.current = { y: 0, query: '' };
    moneyPlace.current = null;
  }, []);
  const setTab = useCallback((t: Tab) => {
    forgetPlaces();
    showTab(t);
  }, [forgetPlaces]);
  const [stack, setStack] = useState<Route[]>([]);
  const [todosOpen, setTodosOpen] = useState(false);
  // When the widget's Add to-do was tapped, 0 when it was not: each tap opens the sheet anew.
  const [addingAt, setAddingAt] = useState(0);
  const [searching, setSearching] = useState(false);
  const searchShown = useCallback(() => setSearching(false), []);
  const [moneyMonth, setMoneyMonth] = useState<{ year: number; month: number } | null>(null);
  const [settingsAt, setSettingsAt] = useState<'ai' | null>(null);

  const lockedRef = useRef(true);
  lockedRef.current = locked;

  // Ask AI's chat stays in the native side's memory through a lock; from here on it gives none of it until the fingerprint.
  const lock = useCallback(() => {
    try {
      InflowCore.lockAskChat();
    } catch {
      // Nothing was open.
    }
    forgetPlaces();
    setLocked(true);
  }, [forgetPlaces]);
  useEffect(lock, [lock]);
  const refresh = useCallback(() => setStatus(readStatus()), []);
  // A tapped report notification or widget waits in the native module; it is read only while unlocked, so a locked phone keeps it until the fingerprint.
  const openTapped = useCallback(() => {
    try {
      const id = InflowCore.takeOpenReport();
      const r = id === null ? null : InflowCore.getReport(id);
      if (r) setStack((s) => [...s, { kind: 'report', id: r.row.id, title: reportTitle(r.row) }]);
    } catch {
      // No report to open: stay where we are.
    }
    // The same for a tap on the home-screen widget: what it asked for replaces whatever was open.
    try {
      const place = InflowCore.takeOpenPlace();
      if (place === null) return;
      setStack(place === 'medicines' ? [{ kind: 'medicines' }] : []);
      setTodosOpen(place === 'todos' || place === 'add-todo');
      setAddingAt(place === 'add-todo' ? Date.now() : 0);
      setMoneyMonth(null);
      setTab(place === 'money' ? 'money' : 'home');
      setSearching(place === 'search');
    } catch {
      // Inflow opens as usual.
    }
  }, []);
  const complete = status !== null && setupComplete(setupRows(status));
  useAutoReceipts(!locked && complete);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      const decision = appStateDecision(s, Date.now());
      if (s === 'background') {
        if (decision !== 'lock') return;
        lock();
        setStack([]);
        setTodosOpen(false);
        setMoneyMonth(null);
        setTab('home');
      } else if (s === 'active') {
        if (decision === 'lock') lock();
        refresh();
        if (decision !== 'lock' && !lockedRef.current) openTapped();
      }
    });
    return () => sub.remove();
  }, [lock, refresh, openTapped]);
  useEffect(() => {
    if (status && !complete) setInSetup(true);
  }, [status, complete]);
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (locked) return false;
      if (stack.length > 0) {
        setStack((s) => s.slice(0, -1));
        return true;
      }
      if (todosOpen) {
        setTodosOpen(false);
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [locked, stack.length, todosOpen]);

  const push = (r: Route) => setStack((s) => [...s, r]);
  const open = (filter: ItemFilter, title: string) => push({ kind: 'items', filter, title });
  const openContacts = (pkg: string, title: string, promo = false) => push({ kind: 'contacts', pkg, title, promo });
  const openParty = (p: PartyTotal) => push({ kind: 'party', name: p.name, own: p.own, title: partyTitle(p) });
  const openReport = (r: Pick<ReportRow, 'id' | 'kind' | 'periodStart' | 'partial'>) => push({ kind: 'report', id: r.id, title: reportTitle(r) });
  const back = () => setStack((s) => s.slice(0, -1));

  if (locked) {
    return (
      <LockScreen
        onUnlocked={() => {
          refresh();
          setLocked(false);
          openTapped();
        }}
      />
    );
  }
  if (status === null) {
    return (
      <Screen scroll>
        <Header title="Inflow" />
        <Notice tone="danger">{LOAD_ERROR}</Notice>
        <Button label="Try again" onPress={refresh} />
      </Screen>
    );
  }
  if (inSetup || !complete) return <SetupScreen status={status} onAction={refresh} onFinished={() => setInSetup(false)} />;

  const top = stack.length > 0 ? stack[stack.length - 1] : null;
  if (top?.kind === 'items') return <ListScreen key={stack.length} title={top.title} filter={top.filter} onBack={back} onOpen={open} />;
  if (top?.kind === 'contacts') {
    const { pkg } = top;
    return <ContactsScreen key={stack.length} title={top.title} pkg={pkg} promo={top.promo} onBack={back} onOpen={open} onOpenPromotions={() => openContacts(pkg, 'Promotions', true)} />;
  }
  if (top?.kind === 'apps') return <AppsScreen key={stack.length} onBack={back} onOpen={open} onOpenContacts={openContacts} />;
  if (top?.kind === 'health') return <HealthScreen key={stack.length} onBack={back} onOpenVitals={() => push({ kind: 'vitals' })} onOpenMedicines={() => push({ kind: 'medicines' })} onOpenJournal={() => push({ kind: 'journal' })} onOpenDoctor={() => push({ kind: 'doctor' })} />;
  if (top?.kind === 'vitals') return <VitalsScreen key={stack.length} onBack={back} />;
  if (top?.kind === 'medicines') return <MedicinesScreen key={stack.length} onBack={back} />;
  if (top?.kind === 'journal') return <JournalScreen key={stack.length} onBack={back} />;
  if (top?.kind === 'doctor') return <DoctorScreen key={stack.length} onBack={back} />;
  if (top?.kind === 'report') return <ReportScreen key={stack.length} id={top.id} title={top.title} onBack={back} />;
  if (top?.kind === 'party') return <PartyScreen key={stack.length} title={top.title} name={top.name} own={top.own} onBack={back} />;
  if (top?.kind === 'stocks') return <StocksScreen key={stack.length} onBack={back} onOpen={open} />;
  if (top?.kind === 'rules') return <RulesScreen key={stack.length} onBack={back} />;
  if (top?.kind === 'category') return <CategoryScreen key={stack.length} category={top.category} currency={top.currency} year={top.year} month={top.month} onBack={back} />;

  // Going on to another screen ends the widget's Add to-do, so coming back does not open its sheet again.
  if (todosOpen) return <TodosScreen key={addingAt} adding={addingAt > 0} onBack={() => setTodosOpen(false)} onOpen={(f, t) => { setAddingAt(0); open(f, t); }} />;

  return (
    <>
      <View style={{ flex: 1 }}>
        {tab === 'home' ? (
          <HomeScreen status={status} refreshStatus={refresh} place={homePlace} onOpen={open} onOpenContacts={openContacts} onOpenMoney={() => setTab('money')} onOpenApps={() => push({ kind: 'apps' })} onOpenTodos={() => { setAddingAt(0); setTodosOpen(true); }} onOpenHealth={() => push({ kind: 'health' })} onOpenMedicines={() => push({ kind: 'medicines' })} searching={searching} onSearching={searchShown} />
        ) : tab === 'money' ? (
          <MoneyScreen status={status} month={moneyMonth} onMonth={setMoneyMonth} place={moneyPlace} onOpenParty={openParty} onOpenCategory={(category, currency, ym) => push({ kind: 'category', category, currency, ...ym })} onOpenRules={() => push({ kind: 'rules' })} onOpenStocks={() => push({ kind: 'stocks' })} onOpenReport={openReport} />
        ) : tab === 'ask' ? (
          <AskScreen onTurnOnAi={() => { setSettingsAt('ai'); setTab('settings'); }} />
        ) : (
          <SettingsScreen status={status} refreshStatus={refresh} at={settingsAt} onAt={() => setSettingsAt(null)} />
        )}
      </View>
      <TabBar tabs={TABS} value={tab} onChange={(t) => { setSettingsAt(null); setMoneyMonth(null); if (t !== tab) setTab(t); }} />
    </>
  );
}
