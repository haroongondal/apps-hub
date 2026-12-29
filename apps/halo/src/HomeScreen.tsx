import React, { useEffect, useState } from 'react';
import { PermissionsAndroid, View } from 'react-native';
import { Button, Group, Header, Notice, Pill, Row, Screen, Sheet, Text, space } from '@apps-hub/ui';
import HaloEngine, { type Settings } from 'halo-engine';
import NotchIsland from 'notch-island';
import { rowHints, statusLine, switchOn } from './homeStatus.ts';
import { WENT_OFF } from './island/status.ts';
import { KEEP_RUNNING, ready, setupRows, type SetupRow } from './setup.ts';
import { SwitchRow } from './Stepper.tsx';
import { useHalo } from './useHalo.ts';
import type { UpdateSettings } from './useSettings.ts';

const RUNTIME = {
  audio: PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
  notifications: PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
} as const;

export default function HomeScreen({ settings, update, onOpen }: { settings: Settings; update: UpdateSettings; onOpen: (to: 'edges' | 'diagnostics' | 'rules' | 'links' | 'backup' | 'battery') => void }) {
  const { status, starting, refresh, settle, turn } = useHalo();
  const [keepRunning, setKeepRunning] = useState(false);
  // Read again with every status, so it goes away when the person comes back from the settings.
  const wentOff = NotchIsland.wentOff();
  // The phone can take the Notch out of its list for a moment and put it back; Halo waits 5 seconds before it believes it.
  useEffect(() => {
    if (!wentOff) return;
    const t = setTimeout(refresh, 6_000);
    return () => clearTimeout(t);
  }, [wentOff, refresh]);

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
      {wentOff && (
        <Notice
          tone="warn"
          title={WENT_OFF.title}
          action={
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              <Button label="Turn on" size="sm" onPress={() => NotchIsland.openAccessibilitySettings()} accessibilityHint="Opens the accessibility settings" />
              <Button
                label="Keep it off"
                variant="secondary"
                size="sm"
                onPress={() => {
                  NotchIsland.keepOff();
                  refresh();
                }}
              />
            </View>
          }
        >
          {WENT_OFF.body}
        </Notice>
      )}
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
        <Row title="Keep Halo running" subtitle="Three phone settings that help. Halo cannot check them." onPress={() => setKeepRunning(true)} />
      </Group>
      <Group>
        <Row title="Battery" subtitle={`${hints.battery}. Level, heat, charging history and the size of your battery.`} onPress={() => onOpen('battery')} />
        <Row title="Screen edges" subtitle={`${hints.edges}. Fit the lights to the corners of your screen.`} onPress={() => onOpen('edges')} />
        <Row title="When to hide the lights" subtitle={`${hints.rules}.`} onPress={() => onOpen('rules')} />
        <Row title="Your other apps" subtitle={`${hints.links}. Pulses and always-on rows from TunnelWall, HomeNet, Inflow and Deputy.`} onPress={() => onOpen('links')} />
        <Row title="Settings file" subtitle="Save your settings and themes, or load them on another phone." onPress={() => onOpen('backup')} />
        <Row title="Diagnostics" subtitle="Setup check and the event log." onPress={() => onOpen('diagnostics')} />
      </Group>
      <Sheet visible={keepRunning} onClose={() => setKeepRunning(false)} title="Keep Halo running">
        <Text tone="muted">These are the names on Xiaomi phones. Other phones may not have them.</Text>
        <Group>
          {KEEP_RUNNING.map((k) => (
            <Row key={k.title} title={k.title} subtitle={k.steps} />
          ))}
        </Group>
        <Button label="Open app settings" variant="secondary" block onPress={() => HaloEngine.openPermission('appDetails')} />
      </Sheet>
    </Screen>
  );
}
