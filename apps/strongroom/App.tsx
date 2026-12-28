import React, { useCallback, useEffect, useState } from 'react';
import { AppState, BackHandler, View } from 'react-native';
import { Button, Header, Notice, Screen, TabBar, ThemeProvider, palette } from '@apps-hub/ui';
import Vault, { addLockListener, type Status } from 'strongroom-vault';
import { deriving, messageOf } from './src/call.ts';
import { DeleteAllScreen, ExportScreen, ImportsScreen } from './src/DataScreens.tsx';
import { EmailRecoveryScreen } from './src/EmailRecoveryScreen.tsx';
import { EditScreen } from './src/EditScreen.tsx';
import { EntryScreen } from './src/EntryScreen.tsx';
import { FixScreen } from './src/FixScreen.tsx';
import { opensList } from './src/fix-reminder.ts';
import { ImportScreen } from './src/ImportScreen.tsx';
import { PasswordCheckScreen } from './src/PasswordCheckScreen.tsx';
import { RecoveryCheckScreen } from './src/RecoveryCheckScreen.tsx';
import { SaveBackupScreen } from './src/BackupScreens.tsx';
import { AuthenticatorImportScreen } from './src/AuthenticatorImportScreen.tsx';
import { SettingsScreen, type SettingsFlow } from './src/SettingsScreen.tsx';
import { ChangePasswordScreen, FingerprintScreen, NewRecoveryKeyScreen } from './src/SettingsFlows.tsx';
import { SetupScreen } from './src/SetupScreen.tsx';
import { SyncScreen } from './src/SyncScreen.tsx';
import { UnlockScreen } from './src/UnlockScreen.tsx';
import { VaultScreen, type VaultView } from './src/VaultScreen.tsx';
import { forgetSessionCheck } from './src/vault-hints.ts';

type Tab = 'vault' | 'settings';
type Route =
  | { name: 'tabs' }
  | { name: 'entry'; id: string; fromCheck?: boolean; notice?: string | null }
  | { name: 'check'; all?: boolean }
  | { name: 'fix'; id: string; why?: string }
  | { name: 'backIn' }
  | { name: 'backup' }
  | { name: 'edit'; id: string | null }
  | { name: 'import' }
  | { name: 'authenticator' }
  | { name: 'password' }
  | { name: 'fingerprint' }
  | { name: 'sync' }
  | { name: 'emailRecovery' }
  | { name: 'export' }
  | { name: 'imports' }
  | { name: 'deleteAll' }
  | { name: 'newKey'; key: string | null };

const TABS: ReadonlyArray<{ key: Tab; label: string }> = [
  { key: 'vault', label: 'Vault' },
  { key: 'settings', label: 'Settings' },
];

const TABS_ROUTE: Route = { name: 'tabs' };
const FLOW_ROUTES: Record<SettingsFlow, Route> = {
  password: { name: 'password' },
  fingerprint: { name: 'fingerprint' },
  newKey: { name: 'newKey', key: null },
  import: { name: 'import' },
  authenticator: { name: 'authenticator' },
  sync: { name: 'sync' },
  emailRecovery: { name: 'emailRecovery' },
  export: { name: 'export' },
  imports: { name: 'imports' },
  deleteAll: { name: 'deleteAll' },
  check: { name: 'check' },
  backIn: { name: 'backIn' },
  backup: { name: 'backup' },
};
// A login opened from the long list goes back to it.
const CHECK_ALL: Route = { name: 'check', all: true };
const NO_VIEW: VaultView = { kind: 'login', query: '' };
const DISCARDED = 'Strongroom locked, so your unsaved changes were discarded.';

function readStatus(): Status | null {
  try {
    return Vault.getStatus();
  } catch {
    return null;
  }
}

export default function App() {
  return (
    <ThemeProvider brand="strongroom">
      <Home />
    </ThemeProvider>
  );
}

function Home() {
  const [status, setStatus] = useState(readStatus);
  const [fault, setFault] = useState<string | null>(null);
  const [inSetup, setInSetup] = useState(false);
  const [tab, setTab] = useState<Tab>('vault');
  const [route, setRoute] = useState<Route>(TABS_ROUTE);
  const [view, setView] = useState<VaultView>(NO_VIEW);
  const [notice, setNotice] = useState<string | null>(null);
  const [discarded, setDiscarded] = useState(false);
  const [holdingKey, setHoldingKey] = useState(false);

  const unlocked = status?.unlocked ?? false;
  const settingUp = inSetup || (status !== null && !status.setUp);

  // Never while a key derivation is pending: the bridge's sync calls would wait on it.
  const reread = useCallback((read: () => Status) => {
    if (deriving()) return;
    try {
      setStatus(read());
      setFault(null);
    } catch (e) {
      setFault(messageOf(e));
    }
  }, []);
  const refresh = useCallback(() => reread(() => Vault.getStatus()), [reread]);
  // After a background sync: not the owner's use, so it doesn't push back the auto-lock.
  const refreshQuietly = useCallback(() => reread(() => Vault.peekStatus()), [reread]);

  useEffect(() => {
    Vault.setPalette(JSON.stringify({ light: palette('strongroom', 'light'), dark: palette('strongroom', 'dark') }));
    if (status === null) refresh();
  }, []);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => s === 'active' && refresh());
    return () => sub.remove();
  }, [refresh]);
  useEffect(() => {
    const sub = addLockListener(refresh);
    return () => sub.remove();
  }, [refresh]);
  useEffect(() => {
    if (status && !status.setUp) setInSetup(true);
  }, [status]);
  // A lock unmounts Entry and Edit (their revealed values and draft go with them); the next unlock starts from the vault list.
  useEffect(() => {
    if (unlocked) {
      setDiscarded(false);
      return;
    }
    forgetSessionCheck(); // the next unlock runs Password check again
    setDiscarded(route.name === 'edit');
    setRoute(TABS_ROUTE);
    setTab('vault');
    setView(NO_VIEW);
    setNotice(null);
  }, [unlocked]);
  // The daily reminder was tapped. status is read again each time the app comes to the front.
  useEffect(() => {
    if (opensList(unlocked, settingUp, route, () => Vault.takeReminderTap())) setRoute(FLOW_ROUTES.check);
  }, [status, settingUp, route]);
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (deriving() || settingUp) return true;
      if (!unlocked || route.name === 'tabs') return false;
      if (route.name === 'newKey' && route.key !== null) return true;
      if ((route.name === 'sync' || route.name === 'emailRecovery') && holdingKey) return true;
      setRoute(route.name === 'edit' && route.id !== null ? { name: 'entry', id: route.id } : route.name === 'entry' && route.fromCheck ? CHECK_ALL : route.name === 'fix' ? FLOW_ROUTES.check : TABS_ROUTE);
      return true;
    });
    return () => sub.remove();
  }, [route, settingUp, unlocked, holdingKey]);

  const home = () => {
    if (!deriving()) setRoute(TABS_ROUTE);
  };
  const finishFlow = (done: string) => {
    setNotice(done);
    setTab('settings');
    setRoute(TABS_ROUTE);
    refresh();
  };
  const openFlow = (flow: SettingsFlow) => {
    setNotice(null);
    setRoute(FLOW_ROUTES[flow]);
  };

  if (fault) {
    return (
      <Screen scroll>
        <Header title="Strongroom hit a problem" />
        <Notice tone="danger">{fault}</Notice>
        <Button label="Try again" onPress={refresh} />
      </Screen>
    );
  }
  if (status === null) return null;
  if (settingUp) {
    return (
      <SetupScreen
        status={status}
        onFinished={() => {
          setInSetup(false);
          refresh();
        }}
      />
    );
  }
  if (!status.unlocked) return <UnlockScreen status={status} notice={discarded ? DISCARDED : null} onUnlocked={refresh} />;

  if (route.name === 'entry') {
    const back = route.fromCheck ? () => setRoute(CHECK_ALL) : home;
    return <EntryScreen id={route.id} notice={route.notice ?? null} onBack={back} onEdit={() => setRoute({ name: 'edit', id: route.id })} onFinish={() => setRoute({ name: 'fix', id: route.id })} onLocked={refresh} />;
  }
  if (route.name === 'check') {
    return (
      <PasswordCheckScreen
        all={route.all ?? false}
        onAll={(all) => setRoute({ name: 'check', all })}
        reminder={status.fixReminder}
        onReminder={refresh}
        onBack={home}
        onOpen={(id) => setRoute({ name: 'entry', id, fromCheck: true })}
        onFix={(id, why) => setRoute({ name: 'fix', id, why })}
        onLocked={refresh}
      />
    );
  }
  if (route.name === 'fix') return <FixScreen id={route.id} why={route.why} onBack={() => setRoute(FLOW_ROUTES.check)} onLocked={refresh} />;
  if (route.name === 'edit') {
    const { id } = route;
    return <EditScreen id={id} onBack={() => setRoute(id === null ? TABS_ROUTE : { name: 'entry', id })} onSaved={(saved, notice) => setRoute({ name: 'entry', id: saved, notice })} onLocked={refresh} />;
  }
  if (route.name === 'backup') return <SaveBackupScreen onBack={home} onDone={finishFlow} onLocked={refresh} />;
  if (route.name === 'backIn') return <RecoveryCheckScreen onBack={home} onLocked={refresh} />;
  if (route.name === 'import') return <ImportScreen onBack={home} onDone={home} onLocked={refresh} />;
  if (route.name === 'authenticator') return <AuthenticatorImportScreen onBack={home} onDone={home} onLocked={refresh} />;
  if (route.name === 'imports') return <ImportsScreen onBack={home} onLocked={refresh} />;
  if (route.name === 'export') return <ExportScreen onBack={home} onDone={finishFlow} onLocked={refresh} />;
  if (route.name === 'deleteAll') return <DeleteAllScreen onBack={home} onDone={finishFlow} onLocked={refresh} />;
  if (route.name === 'password') return <ChangePasswordScreen onBack={home} onDone={finishFlow} onLocked={refresh} />;
  if (route.name === 'fingerprint') return <FingerprintScreen onBack={home} onDone={finishFlow} onLocked={refresh} />;
  if (route.name === 'sync') return <SyncScreen start="home" onBack={home} onDone={finishFlow} onLocked={refresh} onHold={setHoldingKey} />;
  if (route.name === 'emailRecovery') {
    return <EmailRecoveryScreen onBack={home} onDone={finishFlow} onLocked={refresh} onNewKey={() => openFlow('newKey')} onHold={setHoldingKey} />;
  }
  if (route.name === 'newKey') {
    return <NewRecoveryKeyScreen shown={route.key} onKey={(key) => setRoute({ name: 'newKey', key })} onBack={home} onDone={finishFlow} onLocked={refresh} />;
  }

  return (
    <>
      <View style={{ flex: 1 }}>
        {tab === 'vault' ? (
          <VaultScreen
            status={status}
            refresh={refresh}
            refreshQuietly={refreshQuietly}
            view={view}
            onView={setView}
            onOpen={(id) => setRoute({ name: 'entry', id })}
            onEdit={(id) => setRoute({ name: 'edit', id })}
            onAdd={() => setRoute({ name: 'edit', id: null })}
            onOpenSync={() => openFlow('sync')}
            onOpenCheck={() => openFlow('check')}
          />
        ) : (
          <SettingsScreen status={status} refresh={refresh} notice={notice} onOpen={openFlow} />
        )}
      </View>
      <TabBar
        tabs={TABS}
        value={tab}
        onChange={(next) => {
          if (deriving()) return;
          setNotice(null);
          setTab(next);
        }}
      />
    </>
  );
}
