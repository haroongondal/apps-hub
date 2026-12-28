import React, { useEffect, useState } from 'react';
import { Linking, PermissionsAndroid, Switch } from 'react-native';
import { Button, Group, Header, Notice, Row, Screen, Text, useTheme } from '@apps-hub/ui';
import Vault, { type FixToday, type Status, type Row as VaultRow } from 'strongroom-vault';
import { isLocked, messageOf } from './call.ts';
import { reminderFooter, reminderProblem } from './fix-reminder.ts';
import { fixProgress, fixReason, sections, summary } from './health.ts';
import { BackButton } from './parts.tsx';

interface Props {
  // Whether the long list is open, as it was when a login was opened from it.
  all: boolean;
  onAll: (all: boolean) => void;
  reminder: Status['fixReminder'];
  onReminder: () => void;
  onBack: () => void;
  onOpen: (id: string) => void;
  // why is absent for a login that only has to be finished.
  onFix: (id: string, why?: string) => void;
  onLocked: () => void;
}

export function PasswordCheckScreen({ all, onAll, reminder, onReminder, onBack, onOpen, onFix, onLocked }: Props) {
  const { c } = useTheme();
  const [result, setResult] = useState<{ fix: FixToday; rows: VaultRow[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refused, setRefused] = useState(false);

  useEffect(() => {
    let live = true;
    Vault.fixToday()
      .then((fix) => live && setResult({ fix, rows: Vault.rows() }))
      .catch((e: unknown) => live && (isLocked(e) ? onLocked() : setError(messageOf(e))));
    return () => {
      live = false;
    };
  }, []);

  const setReminder = async (on: boolean) => {
    try {
      if (on) {
        const answer = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
        if (answer !== PermissionsAndroid.RESULTS.GRANTED) return setRefused(true);
      }
      setRefused(false);
      Vault.setFixReminder(on);
      onReminder();
    } catch (e) {
      if (isLocked(e)) onLocked();
      else setError(messageOf(e));
    }
  };

  const problem = reminderProblem(reminder, refused);
  const fix = result?.fix;
  const waiting = result?.rows.flatMap((r) => result.fix.waiting.filter((w) => w.id === r.id).map((w) => ({ ...r, holds: w.holds }))) ?? [];
  const nameOf = (id: string) => result?.rows.find((r) => r.id === id)?.name || 'Untitled';
  const flagged = fix?.report.items.length ?? 0;

  return (
    <Screen scroll>
      <BackButton onPress={onBack} />
      <Header title="Password check" subtitle="Checked on this phone. Nothing is sent anywhere." />
      {error && <Notice tone="danger">{error}</Notice>}
      {!result && !error && <Text tone="muted">Checking your passwords…</Text>}
      {fix && <Text>{summary(fix.report)}</Text>}
      {waiting.length > 0 && (
        <Group title="Not finished yet" footer="Nothing is deleted until you choose. Tap a login to finish it.">
          {waiting.map((r) => (
            <Row key={r.id} title={r.name || 'Untitled'} subtitle={r.holds === 'new' ? r.subtitle : 'No longer has the new password you made'} onPress={() => onFix(r.id)} accessibilityHint="Opens the steps to finish" />
          ))}
        </Group>
      )}
      {fix && fixProgress(fix) !== '' && (
        <Group title={fix.picked > 0 ? `Fix ${fix.picked} today` : 'Today'} footer={fixProgress(fix)}>
          {fix.today.map((f) => (
            <Row key={f.id} title={nameOf(f.id)} subtitle={fixReason(f)} onPress={() => onFix(f.id, fixReason(f))} accessibilityHint="Opens the steps to change it" />
          ))}
        </Group>
      )}
      {fix && (
        <Group title="Daily reminder" footer={reminderFooter(reminder)}>
          <Row
            title="Remind me every day"
            subtitle="One notification, around the time you last opened this list."
            trailing={
              <Switch
                value={reminder !== 'off'}
                onValueChange={setReminder}
                accessibilityLabel="Remind me every day"
                trackColor={{ false: c.line, true: c.accent }}
                thumbColor={c.surface}
              />
            }
          />
        </Group>
      )}
      {problem && (
        <Notice tone="warn" action={<Button label="Open App info" size="sm" onPress={() => void Linking.openSettings()} />}>
          {problem}
        </Notice>
      )}
      {flagged > 0 && <Button label={all ? 'Hide the full list' : `Show all ${flagged}`} variant="secondary" onPress={() => onAll(!all)} block />}
      {result &&
        all &&
        sections(result.fix.report, result.rows).map((s) => (
          <Group key={s.key} title={s.title} footer={s.footer}>
            {s.rows.map((r) => (
              <Row key={r.id} title={r.title} subtitle={r.subtitle} onPress={() => onOpen(r.id)} accessibilityHint="Opens the login" />
            ))}
          </Group>
        ))}
    </Screen>
  );
}
