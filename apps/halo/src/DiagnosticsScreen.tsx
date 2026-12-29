import React, { useCallback, useEffect, useState } from 'react';
import { AppState, PermissionsAndroid, Share } from 'react-native';
import { Button, Group, Header, Notice, Row, Screen, Text } from '@apps-hub/ui';
import HaloEngine, { type BatteryAccess, type PermissionKind, type Status } from 'halo-engine';
import { accessLine } from './battery.ts';
import { BackButton } from './Stepper.tsx';

const AUDIO_COPY: Record<Status['audio'], string> = {
  ok: 'Sound is reaching Halo.',
  blocked: 'Another app is holding the audio effect. Close it and start again.',
  idle: 'No sound right now. Play something to check.',
};

const SYSTEM_ROWS: { kind: PermissionKind; title: string; key: 'overlayAllowed' | 'listenerAllowed'; hint: string }[] = [
  { kind: 'overlay', title: 'Show over other apps', key: 'overlayAllowed', hint: 'Lets Halo draw the lights.' },
  { kind: 'listener', title: 'Notification access', key: 'listenerAllowed', hint: 'Lets Halo see which app is playing.' },
];

export default function DiagnosticsScreen({ onBack }: { onBack: () => void }) {
  const [status, setStatus] = useState<Status>(() => HaloEngine.getStatus());
  const [log, setLog] = useState(() => HaloEngine.probeLog());
  const [lightsOn, setLightsOn] = useState(() => HaloEngine.getSettings().enabled);

  const refresh = useCallback(() => {
    setStatus(HaloEngine.getStatus());
    setLog(HaloEngine.probeLog());
    setLightsOn(HaloEngine.getSettings().enabled);
  }, []);

  useEffect(() => {
    const sub = HaloEngine.addStatusListener((s) => {
      setStatus(s);
      setLog(HaloEngine.probeLog());
    });
    const app = AppState.addEventListener('change', (s) => s === 'active' && refresh());
    return () => {
      sub.remove();
      app.remove();
    };
  }, [refresh]);

  const askRuntime = async () => {
    await PermissionsAndroid.requestMultiple([
      PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
      PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
    ]);
    refresh();
  };

  const [access, setAccess] = useState<BatteryAccess[] | null>(null);
  const [checking, setChecking] = useState(false);
  const [checkFailed, setCheckFailed] = useState(false);
  const checkAccess = async () => {
    setChecking(true);
    setCheckFailed(false);
    try {
      setAccess(await HaloEngine.checkBatteryAccess());
    } catch {
      setCheckFailed(true);
    } finally {
      setChecking(false);
    }
  };

  const lines = log.split('\n');
  const tail = lines.slice(-40).join('\n');

  return (
    <Screen scroll>
      <BackButton onPress={onBack} />
      <Header title="Diagnostics" subtitle="Setup check" />
      {status.audio === 'blocked' && <Notice tone="warn" title="Audio is blocked">{AUDIO_COPY.blocked}</Notice>}
      <Group title="Permissions">
        <Row
          title="Microphone and notifications"
          subtitle="Audio capture needs the microphone permission."
          trailing={<Text tone="muted">{status.audioAllowed && status.notificationsAllowed ? 'Allowed' : 'Off'}</Text>}
          onPress={askRuntime}
        />
        {SYSTEM_ROWS.map((r) => (
          <Row
            key={r.kind}
            title={r.title}
            subtitle={r.hint}
            trailing={<Text tone="muted">{status[r.key] ? 'Allowed' : 'Off'}</Text>}
            onPress={() => HaloEngine.openPermission(r.kind)}
          />
        ))}
        <Row
          title="Battery use"
          subtitle="Choose no restrictions so Halo keeps running."
          trailing={<Text tone="muted">{status.batteryUnrestricted ? 'No restrictions' : 'Limited'}</Text>}
          onPress={() => HaloEngine.openPermission('battery')}
        />
        <Row title="App settings" subtitle="Open Halo's page in system settings." onPress={() => HaloEngine.openPermission('appDetails')} />
      </Group>
      <Group title="Lights">
        <Row title={status.running ? 'Halo is running' : 'Halo is stopped'} subtitle={status.running ? AUDIO_COPY[status.audio] : 'Halo listens only while it is running.'} />
        {status.frameP95Ms != null && (
          <Row
            title="Draw time"
            subtitle="The slowest 1 in 20 recent frames. Tap Refresh to update."
            trailing={<Text tone="muted">{`${status.frameP95Ms.toFixed(2)} ms`}</Text>}
          />
        )}
        {(status.running || lightsOn) && (
          <Row title={<Button label={status.running ? 'Stop' : 'Start'} variant={status.running ? 'secondary' : 'primary'} block onPress={() => (status.running ? HaloEngine.stop() : HaloEngine.start())} />} />
        )}
      </Group>
      {!status.running && !lightsOn && (
        <Notice title="Turn on the lights first">Switch on Edge lights on the home screen, then come back here to start Halo.</Notice>
      )}
      <Group title="Battery access" footer="For a later list of what uses the battery. It needs three permissions that only a computer can give; the battery page works without them.">
        {access?.map(accessLine).map((l) => (
          <Row key={l.title} title={l.title} subtitle={l.detail} />
        ))}
        {checkFailed && <Row title="The check did not finish" subtitle="Try again." />}
        <Row title={<Button label="Check battery access" variant="secondary" block busy={checking} onPress={checkAccess} />} />
      </Group>
      <Group title="Probe log">
        <Row title={<Text variant="data" selectable>{tail || 'The log is empty.'}</Text>} />
        <Row title={<Button label="Refresh" variant="secondary" block onPress={refresh} />} />
        <Row title={<Button label="Share log" variant="secondary" block onPress={() => Share.share({ message: HaloEngine.probeLog() })} />} />
        <Row title={<Button label="Clear log" variant="ghost" block onPress={() => { HaloEngine.clearProbeLog(); refresh(); }} />} />
      </Group>
    </Screen>
  );
}
