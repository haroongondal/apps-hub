import React, { useEffect, useMemo, useRef, useState } from 'react';
import { PermissionsAndroid, ScrollView, View } from 'react-native';
import { Button, Field, Group, Header, Notice, Pill, Readout, Row, Screen, Text, confirmAction, space, Switch } from '@apps-hub/ui';
import { pricesMode, pricesSummary } from './runText';
import DeputyAgent, { type TaskImportPreview, type KnownModel, type LinkShares, type ServiceState, type TreeDump } from 'deputy-agent';
import { fromForm, toForm, type SettingsForm } from './settingsForm';
import { setupComplete, setupRows, type SetupAction, type SetupRow } from './setup';

const PILLS = {
  ok: { label: 'On', tone: 'ok' },
  todo: { label: 'To do', tone: 'warn' },
  manual: { label: 'Check yourself', tone: 'neutral' },
  optional: { label: 'Optional', tone: 'neutral' },
} as const;

const PRICES = [
  ['inputPerM', 'Input'],
  ['cachedPerM', 'Cached input'],
  ['outputPerM', 'Output'],
] as const;

const LIMITS = [
  ['maxSteps', 'Steps per task', 'number-pad'],
  ['maxCostUsd', 'Dollars per task', 'decimal-pad'],
  ['maxMinutes', 'Minutes per task', 'number-pad'],
  ['dailyCostUsd', 'Dollars per day', 'decimal-pad'],
] as const;

const isGemini = (baseUrl: string) => baseUrl.includes('generativelanguage.googleapis.com');
const isGroq = (baseUrl: string) => baseUrl.includes('api.groq.com');
const known = (models: KnownModel[], f: { baseUrl: string; model: string }) =>
  models.find((m) => m.baseUrl.replace(/\/+$/, '') === f.baseUrl.trim().replace(/\/+$/, '') && m.model === f.model.trim());

// at 'limits' scrolls to Limits once it is laid out (a capped task's "Raise the limit"); onAt says it got there.
export function SettingsScreen({ state, refresh, at = null, onAt }: { state: ServiceState; refresh: () => void; at?: 'limits' | null; onAt?: () => void }) {
  const [keyOpen, setKeyOpen] = useState(false);
  const [troubleshoot, setTroubleshoot] = useState(false);
  const rows = setupRows(state);
  const scroller = useRef<ScrollView>(null);
  const [limitsY, setLimitsY] = useState<number | null>(null);
  useEffect(() => {
    if (at !== 'limits' || limitsY === null) return;
    scroller.current?.scrollTo({ y: Math.max(0, limitsY - space.lg), animated: true });
    onAt?.();
  }, [at, limitsY, onAt]);

  const act = async (action: SetupAction) => {
    if (action === 'accessibility') DeputyAgent.openAccessibilitySettings();
    else if (action === 'battery') DeputyAgent.openBatterySettings();
    else if (action === 'appInfo') DeputyAgent.openAppInfo();
    else if (action === 'key') setKeyOpen(true);
    else if (action === 'contacts' || action === 'photos') {
      const result = await PermissionsAndroid.request(
        action === 'contacts' ? PermissionsAndroid.PERMISSIONS.READ_CONTACTS : PermissionsAndroid.PERMISSIONS.READ_MEDIA_IMAGES,
      );
      if (result === 'never_ask_again') DeputyAgent.openAppInfo();
      refresh();
    } else {
      const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
      if (result !== 'granted') DeputyAgent.openAppInfo();
      refresh();
    }
  };

  return (
    <Screen scroll scrollRef={scroller}>
      <Header title="Settings" />
      <Group title="Setup" footer={setupComplete(rows) ? 'Setup is complete.' : undefined}>
        {rows.map((r: SetupRow) => (
          <Row
            key={r.id}
            title={r.title}
            subtitle={r.detail}
            trailing={<Pill {...PILLS[r.status]} />}
            onPress={() => act(r.action)}
            accessibilityHint="Opens the screen where you can change this"
          />
        ))}
      </Group>
      {(keyOpen || !state.keySet) && <KeyPanel state={state} refresh={refresh} />}
      <ModelPanel refresh={refresh} onLimitsAt={setLimitsY} />
      <LinkSharesPanel />
      <TaskFilePanel refresh={refresh} />
      {state.accessibilityEnabled && (
        <Button
          label="Turn off Deputy"
          variant="danger"
          onPress={() => {
            if (DeputyAgent.disableService()) setTimeout(refresh, 500);
            else DeputyAgent.openAccessibilitySettings();
          }}
          block
        />
      )}
      {/* P3: the screen reader for fixing an app Deputy can't work is a troubleshooting tool, folded at the very bottom. */}
      <Group>
        <Row
          title="For troubleshooting"
          subtitle={troubleshoot ? undefined : 'Read what another app shows, to report an app Deputy cannot work'}
          onPress={() => setTroubleshoot((t) => !t)}
          accessibilityState={{ expanded: troubleshoot }}
          accessibilityHint={troubleshoot ? 'Hides the troubleshooting tools' : 'Shows the troubleshooting tools'}
        />
      </Group>
      {troubleshoot && <DumpPanel enabled={state.accessibilityEnabled} />}
    </Screen>
  );
}

function ModelPanel({ refresh, onLimitsAt }: { refresh: () => void; onLimitsAt: (y: number) => void }) {
  const [form, setForm] = useState(() => toForm(DeputyAgent.getSettings()));
  const [advanced, setAdvanced] = useState(false);
  const [savedUrl, setSavedUrl] = useState(form.baseUrl);
  const [result, setResult] = useState<{ error: string | null } | null>(null);
  const [models] = useState(() => DeputyAgent.knownModels());
  const chosen = known(models, form);
  const mode = pricesMode(chosen !== undefined, form.customPrices);

  const edit = (patch: Partial<SettingsForm>) => {
    setForm((f) => ({ ...f, ...patch }));
    setResult(null);
  };

  const save = () => {
    const error = DeputyAgent.setSettings(fromForm(form));
    setResult({ error });
    if (error) return;
    const next = toForm(DeputyAgent.getSettings());
    setForm(next);
    setSavedUrl(next.baseUrl);
    refresh();
  };

  return (
    <>
      <Group title="Model" footer="Deputy also works with any other service that offers the OpenAI chat format over https: type its address and model below.">
        {models.map((m) => (
          <Row
            key={m.model}
            title={m.name}
            subtitle={m.images ? 'Reads screenshots when a screen has little text.' : 'Faster. Text only, so apps that draw their own screens may not work.'}
            trailing={chosen === m ? <Pill label="Selected" tone="ok" /> : undefined}
            onPress={() =>
              edit({ baseUrl: m.baseUrl, model: m.model, customPrices: false, inputPerM: String(m.inputPerM), cachedPerM: String(m.cachedPerM), outputPerM: String(m.outputPerM) })
            }
            accessibilityHint="Fills in the address and model name"
          />
        ))}
        <View style={{ padding: space.lg, gap: space.md }}>
          <Field label="Address" value={form.baseUrl} onChangeText={(baseUrl) => edit({ baseUrl })} autoCapitalize="none" autoCorrect={false} keyboardType="url" mono />
          {form.baseUrl.trim() !== savedUrl && (
            <Notice tone="warn" title="Each address has its own keys">
              Keys only go to the address they were saved for. If you haven't added one for this address, add it after saving: tap "Add your API key" under Setup.
            </Notice>
          )}
          <Field label="Model name" value={form.model} onChangeText={(model) => edit({ model })} autoCapitalize="none" autoCorrect={false} mono />
        </View>
      </Group>
      <View onLayout={(e) => onLimitsAt(e.nativeEvent.layout.y)}>
        <Group title="Limits" footer="A task stops at the first limit it reaches. The daily limit counts every task since midnight.">
          <View style={{ padding: space.lg, gap: space.md }}>
            {LIMITS.map(([k, label, keyboardType]) => (
              <Field key={k} label={label} value={form[k]} onChangeText={(v) => edit({ [k]: v })} keyboardType={keyboardType} mono />
            ))}
          </View>
        </Group>
      </View>
      {/* P5: prices are filled in for the models Deputy knows, so they fold under Advanced and are read-only there. */}
      <Group footer={advanced ? 'Dollars per million tokens. Deputy counts the cost limits with them.' : undefined}>
        <Row
          title="Advanced"
          subtitle={`Prices: ${pricesSummary(mode, chosen?.name ?? null)}`}
          onPress={() => setAdvanced((a) => !a)}
          accessibilityState={{ expanded: advanced }}
          accessibilityHint={advanced ? 'Hides the prices' : 'Shows the prices Deputy counts the cost limits with'}
        />
        {advanced && mode === 'published' && (
          <View style={{ padding: space.lg, gap: space.md }}>
            {PRICES.map(([k, label]) => (
              <Readout key={k} value={`$${form[k]}`} label={label} />
            ))}
            <Button label="Use my own prices" variant="ghost" onPress={() => edit({ customPrices: true })} block />
          </View>
        )}
        {advanced && mode === 'own' && (
          <View style={{ padding: space.lg, gap: space.md }}>
            {PRICES.map(([k, label]) => (
              <Field key={k} label={label} value={form[k]} onChangeText={(v) => edit({ [k]: v, customPrices: true })} keyboardType="decimal-pad" mono />
            ))}
            {chosen && (
              <Button
                label={`Use ${chosen.name}'s prices`}
                variant="ghost"
                onPress={() => edit({ customPrices: false, inputPerM: String(chosen.inputPerM), cachedPerM: String(chosen.cachedPerM), outputPerM: String(chosen.outputPerM) })}
                block
              />
            )}
          </View>
        )}
      </Group>
      <Button label="Save settings" onPress={save} block />
      {result && (
        <Notice tone={result.error ? 'danger' : 'ok'} title={result.error ? "Settings weren't saved" : 'Settings saved'}>
          {result.error ?? 'The next task uses them.'}
        </Notice>
      )}
    </>
  );
}

function KeyPanel({ state, refresh }: { state: ServiceState; refresh: () => void }) {
  const [key, setKey] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [testing, setTesting] = useState<string | null>(null);
  const [result, setResult] = useState<{ id: string; ok: boolean; message: string } | null>(null);
  const [edits, setEdits] = useState(0);
  // Each address has its own keys, so the list is read again after a settings save as well as after edits here.
  const keys = useMemo(() => DeputyAgent.listApiKeys(), [state, edits]);
  const { baseUrl } = useMemo(() => DeputyAgent.getSettings(), [state]);
  const gemini = isGemini(baseUrl);
  const groq = isGroq(baseUrl);
  const name = gemini ? 'Gemini API key' : groq ? 'Groq API key' : 'API key';

  const changed = () => {
    setEdits((n) => n + 1);
    setResult(null);
    refresh();
  };

  const add = () => {
    const e = DeputyAgent.addApiKey(key);
    setError(e);
    if (e) return;
    setKey('');
    changed();
  };

  const test = async (id: string) => {
    setTesting(id);
    setResult(null);
    try {
      setResult({ id, ...(await DeputyAgent.testProvider(id)) });
    } finally {
      setTesting(null);
    }
  };

  return (
    <Group
      title="API keys"
      footer={keys.length > 0
        ? "Deputy uses the first key until it reaches its limit, then the next. It shows only each key's last four characters."
        : gemini
          ? 'Deputy uses Gemini. Create a key in Google AI Studio.'
          : groq
            ? 'Deputy uses Groq. Create a key at console.groq.com, under API Keys.'
            : 'Use the key from the service at the address under Model.'}
    >
      {keys.map((k, i) => (
        <Row
          key={k.id}
          title={`Key ${i + 1}`}
          subtitle={`Ends in ${k.ending}`}
          mono
          trailing={
            <View style={{ flexDirection: 'row', gap: space.sm }}>
              <Button label="Test" variant="secondary" size="sm" onPress={() => test(k.id)} busy={testing === k.id} disabled={testing !== null} />
              <Button
                label="Remove"
                variant="ghost"
                size="sm"
                onPress={() =>
                  confirmAction({
                    title: `Remove key ${i + 1}?`,
                    message: `Deputy forgets the key ending in ${k.ending}. You'll need to paste it again to use it.`,
                    confirmLabel: 'Remove',
                    onConfirm: () => {
                      DeputyAgent.removeApiKey(k.id);
                      changed();
                    },
                  })
                }
              />
            </View>
          }
        >
          {result?.id === k.id && (
            <Notice tone={result.ok ? 'ok' : 'danger'} title={result.ok ? 'The key works' : 'The key test failed'}>
              {result.message}
            </Notice>
          )}
        </Row>
      ))}
      <View style={{ padding: space.lg, gap: space.md }}>
        {gemini && (
          <Notice tone="warn" title="Free-tier keys share what Deputy sees">
            With a free-tier key, Google may use what Deputy sends, including screens from your messaging and money apps, to improve its products. A key from a project with billing turned on avoids that.
          </Notice>
        )}
        <Field
          label={keys.length > 0 ? `Another ${name}` : name}
          value={key}
          onChangeText={(v) => {
            setKey(v);
            setError(null);
          }}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          mono
        />
        <Button label={keys.length > 0 ? 'Add the key' : 'Save the key'} onPress={add} disabled={key.trim() === ''} block />
        {error && (
          <Notice tone="danger" title="The key wasn't saved">
            {error}
          </Notice>
        )}
      </View>
    </Group>
  );
}

const LINK_SHARES: ReadonlyArray<{ key: keyof LinkShares; title: string; subtitle: string }> = [
  {
    key: 'waiting',
    title: 'Share what is waiting with my other Haroon apps',
    subtitle: 'The names of your repeating and saved tasks, drafts, and a task waiting for your OK. Never what is on your screen or in a message.',
  },
  {
    key: 'runs',
    title: 'Let Nexus read my run history',
    subtitle: 'The tasks you typed, how they ended and when. Never what Deputy saw on screen or text shared with it.',
  },
  {
    key: 'broker',
    title: 'Let Jarvis show my broker account',
    subtitle: "When you ask Jarvis, it shows the totals Deputy last saw in your broker app, after your fingerprint. Jarvis sends none of it to an AI. Deputy's own AI sees that page while Deputy reads it.",
  },
];

const seenAt = (ms: number) => new Date(ms).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

function LinkSharesPanel() {
  const [shares, setShares] = useState(() => DeputyAgent.getLinkShares());
  const [readAt, setReadAt] = useState(() => DeputyAgent.brokerReadAt());
  const forget = () => {
    DeputyAgent.deleteBrokerReading();
    setReadAt(DeputyAgent.brokerReadAt());
  };
  const toggle = (key: keyof LinkShares, on: boolean) => {
    DeputyAgent.setLinkShare(key, on);
    setShares(DeputyAgent.getLinkShares());
  };
  return (
    <Group title="Your other apps" footer="All are off until you turn them on. Only apps you installed from your own Store can read them.">
      {LINK_SHARES.map((s) => (
        <Row
          key={s.key}
          title={s.title}
          subtitle={s.subtitle}
          trailing={
            <Switch
              value={shares[s.key]}
              onValueChange={(on) => toggle(s.key, on)}
              accessibilityLabel={s.title}
            />
          }
        />
      ))}
      {readAt !== null && (
        <Row
          title="Totals from your broker app"
          subtitle={`Seen ${seenAt(readAt)}. Deputy keeps only the newest, on this phone.`}
          trailing={
            <Button
              label="Delete"
              size="sm"
              variant="secondary"
              accessibilityHint="Deletes the totals Deputy last saw in your broker app"
              onPress={() =>
                confirmAction({
                  title: 'Delete the totals from your broker app?',
                  message: 'Jarvis then has nothing to show until Deputy reads that app again. Nothing changes in the app itself.',
                  confirmLabel: 'Delete',
                  onConfirm: forget,
                })
              }
            />
          }
        />
      )}
    </Group>
  );
}

const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const EXPORT_WARNING = 'This file is plain text. Anyone who opens it can read your saved tasks.';

function TaskFilePanel({ refresh }: { refresh: () => void }) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'danger'; title: string; body: string } | null>(null);
  const [found, setFound] = useState<TaskImportPreview | null>(null);

  const doExport = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const r = await DeputyAgent.exportTasks();
      if (r) setNotice({ tone: 'ok', title: 'Tasks exported', body: `Saved ${r.tasks} saved and ${r.schedules} repeating tasks to the file you picked.` });
    } catch (e) {
      setNotice({ tone: 'danger', title: "Tasks weren't exported", body: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const pick = async () => {
    setBusy(true);
    setNotice(null);
    setFound(null);
    try {
      const r = await DeputyAgent.pickTaskImport();
      if (r) setFound(r);
    } catch (e) {
      setNotice({ tone: 'danger', title: "Tasks weren't imported", body: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const add = () => {
    const r = DeputyAgent.commitTaskImport();
    setFound(null);
    setNotice({
      tone: 'ok',
      title: 'Tasks added',
      body: r.schedules > 0 ? 'Added. Repeating tasks are switched off: turn on the ones you want in the Repeating tab.' : 'Added to your saved tasks.',
    });
    refresh();
  };

  const nothing = found !== null && found.tasks === 0 && found.schedules === 0;
  return (
    <Group title="Back up your tasks" footer="You choose where the file is saved. Deputy never exports by itself.">
      <Row
        title="Export my tasks"
        subtitle="Your saved tasks and repeating tasks, as one file. Not your key, run history or anything Deputy saw."
        trailing={
          <Button
            label="Export"
            onPress={() => confirmAction({ title: 'Export my tasks?', message: EXPORT_WARNING, confirmLabel: 'Choose where to save', onConfirm: doExport })}
            disabled={busy}
          />
        }
      />
      <Row title="Import tasks" subtitle="Shows what a file would add before anything is added." trailing={<Button label="Import" onPress={pick} disabled={busy} />} />
      {found && (
        <Row title={nothing ? 'Nothing new in that file' : `Add ${found.summary}?`} subtitle={`${found.skipped > 0 ? `${found.skipped} you already have will be skipped. ` : ''}Repeating tasks arrive switched off.`}>
          <View style={{ gap: space.sm }}>
            {found.taskItems.map((t, i) => (
              <Text key={`t${i}`} variant="meta">{`${t.name}: ${t.task}`}</Text>
            ))}
            {found.scheduleItems.map((t, i) => (
              <Text key={`s${i}`} variant="meta">{`${t.name} (off), ${String(t.hour).padStart(2, '0')}:${String(t.minute).padStart(2, '0')} on ${t.days.map((d) => DAY_NAMES[d - 1]).join(', ')}: ${t.task}`}</Text>
            ))}
          </View>
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            {!nothing && <Button label="Add" onPress={add} />}
            <Button label="Cancel" variant="secondary" onPress={() => { DeputyAgent.cancelTaskImport(); setFound(null); }} />
          </View>
        </Row>
      )}
      {notice && (
        <Notice tone={notice.tone} title={notice.title}>
          {notice.body}
        </Notice>
      )}
    </Group>
  );
}

function DumpPanel({ enabled }: { enabled: boolean }) {
  const [waiting, setWaiting] = useState(false);
  const [dump, setDump] = useState<TreeDump | null>(null);
  const [error, setError] = useState<string | null>(null);

  const dumpNow = async () => {
    setWaiting(true);
    setDump(null);
    setError(null);
    try {
      setDump(await DeputyAgent.dumpForegroundTree(5));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setWaiting(false);
    }
  };

  return (
    <Group title="Read another app" footer="Starts a five-second countdown. Switch to the app you want to read before it ends.">
      <View style={{ padding: space.lg, gap: space.md }}>
        <Button label={waiting ? 'Reading in five seconds' : 'Read the app in front'} onPress={dumpNow} busy={waiting} disabled={!enabled} block />
        {error && (
          <Notice tone="danger" title="Could not read the screen">
            {`${error}\nTurn the service off and on again, then retry.`}
          </Notice>
        )}
        {dump && (
          <>
            <Text variant="meta" tone="muted">
              {dump.pkg ? `${dump.pkg}, ${dump.nodes} nodes` : 'No app read'}
            </Text>
            <Text variant="data" selectable>
              {dump.text}
            </Text>
            <Button label="Copy" variant="secondary" onPress={() => DeputyAgent.copyToClipboard(dump.text)} block />
          </>
        )}
      </View>
    </Group>
  );
}
