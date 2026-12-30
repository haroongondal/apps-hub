import React, { useCallback, useEffect, useState } from 'react';
import { AppState, View } from 'react-native';
import { Button, Field, Group, Header, Notice, Row, Screen, confirmAction, space } from '@apps-hub/ui';
import HaloEngine, { type BatteryHistory, type Settings } from 'halo-engine';
import { ALL_WELL, advice, chargeLine, chargeTitle, estimate, estimateLine, nowLine, parseSize, sizeError, wearLine } from './battery.ts';
import { switchOn } from './homeStatus.ts';
import { parseTime } from './notifyForm.ts';
import { BackButton, Stepper, SwitchRow } from './Stepper.tsx';
import { useHalo } from './useHalo.ts';
import type { UpdateSettings } from './useSettings.ts';

const READ_MS = 2_000;
const SHORT = 5;
const TIME_ERROR = 'Use 24-hour time, like 23:00.';
const percent = (v: number) => `${v}%`;
const degrees = (v: number) => `${v} °C`;
const day = (at: number) => new Date(at).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

export default function BatteryScreen({ settings, update, onBack }: { settings: Settings; update: UpdateSettings; onBack: () => void }) {
  const b = settings.battery;
  const { status, starting, turn } = useHalo();
  const set = (patch: Partial<Settings['battery']>) => update({ battery: patch });
  const [now, setNow] = useState(() => HaloEngine.batteryNow());
  const [history, setHistory] = useState<BatteryHistory | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const [size, setSize] = useState(b.newMah === null ? '' : String(b.newMah));
  const [start, setStart] = useState(b.quiet.start);
  const [end, setEnd] = useState(b.quiet.end);

  const readHistory = useCallback(() => {
    HaloEngine.batteryHistory().then(setHistory, () => setError('Halo could not read the charging history. Go back and open this page again.'));
  }, []);
  // The history grows only with the level, the temperature and the cable, so it is read again only then.
  const degree = now ? Math.floor(now.celsius) : null;
  useEffect(readHistory, [readHistory, now?.percent, now?.plugged, degree, b.enabled]);

  // Only while this page is in front: the charging speed changes all the time, and nothing else needs it.
  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null;
    const run = (on: boolean) => {
      if (timer) clearInterval(timer);
      timer = on ? setInterval(() => setNow(HaloEngine.batteryNow()), READ_MS) : null;
    };
    run(AppState.currentState !== 'background');
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') setNow(HaloEngine.batteryNow());
      run(s === 'active');
    });
    return () => {
      sub.remove();
      run(false);
    };
  }, []);

  const editTime = (which: 'start' | 'end', text: string) => {
    (which === 'start' ? setStart : setEnd)(text);
    const t = parseTime(text);
    if (t) set({ quiet: { ...b.quiet, [which]: t } });
  };
  const editSize = (text: string) => {
    setSize(text);
    const n = parseSize(text);
    if (n !== undefined) set({ newMah: n });
  };
  const charges = history?.charges ?? [];
  const remove = () =>
    confirmAction({
      title: 'Delete the battery history?',
      message: `This deletes ${charges.length === 1 ? '1 charge' : `${charges.length} charges`} and the daily totals from this phone. Your alerts stay. It can’t be undone.`,
      onConfirm: () => {
        setError(null);
        HaloEngine.deleteBatteryHistory().then(readHistory, () => setError('Halo could not delete the history. Try again.'));
      },
    });

  return (
    <Screen scroll>
      <BackButton onPress={onBack} />
      <Header title="Battery" subtitle={now ? nowLine(now) : 'This phone does not tell the battery level.'} />
      {now && <Notice tone={advice(now, b) === ALL_WELL ? 'neutral' : 'warn'}>{advice(now, b)}</Notice>}
      {b.enabled && !status.notificationsAllowed && (
        <Notice tone="warn" title="Alerts cannot show" action={<Button label="Open app settings" variant="secondary" size="sm" onPress={() => HaloEngine.openPermission('appDetails')} />}>
          Notifications are off for Halo. Open its app settings, tap Notifications and turn them on.
        </Notice>
      )}
      {error && <Notice tone="danger">{error}</Notice>}
      <Group footer={b.enabled ? 'Halo stays running for this, also with the lights off.' : 'Until you turn this on, Halo keeps no history and gives no alerts.'}>
        <SwitchRow title="Watch the battery" subtitle="Alerts, charging history and the size of your battery." value={switchOn(b.enabled, status.running, starting)} onChange={(enabled) => turn(enabled, b.enabled, () => set({ enabled }))} />
      </Group>
      {now?.plugged && (
        <Group title="Charging now">
          <Row title="Speed" subtitle={now.watts !== null ? `${now.watts.toFixed(1)} watts` : now.charging ? 'This phone does not tell.' : 'Plugged in, but not charging.'} />
        </Group>
      )}
      <Group title="Alerts" footer="Heat is watched only while charging, once per charge. Quiet hours take the sound away, the note still shows.">
        <SwitchRow title="Unplug alarm" subtitle="Once per charge, when the level is reached." value={b.unplugOn} onChange={(unplugOn) => set({ unplugOn })} />
        {b.unplugOn && <Stepper label="Unplug at" value={b.unplugAt} min={50} max={100} step={5} show={percent} onChange={(unplugAt) => set({ unplugAt })} />}
        <SwitchRow title="Heat warning" value={b.heatOn} onChange={(heatOn) => set({ heatOn })} />
        {b.heatOn && <Stepper label="Warn at" value={b.heatAt} min={35} max={50} step={1} show={degrees} onChange={(heatAt) => set({ heatAt })} />}
        <SwitchRow title="Low battery reminder" subtitle="At 20%." value={b.lowOn} onChange={(lowOn) => set({ lowOn })} />
        <SwitchRow title="Morning note" subtitle="When the battery stayed full for two hours or more in the night." value={b.morning} onChange={(morning) => set({ morning })} />
        <SwitchRow title="Quiet hours" value={b.quiet.on} onChange={(on) => set({ quiet: { ...b.quiet, on } })} />
        {b.quiet.on && (
          <Row
            title={
              <View style={{ flexDirection: 'row', gap: space.md }}>
                <View style={{ flex: 1 }}>
                  <Field label="From" value={start} onChangeText={(t) => editTime('start', t)} maxLength={5} mono error={parseTime(start) ? null : TIME_ERROR} />
                </View>
                <View style={{ flex: 1 }}>
                  <Field label="Until" value={end} onChangeText={(t) => editTime('end', t)} maxLength={5} mono error={parseTime(end) ? null : TIME_ERROR} />
                </View>
              </View>
            }
          />
        )}
      </Group>
      <Group title="Health" footer="No app can repair a battery. Keeping it cool and below full slows its wear.">
        <Row title="Charge cycles" subtitle={now?.cycles != null ? `${now.cycles}, counted by the phone` : 'This phone does not tell.'} />
        <Row title="Size, worked out from your charges" subtitle={estimateLine(estimate(charges), b.newMah)} />
        <Row title={<Field label="Size when new, in mAh" value={size} onChangeText={editSize} keyboardType="number-pad" maxLength={6} mono error={sizeError(size)} hint="Look it up on the maker's page for your model. Leave it empty if you don't know." />} />
        <Row title="This month" subtitle={history ? wearLine(history, Date.now()) : 'Reading.'} />
      </Group>
      <Group title="Charges" footer="Kept on this phone for 90 days, daily totals for two years. They are not in the settings file.">
        {charges.length === 0 && <Row title="No charges yet" subtitle={b.enabled ? 'The next one shows here.' : 'Turn on Watch the battery first.'} />}
        {(all ? charges : charges.slice(0, SHORT)).map((c) => (
          <Row key={c.start} title={chargeTitle(c)} subtitle={`${day(c.start)}. ${chargeLine(c, Date.now())}`} />
        ))}
        {charges.length > SHORT && <Row title={<Button label={all ? 'Show fewer' : `See all ${charges.length}`} variant="secondary" block onPress={() => setAll(!all)} />} />}
        {charges.length > 0 && <Row title={<Button label="Delete history" variant="danger" block onPress={remove} />} />}
      </Group>
    </Screen>
  );
}
