import React from 'react';
import { PermissionsAndroid } from 'react-native';
import { Button, Group, Header, Pill, Row, Screen } from '@apps-hub/ui';
import HaloEngine, { type Settings } from 'halo-engine';
import { rowHints, statusLine, switchOn } from './homeStatus.ts';
import { ready, setupRows, type SetupRow } from './setup.ts';
import { SwitchRow } from './Stepper.tsx';
import { useHalo } from './useHalo.ts';
import type { UpdateSettings } from './useSettings.ts';

const RUNTIME = {
  audio: PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
  notifications: PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
} as const;

export default function HomeScreen({ settings, update, onOpen }: { settings: Settings; update: UpdateSettings; onOpen: (to: 'edges' | 'diagnostics' | 'rules' | 'links' | 'backup') => void }) {
  const { status, starting, refresh, settle, turn } = useHalo();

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
  const line = statusLine(status, settings.enabled, setupDone, starting);
  const hints = rowHints(settings);
  // A2: shown only while Halo is not running, so it only starts it: the same call the Diagnostics Start button makes.
  // No stop first: getStatus may already have asked for the foreground service, and stopping it before it called
  // startForeground can crash Halo on Android 9 and later.
  const restart = () => {
    HaloEngine.start();
    settle();
  };

  return (
    <Screen scroll>
      <Header
        title="Halo"
        subtitle={line.text}
        trailing={line.restart ? <Button label="Restart Halo" size="sm" onPress={restart} accessibilityHint="Starts Halo again" /> : undefined}
      />
      <Group>
        <SwitchRow title="Edge lights" subtitle="Light up the screen edges to the music." value={switchOn(settings.enabled, status.running, starting)} onChange={(enabled) => turn(enabled, settings.enabled, () => update({ enabled }))} />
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
