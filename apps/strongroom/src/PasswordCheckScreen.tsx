import React, { useEffect, useState } from 'react';
import { Button, Group, Header, Notice, Row, Screen, Text } from '@apps-hub/ui';
import Vault, { type FixToday, type Row as VaultRow } from 'strongroom-vault';
import { isLocked, messageOf } from './call.ts';
import { fixProgress, fixReason, sections, summary } from './health.ts';
import { BackButton } from './parts.tsx';

interface Props {
  // Whether the long list is open, as it was when a login was opened from it.
  all: boolean;
  onAll: (all: boolean) => void;
  onBack: () => void;
  onOpen: (id: string) => void;
  // why is absent for a login that only has to be finished.
  onFix: (id: string, why?: string) => void;
  onLocked: () => void;
}

export function PasswordCheckScreen({ all, onAll, onBack, onOpen, onFix, onLocked }: Props) {
  const [result, setResult] = useState<{ fix: FixToday; rows: VaultRow[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    Vault.fixToday()
      .then((fix) => live && setResult({ fix, rows: Vault.rows() }))
      .catch((e: unknown) => live && (isLocked(e) ? onLocked() : setError(messageOf(e))));
    return () => {
      live = false;
    };
  }, []);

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
