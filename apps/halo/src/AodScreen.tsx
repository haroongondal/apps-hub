import React, { useState } from 'react';
import { View } from 'react-native';
import { Button, Field, Group, Header, Notice, Pill, RecordMenu, Row, Screen, Segmented, Sheet, UndoBar, space, useDeferredDelete, useTheme } from '@apps-hub/ui';
import HaloEngine, { DOT_KINDS, type AodTimeout, type AodTrigger, type ChargeEffect, type DotKind, type Settings, type Theme } from 'halo-engine';
import { addSlot, commitSlots, deletedLine, dropTheme, faceName, MAX_SLOTS, removeTheme, slotErrors, type Slot } from './aodForm.ts';
import { ThemePicture } from './FacePicker.tsx';
import { switchOn } from './homeStatus.ts';
import { parseTime } from './notifyForm.ts';
import { SwitchRow } from './Stepper.tsx';
import { useHalo } from './useHalo.ts';
import type { UpdateSettings } from './useSettings.ts';

type TimeoutKey = '10' | '30' | '60' | '300' | '900' | '1800' | 'never';
const key = (t: AodTimeout): TimeoutKey => (t === null ? 'never' : (String(t) as TimeoutKey));
const toTimeout = (k: TimeoutKey): AodTimeout => (k === 'never' ? null : (Number(k) as AodTimeout));
const SHORT = [
  { key: '10', label: '10 s', a11yLabel: '10 seconds' },
  { key: '30', label: '30 s', a11yLabel: '30 seconds' },
  { key: '60', label: '1 min', a11yLabel: '1 minute' },
  { key: '300', label: '5 min', a11yLabel: '5 minutes' },
] as const satisfies ReadonlyArray<{ key: TimeoutKey; label: string; a11yLabel: string }>;
const LONG = [
  { key: '900', label: '15 min', a11yLabel: '15 minutes' },
  { key: '1800', label: '30 min', a11yLabel: '30 minutes' },
  { key: 'never', label: 'Never stop' },
] as const satisfies ReadonlyArray<{ key: TimeoutKey; label: string; a11yLabel?: string }>;

const TRIGGERS = [
  { key: 'always', label: 'Always' },
  { key: 'charging', label: 'Charging' },
  { key: 'music', label: 'Music' },
] as const satisfies ReadonlyArray<{ key: AodTrigger; label: string }>;
const TRIGGER_NOTE: Record<AodTrigger, string> = {
  always: 'Shows whenever the phone is locked.',
  charging: 'Shows only while the phone is charging.',
  music: 'Shows only while music is playing.',
};

const DOT_LABELS: Record<DotKind, string> = {
  charging: 'Charging',
  lowBattery: 'Low battery',
  call: 'Missed calls',
  whatsapp: 'WhatsApp',
  instagram: 'Instagram',
  message: 'Messages',
  email: 'Email',
  other: 'Other apps',
  alarm: 'Alarm',
  media: 'Music',
};
const CHARGE_EFFECTS = [
  { key: 'off', label: 'Off' },
  { key: 'sweep', label: 'Sweep' },
] as const satisfies ReadonlyArray<{ key: ChargeEffect; label: string }>;

const NEVER_NOTE = 'Uses more battery. The screen still turns off with the power button.';
const TIME_ERROR = 'Use 24-hour time, like 22:00.';

export default function AodScreen({ settings, update, onOpenTheme, onAddTheme }: { settings: Settings; update: UpdateSettings; onOpenTheme: (id: string) => void; onAddTheme: () => void }) {
  const a = settings.aod;
  const { c } = useTheme();
  const { status, starting, turn } = useHalo();
  // From the end of the Undo time until the photo is gone, so the row does not flash back.
  const [leaving, setLeaving] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  // Also runs when this screen closes. The photo goes first, so no file is left behind for a theme that no longer exists.
  const removal = useDeferredDelete<Theme>((t) => {
    setLeaving(t.id);
    HaloEngine.clearBackground(t.id)
      .then(() => {
        update(dropTheme(t.id));
        setRows((all) => all.filter((x) => x.themeId !== t.id));
      })
      .catch(() => setDeleteError(`Halo could not delete ${t.name}, so it is back in the list. Try again.`))
      .finally(() => setLeaving(null));
  });
  // While the Undo bar is up the list looks as it will be; the settings themselves have not changed yet.
  const { themes, aod: shown } = [leaving, removal.pending?.id].reduce((s, id) => (id && removeTheme(s.themes, s.aod, id)) || s, { themes: settings.themes, aod: a });
  const removeRow = (t: Theme) => {
    setDeleteError(null);
    removal.remove(t);
  };
  const setAod = (patch: Partial<Settings['aod']>) => update({ aod: patch });
  const themeName = (id: string) => settings.themes.find((t) => t.id === id)?.name ?? 'Unknown theme';
  const [start, setStart] = useState(a.schedule.start);
  const [end, setEnd] = useState(a.schedule.end);
  // Slot rows as typed, in the order they were added; the settings keep the sorted, valid set.
  const [rows, setRows] = useState<Slot[]>(a.slots);
  const [choosing, setChoosing] = useState<number | null>(null);

  const editTime = (which: 'start' | 'end', text: string) => {
    (which === 'start' ? setStart : setEnd)(text);
    const t = parseTime(text);
    if (t) setAod({ schedule: { ...a.schedule, [which]: t } });
  };
  const changeRows = (next: Slot[]) => {
    setRows(next);
    const valid = commitSlots(next);
    if (valid) setAod({ slots: valid });
  };
  const faces = HaloEngine.listFaces();
  const errors = slotErrors(rows);

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Screen scroll>
        <Header title="Always-on" subtitle="A dim clock on the locked screen, with the edge lights if you like." />
        <Group>
          <SwitchRow title="Always-on screen" value={switchOn(a.enabled, status.running, starting)} onChange={(enabled) => turn(enabled, a.enabled, () => setAod({ enabled }))} />
        </Group>
        <Group title="Stop after" footer={a.timeoutSec === null ? NEVER_NOTE : undefined}>
          <View style={{ padding: space.md, gap: space.sm }}>
            <Segmented options={SHORT} value={key(a.timeoutSec)} onChange={(k) => setAod({ timeoutSec: toTimeout(k) })} accessibilityLabel="Stop after, short" />
            <Segmented options={LONG} value={key(a.timeoutSec)} onChange={(k) => setAod({ timeoutSec: toTimeout(k) })} accessibilityLabel="Stop after, long" />
          </View>
        </Group>
        <Group title="Show when" footer={TRIGGER_NOTE[a.trigger]}>
          <View style={{ padding: space.md }}>
            <Segmented options={TRIGGERS} value={a.trigger} onChange={(trigger) => setAod({ trigger })} accessibilityLabel="Show when" />
          </View>
        </Group>
        <Group>
          <SwitchRow title="Off hours" subtitle="The always-on screen stays off between these times." value={a.schedule.on} onChange={(on) => setAod({ schedule: { ...a.schedule, on } })} />
          {a.schedule.on && (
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
          <SwitchRow
            title="Wake for new notifications"
            subtitle="Show the always-on screen for new notifications. Only when the phone is locked."
            value={settings.notify.wakeScreen}
            onChange={(wakeScreen) => update({ notify: { wakeScreen } })}
          />
        </Group>
        <Group title="Status dots" footer="Bright dots in the top corner, each kind with its own colour and shape.">
          <SwitchRow title="Show status dots" value={a.dots.on} onChange={(on) => setAod({ dots: { ...a.dots, on } })} />
          {a.dots.on &&
            DOT_KINDS.map((k) => (
              <SwitchRow key={k} title={DOT_LABELS[k]} value={a.dots.kinds[k]} onChange={(v) => setAod({ dots: { ...a.dots, kinds: { ...a.dots.kinds, [k]: v } } })} />
            ))}
          {a.dots.on && <SwitchRow title="Show counts" subtitle="A number on a dot for two or more notifications." value={a.dots.count} onChange={(count) => setAod({ dots: { ...a.dots, count } })} />}
        </Group>
        <Group title="Charging effect" footer={a.chargeEffect === 'sweep' ? 'A green light sweeps once around the edges when you plug in the charger while the always-on screen shows.' : undefined}>
          <View style={{ padding: space.md }}>
            <Segmented options={CHARGE_EFFECTS} value={a.chargeEffect} onChange={(chargeEffect) => setAod({ chargeEffect })} accessibilityLabel="Charging effect" />
          </View>
          <SwitchRow
            title="Wake the screen when the charger is plugged in"
            subtitle="Shows the always-on screen for 10 seconds. Only when the phone is locked and not in a pocket."
            value={a.wakeOnCharge}
            onChange={(wakeOnCharge) => setAod({ wakeOnCharge })}
          />
        </Group>
        <Group title="Themes" trailing={<Button label="Add theme" variant="secondary" size="sm" accessibilityHint="Opens the ready-made themes" onPress={onAddTheme} />}>
          {themes.map((t) => (
            <Row
              key={t.id}
              leading={<ThemePicture theme={t} width={40} />}
              title={t.name}
              subtitle={faceName(t, faces)}
              accessibilityHint="Edit this theme"
              onPress={() => onOpenTheme(t.id)}
              trailing={
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                  {t.id === shown.themeId ? <Pill label="In use" tone="accent" /> : <Button label="Use" variant="secondary" size="sm" accessibilityHint={`Use ${t.name} on the always-on screen`} onPress={() => setAod({ themeId: t.id })} />}
                  <RecordMenu title={t.name} actions={[{ label: 'Edit', onPress: () => onOpenTheme(t.id) }, ...(themes.length > 1 ? [{ label: 'Delete', onPress: () => removeRow(t) }] : [])]} />
                </View>
              }
            />
          ))}
        </Group>
        {deleteError && <Notice tone="danger">{deleteError}</Notice>}
        <Group title="Time slots" footer={`A theme starts at its time and stays until the next slot. Up to ${MAX_SLOTS}. Without slots, the theme in use shows all day.`}>
          {rows.map((r, i) => (
            <Row
              key={i}
              title={
                <View style={{ gap: space.sm }}>
                  <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space.md }}>
                    <View style={{ flex: 1 }}>
                      <Field label={`Slot ${i + 1} starts at`} value={r.start} onChangeText={(t) => changeRows(rows.map((x, j) => (j === i ? { ...x, start: t } : x)))} maxLength={5} mono error={errors[i]} />
                    </View>
                    <Button label="Remove" variant="ghost" size="sm" onPress={() => changeRows(rows.filter((_, j) => j !== i))} />
                  </View>
                  <Button label={`Theme: ${themeName(r.themeId)}`} variant="secondary" block onPress={() => setChoosing(i)} accessibilityHint="Choose the theme for this slot" />
                </View>
              }
            />
          ))}
          <Row title={<Button label="Add a time slot" variant="secondary" block disabled={rows.length >= MAX_SLOTS} onPress={() => changeRows(addSlot(rows, shown.themeId) ?? rows)} />} />
        </Group>
        <Sheet visible={choosing !== null} onClose={() => setChoosing(null)} title="Theme for this slot">
          <Group>
            {themes.map((t) => {
              const on = choosing !== null && rows[choosing]?.themeId === t.id;
              return (
                <Row
                  key={t.id}
                  title={t.name}
                  trailing={on ? <Pill label="Selected" tone="accent" /> : undefined}
                  accessibilityLabel={on ? `${t.name}, selected` : t.name}
                  onPress={() => {
                    if (choosing !== null) changeRows(rows.map((x, j) => (j === choosing ? { ...x, themeId: t.id } : x)));
                    setChoosing(null);
                  }}
                />
              );
            })}
          </Group>
        </Sheet>
      </Screen>
      {removal.pending && (
        <View style={{ padding: space.md }}>
          <UndoBar message={deletedLine(removal.pending, a.slots)} onUndo={removal.undo} />
        </View>
      )}
    </View>
  );
}
