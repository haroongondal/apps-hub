import React, { useState } from 'react';
import { Button, Header, Notice, Screen } from '@apps-hub/ui';
import Vault from 'strongroom-vault';
import { isLocked, messageOf, whileDeriving } from './call.ts';
import { BACKUP_INTRO, BACKUP_WARNING, RESTORE_INTRO, RESTORE_SYNC_NOTE, WRONG_BACKUP_PASSWORD, restoreProblem, savedNotice } from './backup-flow.ts';
import { BackButton, SecretField } from './parts.tsx';

// Settings > Save a backup file. The owner picks where it goes; nothing is saved anywhere else.
export function SaveBackupScreen({ onBack, onDone, onLocked }: { onBack: () => void; onDone: (notice: string) => void; onLocked: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      return onDone(savedNotice(await Vault.saveBackup()));
    } catch (e) {
      if (isLocked(e)) return onLocked();
      setError(messageOf(e));
    }
    setBusy(false);
  };

  return (
    <Screen scroll>
      <BackButton onPress={onBack} />
      <Header title="Save a backup file" subtitle={BACKUP_INTRO} />
      <Notice tone="warn">{BACKUP_WARNING}</Notice>
      {error && <Notice tone="danger">{error}</Notice>}
      <Button label="Choose where to save it" onPress={save} busy={busy} block />
    </Screen>
  );
}

// Setup > Restore from a backup file. Nothing is written until the whole file has been checked with the typed password.
export function RestoreBackupScreen({ onBack, onRestored }: { onBack: () => void; onRestored: () => void }) {
  const [picked, setPicked] = useState<{ needsAccountKey: boolean } | null>(null);
  const [password, setPassword] = useState('');
  const [accountKey, setAccountKey] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [fault, setFault] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const back = () => {
    try {
      Vault.cancelRestore();
    } catch {
      // Nothing held: going back is all that's left to do.
    }
    onBack();
  };

  const pick = async () => {
    setBusy(true);
    setFault(null);
    try {
      const p = await Vault.pickBackup();
      if (p) setPicked(p);
    } catch (e) {
      setFault(messageOf(e));
    }
    setBusy(false);
  };

  const restore = async () => {
    const problem = restoreProblem(password, accountKey, picked?.needsAccountKey ?? false);
    setError(problem);
    setFault(null);
    if (problem) return;
    setBusy(true);
    try {
      const ok = await whileDeriving(() => Vault.restoreBackup(password, picked?.needsAccountKey ? accountKey : undefined));
      if (ok) {
        setPassword('');
        setAccountKey('');
        return onRestored();
      }
      setError(WRONG_BACKUP_PASSWORD);
    } catch (e) {
      setFault(messageOf(e));
    }
    setBusy(false);
  };

  return (
    <Screen scroll>
      <BackButton onPress={back} />
      <Header title="Restore from a backup file" subtitle={RESTORE_INTRO} />
      <Notice>{RESTORE_SYNC_NOTE}</Notice>
      {fault && <Notice tone="danger">{fault}</Notice>}
      {picked === null ? (
        <Button label="Pick the backup file" onPress={pick} busy={busy} block />
      ) : (
        <>
          <SecretField label="Master password" value={password} onChangeText={setPassword} onSubmitEditing={restore} error={error} />
          {picked.needsAccountKey && <SecretField label="Account key" value={accountKey} onChangeText={setAccountKey} mono />}
          <Button label="Restore" onPress={restore} busy={busy} block />
          <Button label="Pick another file" variant="ghost" onPress={pick} disabled={busy} />
        </>
      )}
    </Screen>
  );
}
