import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, AppState, Image, PermissionsAndroid, Platform, Pressable, View } from 'react-native';
import {
  Button,
  Empty,
  Field,
  Group,
  Header,
  Notice,
  Pill,
  Progress,
  Row,
  Screen,
  Segmented,
  Sheet,
  Text,
  ThemeProvider,
  confirmAction,
  fonts,
  radius,
  space,
  useTheme,
} from '@apps-hub/ui';
import { SIGNING_CERT_SHA256, androidPackageFor, type StoreApp, type StoreManifest } from '@apps-hub/store-manifest';
import StoreInstaller, { type InstallProgress, type InstallStatusEvent } from 'store-installer';
import { fetchManifest, signUrl, type Credentials } from './src/api';
import { freshActive } from './src/active-installs';
import { formatSize, meteredAsk } from './src/download-size';
import { APP_ICONS } from './src/icons';
import { descriptionLine, descriptions, downloadLabel, installFailure, listSummary, releaseNote, statusPill, versionLines, whatsNew } from './src/present';
import { appStatus, openablePackage, rowPackage, type Installed } from './src/status';
import { needsLookIds, needsLookNotice } from './src/health';
import { acceptResult, nextRequestId } from './src/read-order';
import { UPDATE_ALL_NOTE, abortQueue, canUpdateAll, onStatus, resumeQueue, startQueue, updatePlan, type QueueState, type Step } from './src/update-queue';
import { HealthScreen, readHealth, type Snapshot } from './src/HealthScreen';
import { LinksScreen } from './src/LinksScreen';

const CHECK_INTERVALS = [
  { key: '0', label: 'Off' },
  { key: '6', label: '6h', a11yLabel: 'Every 6 hours' },
  { key: '12', label: '12h', a11yLabel: 'Every 12 hours' },
  { key: '24', label: '24h', a11yLabel: 'Every 24 hours' },
] as const;

interface Busy {
  label: string;
  value: number | null;
}

interface Problem {
  title: string;
  body: string;
}

export default function App() {
  const [creds, setCreds] = useState<Credentials | null>(() => StoreInstaller.getCredentials());
  return (
    <ThemeProvider brand="store">
      {creds ? <StoreList creds={creds} onSignOut={() => setCreds(null)} /> : <Setup onSaved={setCreds} />}
    </ThemeProvider>
  );
}

function Setup({ onSaved }: { onSaved: (c: Credentials) => void }) {
  const [apiUrl, setApiUrl] = useState('');
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    const c = { apiUrl: apiUrl.trim(), token: token.trim() };
    setBusy(true);
    setError(null);
    try {
      await fetchManifest(c);
      StoreInstaller.setCredentials(c.apiUrl, c.token);
      StoreInstaller.scheduleUpdateCheck(StoreInstaller.getUpdateCheckHours());
      if (Platform.OS === 'android' && Platform.Version >= 33) {
        await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
      }
      onSaved(c);
    } catch (e) {
      setError(String((e as Error).message));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen scroll>
      <Header title="Store" subtitle="Connect to your private app server to install your apps and keep them up to date." />
      <View style={{ gap: space.lg }}>
        <Field
          label="Server address"
          hint="Your store’s API URL, usually ending in workers.dev."
          value={apiUrl}
          onChangeText={setApiUrl}
          mono
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          placeholder="https://apps-hub-store.you.workers.dev"
        />
        <Field
          label="Device token"
          hint="The STORE_TOKEN value. Store keeps it encrypted on this phone."
          value={token}
          onChangeText={setToken}
          mono
          autoCapitalize="none"
          autoCorrect={false}
          secureTextEntry
        />
      </View>
      {error && (
        <Notice tone="danger" title="Could not connect">
          {`${error}\nCheck the server address and token, then try again.`}
        </Notice>
      )}
      <Button label={busy ? 'Connecting' : 'Connect'} onPress={save} busy={busy} disabled={!apiUrl.trim() || !token.trim()} block />
    </Screen>
  );
}

function Monogram({ name }: { name: string }) {
  const { c } = useTheme();
  return (
    <View
      importantForAccessibility="no-hide-descendants"
      style={{ width: 44, height: 44, borderRadius: radius.control + 2, backgroundColor: c.raised, borderWidth: 1, borderColor: c.line, alignItems: 'center', justifyContent: 'center' }}
    >
      <Text variant="heading" style={{ fontFamily: fonts.heavy }} maxFontSizeMultiplier={1.5}>
        {name.charAt(0).toUpperCase()}
      </Text>
    </View>
  );
}

function AppIcon({ id, name }: { id: string; name: string }) {
  const source = APP_ICONS[id];
  if (!source) return <Monogram name={name} />;
  return <Image source={source} accessibilityIgnoresInvertColors importantForAccessibility="no" style={{ width: 44, height: 44, borderRadius: radius.control + 2 }} />;
}

function StoreList({ creds, onSignOut }: { creds: Credentials; onSignOut: () => void }) {
  const { c } = useTheme();
  const [manifest, setManifest] = useState<StoreManifest | null>(null);
  const [installed, setInstalled] = useState<Record<string, Installed | null>>({});
  const [progress, setProgress] = useState<Record<string, Busy>>({});
  const [problems, setProblems] = useState<Record<string, Problem>>({});
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<{ name: string; text: string } | null>(null);
  const [hours, setHours] = useState(() => StoreInstaller.getUpdateCheckHours());
  const [showHealth, setShowHealth] = useState(false);
  const closeHealth = useCallback(() => setShowHealth(false), []);
  const [showLinks, setShowLinks] = useState(false);
  // ST1: the same health read as Setup and health, so a row can say "Needs a look" without opening that screen.
  const [health, setHealth] = useState<Snapshot | null>(null);
  const healthReads = useRef(0);
  const checkHealth = useCallback(() => {
    const id = nextRequestId(healthReads);
    readHealth().then(
      (next) => acceptResult(healthReads.current, id) && setHealth(next),
      () => undefined,
    );
  }, []);
  const closeLinks = useCallback(() => setShowLinks(false), []);
  const openLinks = useCallback(() => setShowLinks(true), []);

  const setBusy = (pkg: string, b: Busy | null) => setProgress(({ [pkg]: _, ...rest }) => (b ? { ...rest, [pkg]: b } : rest));
  const report = (pkg: string, p: Problem | null) =>
    setProblems(({ [pkg]: _, ...rest }) => (p ? { ...rest, [pkg]: p } : rest));

  const readInstalled = useCallback((m: StoreManifest | null) => {
    if (!m) return;
    const next: Record<string, Installed | null> = {};
    for (const app of m.apps) {
      const pkg = rowPackage(app);
      if (app.android && pkg) next[app.id] = StoreInstaller.getInstalledVersion(pkg);
    }
    setInstalled(next);
  }, []);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const m = await fetchManifest(creds);
      setManifest(m);
      readInstalled(m);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRefreshing(false);
    }
  }, [creds, readInstalled]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => s === 'active' && readInstalled(manifest));
    return () => sub.remove();
  }, [manifest, readInstalled]);

  // Read again on coming back to the list (from Setup and health or another app) and whenever installs change.
  useEffect(() => {
    if (showHealth) return;
    checkHealth();
    const sub = AppState.addEventListener('change', (s) => s === 'active' && checkHealth());
    return () => sub.remove();
  }, [showHealth, installed, checkHealth]);

  // Packages heard from since the active installs read started: their events are newer than that read.
  const heardSinceRead = useRef<Set<string> | null>(null);

  useEffect(() => {
    let live = true;
    const downloading = (e: InstallProgress) =>
      setBusy(e.packageName, { label: downloadLabel(e.bytes, e.total), value: e.total > 0 ? e.bytes / e.total : null });
    const heard = new Set<string>();
    heardSinceRead.current = heard;
    StoreInstaller.getActiveInstalls().then(
      (list) => {
        if (heardSinceRead.current === heard) heardSinceRead.current = null;
        if (live) freshActive(list, heard).forEach(downloading);
      },
      () => undefined,
    );
    const sub = StoreInstaller.addListener('onInstallProgress', (e: InstallProgress) => {
      heardSinceRead.current?.add(e.packageName);
      downloading(e);
    });
    return () => {
      live = false;
      sub.remove();
    };
  }, []);

  useEffect(() => {
    const sub = StoreInstaller.addListener('onInstallStatus', (e: InstallStatusEvent) => {
      const pkg = e.packageName ?? '';
      heardSinceRead.current?.add(pkg);
      if (e.status === 'PENDING_USER_ACTION' || e.status === 'INSTALLING') {
        setBusy(pkg, { label: e.status === 'INSTALLING' ? 'Installing' : 'Waiting for you to confirm', value: null });
        return;
      }
      setBusy(pkg, null);
      readInstalled(manifest);
      const q = queueRef.current;
      const step = q ? onStatus(q, { packageName: e.packageName, status: e.status, message: e.message }) : null;
      if (step && q && q.current?.packageName === pkg) {
        // The queue owns this result: it reports one plain message when it stops.
        void runStep(step);
        return;
      }
      // Another app's result: a waiting app updated from its own button leaves the queue.
      if (step) queueRef.current = step.state;
      const body = installFailure(e.status, e.message);
      if (body) report(pkg, { title: 'Install failed', body });
    });
    return () => sub.remove();
  }, [manifest, readInstalled]);

  const queueRef = useRef<QueueState | null>(null);

  const runStep = async (step: Step) => {
    queueRef.current = step.finished ? null : step.state;
    if (step.message) report('', { title: 'Update all stopped', body: step.message });
    if (!step.start) return;
    const next = manifest?.apps.find((a) => a.id === step.start!.id);
    const started = next ? await install(next, true) : false;
    if (!started && queueRef.current) {
      const stop = abortQueue(queueRef.current, step.start.name, 'Try again from its own button.');
      queueRef.current = null;
      report('', { title: 'Update all stopped', body: stop.message! });
    }
  };

  // On a metered network the owner decides before anything downloads. One question covers a whole update queue.
  const allowMetered = (list: StoreApp[]): Promise<boolean> =>
    new Promise((resolve) => {
      const ask = meteredAsk(
        StoreInstaller.isActiveNetworkMetered(),
        list.map((a) => ({ name: a.name, sizeBytes: a.android?.sizeBytes ?? null })),
      );
      if (!ask) return resolve(true);
      Alert.alert(
        ask.title,
        ask.message,
        [
          { text: ask.cancel, style: 'cancel', onPress: () => resolve(false) },
          { text: ask.confirm, onPress: () => resolve(true) },
        ],
        { cancelable: true, onDismiss: () => resolve(false) },
      );
    });

  const updateAll = async () => {
    const paused = queueRef.current;
    if (paused) {
      // Paused on a download that finished in the background: Update all installs it and carries on.
      if (paused.current && !progress[paused.current.packageName]) void runStep(resumeQueue(paused));
      return;
    }
    const pending = plan;
    const due = apps.filter((a) => pending.some((p) => p.id === a.id));
    report('', null);
    if (!(await allowMetered(due))) return;
    void runStep(startQueue(pending));
  };

  const install = async (app: StoreApp, alreadyAsked = false): Promise<boolean> => {
    const release = app.android!;
    if (!StoreInstaller.canRequestPackageInstalls()) {
      Alert.alert('Allow installs', 'Turn on "Install unknown apps" for Store, then come back and tap again.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Open settings', onPress: () => StoreInstaller.openInstallPermissionSettings() },
      ]);
      return false;
    }
    if (release.signingCertSha256 !== SIGNING_CERT_SHA256) {
      report(rowPackage(app)!, {
        title: 'Install blocked',
        body: 'The server lists a signing key this Store does not trust, so Store will not install it. Republish it with the apps-hub release key.',
      });
      return false;
    }
    const pkg = androidPackageFor(app.id);
    if (!pkg) {
      report(rowPackage(app)!, {
        title: 'Install blocked',
        body: 'This version of Store does not know this app. Update Store, then try again.',
      });
      return false;
    }
    if (!alreadyAsked && !(await allowMetered([app]))) return false;
    report(pkg, null);
    setBusy(pkg, { label: 'Downloading', value: null });
    try {
      const url = await signUrl(creds, release.apkPath);
      StoreInstaller.installApk(url, pkg, app.name, release.sha256, SIGNING_CERT_SHA256);
      return true;
    } catch (e) {
      setBusy(pkg, null);
      report(pkg, { title: 'Install failed', body: String((e as Error).message) });
      return false;
    }
  };

  const changeInterval = (h: number) => {
    StoreInstaller.scheduleUpdateCheck(h);
    setHours(h);
  };

  const signOut = () => {
    StoreInstaller.clearCredentials();
    StoreInstaller.scheduleUpdateCheck(0);
    onSignOut();
  };
  const askSignOut = () =>
    confirmAction({
      title: 'Sign out of Store?',
      message: 'This removes the server address and token from this phone. You will need them to sign in again. Installed apps stay as they are.',
      confirmLabel: 'Sign out',
      onConfirm: signOut,
    });

  const apps = manifest?.apps ?? [];
  const statuses = apps.map((a) => appStatus(a, installed[a.id] ?? null));
  const plan = updatePlan(apps, statuses);
  const subtitle = manifest ? listSummary(statuses) : error ? undefined : 'Loading your apps';
  const names = Object.fromEntries(apps.map((a) => [a.id, a.name]));
  const about = descriptions(apps);
  const lookIds = health ? needsLookIds(health.apps, health.settings, health.reports, names) : [];
  const lookOrdered = apps.filter((a) => lookIds.includes(a.id)).map((a) => a.id);
  const look = needsLookNotice(lookOrdered, names);
  const retry = <Button label="Try again" variant="secondary" size="sm" onPress={refresh} busy={refreshing} />;

  if (showHealth && showLinks) return <LinksScreen onBack={closeLinks} />;
  if (showHealth) return <HealthScreen names={names} about={about} onBack={closeHealth} onOpenLinks={openLinks} />;

  return (
    <Screen scroll refreshing={refreshing} onRefresh={refresh}>
      <Header title="Store" subtitle={subtitle} />

      {error && (
        <Notice tone="danger" title={manifest ? 'Could not refresh' : 'Could not load your apps'} action={retry}>
          {manifest ? `${error}\nShowing the list from the last successful check.` : error}
        </Notice>
      )}
      {problems[''] && (
        <Notice tone="danger" title={problems[''].title} action={<Button label="Dismiss" variant="ghost" size="sm" onPress={() => report('', null)} />}>
          {problems[''].body}
        </Notice>
      )}

      {look && (
        <Notice tone="warn" title={look.title} action={<Button label="Open" size="sm" variant="secondary" onPress={() => setShowHealth(true)} accessibilityHint="Opens Setup and health" />}>
          {look.body}
        </Notice>
      )}

      {manifest && apps.length === 0 && (
        <Empty
          title="No apps yet"
          body="Publish an app with the release tool and it appears here. Pull down to check again."
          action={<Button label="Check again" variant="secondary" onPress={refresh} busy={refreshing} />}
        />
      )}

      {canUpdateAll(plan) && (
        <Notice
          tone="accent"
          title={`${plan.length} updates ready`}
          action={<Button label="Update all" size="sm" onPress={updateAll} busy={Object.keys(progress).length > 0} />}
        >
          {UPDATE_ALL_NOTE}
        </Notice>
      )}

      {apps.length > 0 && (
        <Group title="Apps">
          {apps.map((item, i) => {
            const status = statuses[i];
            const pill = statusPill(status);
            const pkg = rowPackage(item);
            const busy = pkg ? progress[pkg] : undefined;
            const problem = pkg ? problems[pkg] : undefined;
            const lines = versionLines(item, installed[item.id] ?? null);
            const openPkg = openablePackage(item, status);
            const description = descriptionLine(item);
            const news = whatsNew(item, installed[item.id] ?? null);
            return (
              <Row
                key={item.id}
                leading={<AppIcon id={item.id} name={item.name} />}
                title={
                  <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.sm }}>
                    <Text variant="bodyStrong">{item.name}</Text>
                    <Pill label={pill.label} tone={pill.tone} />
                    {lookIds.includes(item.id) && <Pill label="Needs a look" tone="warn" />}
                  </View>
                }
                subtitle={[
                  description ? (
                    <Text key="about" variant="meta">
                      {description}
                    </Text>
                  ) : null,
                  ...lines.map((l) => (
                  <Text key={l.label} variant="meta" tone="muted">
                    {`${l.label} `}
                    <Text variant="data" tone={l.label === 'Available' && status.kind === 'update' ? 'text' : 'muted'}>
                      {l.version}
                    </Text>
                  </Text>
                  )),
                  status.action && item.android ? (
                    <Text key="size" variant="meta" tone="muted">
                      {'Download size '}
                      <Text variant="data" tone="muted">
                        {formatSize(item.android.sizeBytes)}
                      </Text>
                    </Text>
                  ) : null,
                ]}
                trailing={
                  !busy && status.action ? (
                    <Button
                      label={status.action}
                      size="sm"
                      variant={status.action === 'Reinstall' ? 'secondary' : 'primary'}
                      onPress={() => install(item)}
                      accessibilityHint={`${status.action}s ${item.name}`}
                    />
                  ) : !busy && openPkg ? (
                    <Button
                      label="Open"
                      size="sm"
                      variant="secondary"
                      onPress={() => {
                        if (!StoreInstaller.openApp(openPkg)) report(openPkg, { title: 'Could not open', body: `${item.name} did not open. Open it from your home screen.` });
                      }}
                      accessibilityHint={`Opens ${item.name}`}
                    />
                  ) : undefined
                }
              >
                {busy && (
                  <View style={{ gap: space.xs }} accessibilityLiveRegion="polite">
                    <Progress value={busy.value} />
                    <Text variant="meta" tone="muted">
                      {busy.label}
                    </Text>
                  </View>
                )}
                {status.warning && (
                  <Text variant="meta" tone="warn">
                    {status.warning}
                  </Text>
                )}
                {news && (
                  <Pressable accessibilityRole="button" accessibilityHint="Shows the whole release note" onPress={() => setNote({ name: item.name, text: releaseNote(item)! })}>
                    <Text variant="meta" numberOfLines={2}>
                      {`What’s new: ${news}`}
                    </Text>
                  </Pressable>
                )}
                {problem && (
                  <Notice tone="danger" title={problem.title} action={<Button label="Dismiss" variant="ghost" size="sm" onPress={() => report(pkg!, null)} />}>
                    {problem.body}
                  </Notice>
                )}
              </Row>
            );
          })}
        </Group>
      )}

      <Group>
        <Row
          title="Setup and health"
          subtitle="See which apps need a setting turned on, and how to fix it."
          onPress={() => setShowHealth(true)}
          accessibilityHint="Opens the setup and health check for your apps"
        />
      </Group>

      <Group title="Updates" footer="Checks run on Wi-Fi only.">
        <Row title="Check for updates" subtitle="Store notifies you when a new version is ready.">
          <Segmented<string>
            options={CHECK_INTERVALS}
            value={String(hours)}
            onChange={(k) => changeInterval(Number(k))}
            accessibilityLabel="How often to check for updates"
          />
        </Row>
      </Group>

      <Group title="Server">
        <Row title="Connected to" subtitle={creds.apiUrl} mono />
      </Group>
      <Sheet visible={note !== null} onClose={() => setNote(null)} title={note ? `What’s new in ${note.name}` : ''}>
        <Text>{note?.text}</Text>
      </Sheet>
      <Button label="Sign out" variant="danger" onPress={askSignOut} block accessibilityHint="Removes the server address and token from this phone" />
    </Screen>
  );
}
