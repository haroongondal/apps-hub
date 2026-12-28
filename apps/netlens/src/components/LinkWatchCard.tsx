/**
 * Automatic connection checks: the switch, the last 24 hours and the latest checks. Android runs them while HomeNet is
 * closed (LinkWatch.kt); this card only reads what they saved.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, PermissionsAndroid, Platform, Switch, View } from 'react-native';
import { Button, Group, Notice, Row, Text, space, useTheme } from '@apps-hub/ui';
import { CHECKS_AUTOSTART_STEPS, linkDay, linkSampleDetail, linkSampleTitle, type LinkSample, type LinkWatchStatus } from '@apps-hub/core';
import { createLinkWatchBinding } from 'netlens-core';

const REFRESH_MS = 15_000;
const SHOW = 5;
/** Half a day of checks, wide enough to tap apart from the edges on a small phone. */
const BARS = 48;
const BAR_HEIGHT = 56;

async function notifications(ask: boolean): Promise<boolean> {
  if (Platform.OS !== 'android' || Number(Platform.Version) < 33) return true;
  const permission = PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS;
  if (await PermissionsAndroid.check(permission)) return true;
  return ask && (await PermissionsAndroid.request(permission)) === PermissionsAndroid.RESULTS.GRANTED;
}

function when(at: number): string {
  return new Date(at).toLocaleString(undefined, { weekday: 'short', hour: '2-digit', minute: '2-digit' });
}

function DelayBars({ samples }: { samples: readonly LinkSample[] }) {
  const { c } = useTheme();
  const top = Math.max(100, ...samples.map((s) => s.internetMs ?? 0));
  return (
    <View
      accessible
      accessibilityLabel={`Internet delay in the last ${samples.length} checks, the tallest bar is ${top} ms. ${samples.filter((s) => s.problem !== 'NONE').length} had a problem.`}
      style={{ gap: space.xs }}
    >
      <View style={{ height: BAR_HEIGHT, flexDirection: 'row', alignItems: 'flex-end', gap: 1 }}>
        {samples.map((s) => (
          <View
            key={s.at}
            style={{
              flex: 1,
              maxWidth: 12,
              height: s.internetMs === null ? BAR_HEIGHT : Math.max(3, (s.internetMs / top) * BAR_HEIGHT),
              backgroundColor: s.problem !== 'NONE' ? c.danger : s.internetMs === null ? c.line : c.accent,
            }}
          />
        ))}
      </View>
      <Text variant="meta" tone="muted">
        {`Internet delay, up to ${top} ms. Red: a problem. Grey: no answer.`}
      </Text>
    </View>
  );
}

export function LinkWatchCard() {
  const { c } = useTheme();
  const binding = useRef(createLinkWatchBinding()).current;
  const [status, setStatus] = useState<LinkWatchStatus | null>(null);
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [allowed, setAllowed] = useState(true);

  const refresh = useCallback(async (): Promise<void> => {
    try {
      setStatus(await binding.getLinkWatch());
      setAllowed(await notifications(false));
    } catch {
      // The last answer stays on screen; the next refresh asks again.
    }
  }, [binding]);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') void refresh();
    }, REFRESH_MS);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refresh();
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [refresh]);

  if (status === null || !status.supported) return null;

  const change = async (on: boolean): Promise<void> => {
    setSaving(true);
    setNote(null);
    try {
      const next = await binding.setLinkWatch(on);
      setStatus(next);
      if (on && next.supported && !next.on) setNote("HomeNet couldn't find your router. Connect this phone to your home Wi-Fi, then try again.");
      else if (on) setAllowed(await notifications(true));
    } catch {
      setNote("The change wasn't saved. Try again.");
    } finally {
      setSaving(false);
    }
  };

  const day = linkDay(status.samples, Date.now());
  return (
    <View style={{ gap: space.md }}>
      <Group
        title="Automatic checks"
        footer={
          status.on
            ? 'Runs only on a Wi-Fi with the router address you had when you switched this on. It keeps three days on this phone, and switching it off deletes them.'
            : undefined
        }
      >
        <Row
          title="Check my connection every 15 minutes"
          subtitle="Works while HomeNet is closed, and tells you when your Wi-Fi or internet drops. Your phone may delay a check to save battery."
          trailing={
            <Switch
              value={status.on}
              onValueChange={(on) => void change(on)}
              disabled={saving}
              accessibilityLabel="Check my connection every 15 minutes"
              trackColor={{ false: c.line, true: c.accent }}
              ios_backgroundColor={c.line}
            />
          }
        />
        {status.on ? (
          <Row
            title={day === null ? 'No checks in the last 24 hours' : day.problems === 0 ? 'No problems in the last 24 hours' : `${day.problems} of ${day.checks} checks found a problem`}
            subtitle={
              day === null
                ? `The first check takes about a minute. If none shows up after an hour: ${CHECKS_AUTOSTART_STEPS}`
                : `Last 24 hours: ${day.checks} ${day.checks === 1 ? 'check' : 'checks'}, ${day.lossPct}% lost${day.internetMs === null ? '' : `, ${day.internetMs} ms on average`}.`
            }
          >
            {status.samples.length > 1 ? <DelayBars samples={status.samples.slice(-BARS)} /> : null}
          </Row>
        ) : null}
        {status.on
          ? status.samples.slice(-SHOW).reverse().map((s) => (
              <Row key={s.at} title={`${when(s.at)}: ${linkSampleTitle(s)}`} subtitle={linkSampleDetail(s)} />
            ))
          : null}
      </Group>
      {note !== null ? <Notice tone="danger">{note}</Notice> : null}
      {status.on && !allowed ? (
        <Notice
          tone="warn"
          title="Notifications are off"
          action={<Button label="Allow" variant="secondary" size="sm" onPress={() => void notifications(true).then(setAllowed)} />}
        >
          HomeNet can't tell you about a drop until you allow its notifications.
        </Notice>
      ) : null}
    </View>
  );
}
