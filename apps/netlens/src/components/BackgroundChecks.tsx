import React, { useState } from 'react';
import { Linking, Switch, View } from 'react-native';
import { Button, Group, Notice, Row, Segmented, Text, space, useTheme } from '@apps-hub/ui';
import { CHECKS_AUTOSTART_STEPS, NEW_DEVICE_HOURS, isCheckStale, lastCheckText, type HomeWatchSettings } from '@apps-hub/core';

import { useNetworkScan } from '../scan/ScanProvider';

function SwitchRow({ title, subtitle, value, onChange, disabled }: { title: string; subtitle: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  const { c } = useTheme();
  return (
    <Row
      title={title}
      subtitle={subtitle}
      trailing={
        <Switch
          value={value}
          onValueChange={onChange}
          disabled={disabled}
          accessibilityLabel={title}
          trackColor={{ false: c.line, true: c.accent }}
          ios_backgroundColor={c.line}
        />
      }
    />
  );
}

const HOUR_OPTIONS = NEW_DEVICE_HOURS.map((h) => ({ key: String(h), label: `${h} h` }));

export function BackgroundChecks() {
  const { homeWatch } = useNetworkScan();
  const { status, notificationsAllowed, updateHomeWatch } = homeWatch;
  const [note, setNote] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  if (status === null) return null;
  if (!status.supported) {
    return <Notice title="Checks in the background">These checks work on Android phones only.</Notice>;
  }
  const s = status.settings;
  const change = (patch: Partial<Omit<HomeWatchSettings, 'home'>>): void => {
    setSaving(true);
    void updateHomeWatch(patch).then((problem) => {
      setNote(problem);
      setSaving(false);
    });
  };
  const where = s.home ? s.home.label : 'your home Wi-Fi';
  const checking = s.home !== null && (s.whoIsHome || s.newDevices || (s.homeNow && s.share));
  const now = Date.now();
  const stale = isCheckStale(s, status.lastCheckAt, now);

  return (
    <View style={{ gap: space.md }}>
      <Group
        title="Checks in the background"
        footer={
          s.home
            ? `Runs only while this phone is on ${where}, matched by your router: the same router address and the ID your router gives itself. Not on mobile data, and not on a Wi-Fi whose router gives another ID or none.`
            : "Turn one on while this phone is on your home Wi-Fi. HomeNet remembers your router's ID and checks only while it answers. If your router gives no ID, these checks stay off."
        }
      >
        <SwitchRow
          title="Tell me who is home"
          subtitle="About every 15 minutes, checks only the phones you tagged, on your own Wi-Fi. A phone counts as gone after three missed checks."
          value={s.whoIsHome}
          disabled={saving}
          onChange={(whoIsHome) => change({ whoIsHome })}
        />
        <SwitchRow
          title="Tell me when a new device joins"
          subtitle="Every few hours, looks over your own Wi-Fi and tells you about a device it hasn't seen in 30 days."
          value={s.newDevices}
          disabled={saving}
          onChange={(newDevices) => change({ newDevices })}
        />
        {s.newDevices ? (
          <Row title="How often">
            <View pointerEvents={saving ? 'none' : 'auto'} style={{ opacity: saving ? 0.5 : 1 }}>
              <Segmented
                options={HOUR_OPTIONS}
                value={String(s.newDeviceHours)}
                onChange={(key) => change({ newDeviceHours: Number(key) })}
                accessibilityLabel="How often to look for new devices"
              />
            </View>
          </Row>
        ) : null}
        <SwitchRow
          title="Share with my other Haroon apps"
          subtitle="Lets your other Haroon apps see who is home and when a new device joined. Never addresses or device names."
          value={s.share}
          disabled={saving}
          onChange={(share) => change({ share })}
        />
        <SwitchRow
          title="Tell my other apps when I'm on my home Wi-Fi"
          subtitle={
            s.share
              ? 'Lets TunnelWall trust your home Wi-Fi without the location permission. Only on or off and when HomeNet last checked, never the Wi-Fi name, addresses or router ID.'
              : 'Needs "Share with my other Haroon apps" on too. Only on or off, never the Wi-Fi name, addresses or router ID.'
          }
          value={s.homeNow}
          disabled={saving}
          onChange={(homeNow) => change({ homeNow })}
        />
      </Group>
      {checking ? (
        <Text variant="meta" tone="muted">
          {lastCheckText(status.lastCheckAt, now)}
        </Text>
      ) : null}
      {stale ? (
        <Notice
          tone="warn"
          title="Background checks look stuck"
          action={<Button label="Open app settings" variant="secondary" size="sm" onPress={() => void Linking.openSettings()} />}
        >
          {`HomeNet's checks have not run for a while. ${CHECKS_AUTOSTART_STEPS}`}
        </Notice>
      ) : null}
      {note !== null ? <Notice tone="danger">{note}</Notice> : null}
      {s.newDevices && !notificationsAllowed ? (
        <Notice
          tone="warn"
          title="Notifications are off"
          action={<Button label="Allow" variant="secondary" size="sm" disabled={saving} onPress={() => change({ newDevices: true })} />}
        >
          HomeNet can't tell you about new devices until you allow its notifications.
        </Notice>
      ) : null}
      {s.whoIsHome && status.people.length === 0 ? (
        <Text variant="meta" tone="muted">
          Tag a phone on the Devices tab so HomeNet knows whose it is.
        </Text>
      ) : null}
    </View>
  );
}
