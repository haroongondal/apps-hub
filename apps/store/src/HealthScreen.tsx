import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, BackHandler, View } from 'react-native';
import { Button, Empty, Group, Header, Notice, Pill, Row, Screen, Text, space } from '@apps-hub/ui';
import { appHealthShare, type AppHealthRow } from '@apps-hub/app-link-contract';
import StoreInstaller from 'store-installer';
import { acceptResult, nextRequestId } from './read-order.ts';
import { AUTOSTART_STEPS, SERVICES, appHealth, healthApps, healthPill, needsAutostart, parseHealthRow, type Fix, type HealthApp, type Line } from './health.ts';

export interface Snapshot {
  apps: HealthApp[];
  settings: { accessibility: string | null; listeners: string | null };
  reports: (AppHealthRow | null)[];
}

const TEXT_TONE = { ok: 'ok', warn: 'warn', neutral: 'muted' } as const;

/** One read of every installed app's health; the Store list (ST1) and this screen use the same read. */
export async function readHealth(): Promise<Snapshot> {
  const apps = healthApps((pkg) => StoreInstaller.getInstalledVersion(pkg) !== null);
  const settings = StoreInstaller.getServiceSettings();
  const now = Date.now();
  const reports = await Promise.all(
    apps.map((a) =>
      StoreInstaller.queryHealth(appHealthShare(a.id).authority, a.id).then(
        (rows) => parseHealthRow(rows, a.id, now),
        () => null,
      ),
    ),
  );
  return { apps, settings, reports };
}

function openFix(fix: Fix, app: HealthApp) {
  if (fix === 'accessibility') StoreInstaller.openAccessibilitySettings();
  else StoreInstaller.openListenerSettings(app.packageName, SERVICES[app.id]?.listener ?? null);
}

const FIX_LABEL: Record<Fix, string> = { accessibility: 'Open accessibility settings', listener: 'Open notification access' };

function HealthLine({ line, app }: { line: Line; app: HealthApp }) {
  return (
    <View style={{ gap: space.xs }}>
      <Text variant="meta" tone={TEXT_TONE[line.tone]}>
        {line.label}
      </Text>
      {line.todo && (
        <Text variant="meta" tone="muted">
          {`What to do: ${line.todo}`}
        </Text>
      )}
      {line.fix && (
        <View style={{ alignSelf: 'flex-start' }}>
          <Button label={FIX_LABEL[line.fix]} size="sm" variant="secondary" onPress={() => openFix(line.fix!, app)} />
        </View>
      )}
    </View>
  );
}

/** `about`: each app's one-line description from the manifest (ST3); an app without one shows no line. */
export function HealthScreen({ names, about = {}, onBack, onOpenLinks }: { names: Record<string, string>; about?: Record<string, string>; onBack: () => void; onOpenLinks: () => void }) {
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [loading, setLoading] = useState(false);
  // shortcut: opened steps are forgotten on leaving this screen; store a per-app tick if "Check Autostart" keeps coming back too often.
  const [steps, setSteps] = useState<string[]>([]);

  const reads = useRef(0);
  // Only the newest read lands: one started before the owner changed a setting must not replace the read made on return.
  const load = useCallback(async () => {
    const id = nextRequestId(reads);
    setLoading(true);
    try {
      const next = await readHealth();
      if (acceptResult(reads.current, id)) setSnap(next);
    } finally {
      if (acceptResult(reads.current, id)) setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const sub = AppState.addEventListener('change', (s) => s === 'active' && load());
    return () => {
      sub.remove();
      nextRequestId(reads); // a read still on its way after Back lands nowhere
    };
  }, [load]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onBack();
      return true;
    });
    return () => sub.remove();
  }, [onBack]);

  const back = <Button label="Back" variant="ghost" size="sm" onPress={onBack} />;

  return (
    <Screen scroll refreshing={loading} onRefresh={load}>
      <Header title="Setup and health" subtitle="What each of your apps needs on this phone, and whether it has it." trailing={back} />

      <Group>
        <Row title="What your apps share" subtitle="Every link between your apps and the switches for them." onPress={onOpenLinks} />
      </Group>

      {snap && snap.apps.length === 0 && <Empty title="No apps installed yet" body="Install an app from Store and it shows up here." action={<Button label="Show the apps" variant="secondary" onPress={onBack} />} />}

      {snap && snap.apps.length > 0 && (
        <Group title="Your apps" footer="Pull down to check again after you change a setting.">
          {snap.apps.map((app, i) => {
            const name = names[app.id] ?? app.id;
            const health = appHealth(app, name, snap.settings, snap.reports[i]);
            const pill = healthPill(app, health.needsLook, steps.includes(app.id));
            return (
              <Row
                key={app.id}
                title={
                  <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.sm }}>
                    <Text variant="bodyStrong">{name}</Text>
                    <Pill label={pill.label} tone={pill.tone} />
                  </View>
                }
              >
                {about[app.id] && (
                  <Text variant="meta" tone="muted">
                    {about[app.id]}
                  </Text>
                )}
                {health.lines.map((line) => (
                  <HealthLine key={line.label} line={line} app={app} />
                ))}
                {needsAutostart(app) && (
                  <Text variant="meta" tone="muted">
                    Store cannot check Autostart on this phone.
                  </Text>
                )}
                {needsAutostart(app) &&
                  (health.needsLook || steps.includes(app.id) ? (
                    <Notice
                      title={`Keep ${name} running`}
                      action={<Button label="Open app settings" size="sm" variant="secondary" onPress={() => StoreInstaller.openAppSettings(app.packageName)} />}
                    >
                      {`Xiaomi phones stop apps in the background. ${AUTOSTART_STEPS}`}
                    </Notice>
                  ) : (
                    <View style={{ alignSelf: 'flex-start' }}>
                      <Button label={`Show how to keep ${name} running`} size="sm" variant="ghost" onPress={() => setSteps((s) => [...s, app.id])} />
                    </View>
                  ))}
              </Row>
            );
          })}
        </Group>
      )}
    </Screen>
  );
}
