import React, { useCallback, useEffect, useState } from 'react';
import { AppState, PermissionsAndroid } from 'react-native';
import { Button, Group, Header, Pill, Row, Screen } from '@apps-hub/ui';
import HaloEngine, { type Settings, type Status } from 'halo-engine';
import { rowHints, statusLine } from './homeStatus.ts';
import { ready, setupRows, type SetupRow } from './setup.ts';
import { SwitchRow } from './Stepper.tsx';
import type { UpdateSettings } from './useSettings.ts';

const RUNTIME = {
  audio: PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
  notifications: PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
} as const;

export default function HomeScreen({ settings, update, onOpen }: { settings: Settings; update: UpdateSettings; onOpen: (to: 'edges' | 'diagnostics' | 'rules' | 'links' | 'backup') => void }) {
  const [status, setStatus] = useState<Status>(() => HaloEngine.getStatus());
  const refresh = useCallback(() => setStatus(HaloEngine.getStatus()), []);

  useEffect(() => {
    const sub = HaloEngine.addStatusListener(setStatus);
    const app = AppState.addEventListener('change', (s) => s === 'active' && refresh());
    return () => {
      sub.remove();
      app.remove();
    };
  }, [refresh]);

  const fix = async (key: SetupRow['key']) => {
    if (key === 'audio' || key === 'notifications') {
      const result = await PermissionsAndroid.request(RUNTIME[key]);
      // Once refused for good, the system dialog no longer shows; the switch lives on Halo's settings page.
      if (result === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN) HaloEngine.openPermission('appDetails');
      refresh();
    } else {
      HaloEngine.openPermission(key);
    }
  };

  const rows = setupRows(status, settings);
  const setupDone = ready(rows);
  const line = statusLine(status, settings.enabled, setupDone);
  const hints = rowHints(settings);
  // A2: the off and on the owner used to do by hand. Start is the same call the Diagnostics button makes.
  const restart = () => {
    HaloEngine.stop();
    HaloEngine.start();
    setTimeout(refresh, 1_000);
  };

  return (
    <Screen scroll>
      <Header
        title="Halo"
        subtitle={line.text}
        trailing={line.restart ? <Button label="Restart Halo" size="sm" onPress={restart} accessibilityHint="Stops Halo and starts it again" /> : undefined}
      />
      <Group>
        <SwitchRow title="Edge lights" subtitle="Light up the screen edges to the music." value={settings.enabled} onChange={(enabled) => update({ enabled })} />
      </Group>
      <Group title="Setup" footer={setupDone ? 'Halo has what it needs.' : 'Tap a step to allow it.'}>
        {rows.map((r) => (
          <Row
            key={r.key}
            title={r.label}
            trailing={r.done ? <Pill label="Done" tone="ok" /> : <Pill label={r.key === 'battery' || r.key === 'usage' ? 'Recommended' : 'Needed'} tone="warn" />}
            onPress={() => fix(r.key)}
          />
        ))}
      </Group>
      <Group>
        <Row title="Screen edges" subtitle={`${hints.edges}. Fit the lights to the corners of your screen.`} onPress={() => onOpen('edges')} />
        <Row title="When to hide the lights" subtitle={`${hints.rules}.`} onPress={() => onOpen('rules')} />
        <Row title="Your other apps" subtitle={`${hints.links}. Pulses and always-on rows from TunnelWall, HomeNet, Inflow and Deputy.`} onPress={() => onOpen('links')} />
        <Row title="Settings file" subtitle="Save your settings and themes, or load them on another phone." onPress={() => onOpen('backup')} />
        <Row title="Diagnostics" subtitle="Setup check and the event log." onPress={() => onOpen('diagnostics')} />
      </Group>
    </Screen>
  );
}
