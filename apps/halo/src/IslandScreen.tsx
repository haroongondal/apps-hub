import React, { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { Button, Group, Header, Notice, Row, Screen } from '@apps-hub/ui';
import NotchIsland from 'notch-island';
import { MessageApps } from './island/MessageApps';
import { Preview } from './island/Preview';
import { SettingsScreen } from './island/SettingsScreen';
import { normalize, type NotchSettings } from './island/settings';
import { notchStatus, STATUS_ROW } from './island/status';

function loadSettings(): NotchSettings {
  return normalize(JSON.parse(NotchIsland.getSettings()));
}

export default function IslandScreen() {
  const read = useCallback(() => notchStatus(NotchIsland.isRunning(), NotchIsland.isServiceEnabled()), []);
  const [status, setStatus] = useState(read);
  const [settings, setSettings] = useState<NotchSettings>(loadSettings);
  const [picking, setPicking] = useState(false);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => s === 'active' && setStatus(read()));
    return () => sub.remove();
  }, [read]);

  const save = (next: NotchSettings) => {
    setSettings(next);
    NotchIsland.setSettings(JSON.stringify(next));
  };

  const open = <Button label="Open accessibility settings" variant="secondary" size="sm" onPress={() => NotchIsland.openAccessibilitySettings()} />;

  if (picking) {
    return <MessageApps value={settings.messagePeek.apps} onChange={(apps) => save({ ...settings, messagePeek: { ...settings.messagePeek, apps } })} onBack={() => setPicking(false)} />;
  }

  return (
    <Screen scroll>
      <Header title="Notch" subtitle="A pill around your camera. Tap it to expand." />
      {status === 'off' && (
        <Notice tone="warn" title="Notch is off" action={open}>
          Turn on Notch in Accessibility settings, under Downloaded apps. Android needs this to let the pill take taps at the top of the screen. Notch does not read your screen.
        </Notice>
      )}
      {status === 'stopped' && (
        <Notice tone="warn" title="Notch isn't running" action={open}>
          Notch is switched on but the phone stopped it. Turn on Autostart for Halo in the Security app, then turn Notch off and on again in Accessibility settings.
        </Notice>
      )}
      <Preview value={settings} />
      <SettingsScreen value={settings} onChange={save} onPickMessageApps={() => setPicking(true)} />
      <Group title="Status">
        <Row title={STATUS_ROW[status].title} subtitle={STATUS_ROW[status].subtitle} />
      </Group>
    </Screen>
  );
}
