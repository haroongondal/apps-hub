import React, { useRef, useState } from 'react';
import { Button, Header, Notice, Screen } from '@apps-hub/ui';
import Vault, { type EntryCounts } from 'strongroom-vault';
import { messageOf, whileDeriving } from './call.ts';
import { BACKUP_INTRO, BACKUP_WARNING, RESTORE_INTRO, RESTORE_SYNC_NOTE, WRONG_BACKUP_PASSWORD, restoreProblem, restoredNotice, savedNotice } from './backup-flow.ts';
import { AskPassword } from './SettingsFlows.tsx';
import { BackButton, SecretField } from './parts.tsx';
import { forgetSessionCheck } from './vault-hints.ts';

// Settings > Save a backup file. The master password is checked before the picker opens, as for Export all; the file goes only where the owner picks.
export function SaveBackupScreen({ onBack, onDone, onLocked }: { onBack: () => void; onDone: (notice: string) => void; onLocked: () => void }) {
  const counts = useRef<EntryCounts | null>(null);
  return (
    <AskPassword
      onBack={onBack}
      onLocked={onLocked}
      title="Save a backup file"
      intro={BACKUP_INTRO}
      note={<Notice tone="warn">{BACKUP_WARNING}</Notice>}
      action="Choose where to save it"
      wrong="That password is wrong. Try again."
      run={async (pw) => (counts.current = await whileDeriving(() => Vault.saveBackup(pw))) !== null}
      onSuccess={() => onDone(savedNotice(counts.current!))}
    />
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
  const [kept, setKept] = useState<string | null>(null);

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
      const result = await whileDeriving(() => Vault.restoreBackup(password, picked?.needsAccountKey ? accountKey : undefined));
      forgetSessionCheck();
      if (result) {
        setPassword('');
        setAccountKey('');
        const note = restoredNotice(result.unreadable);
        if (note === null) return onRestored();
        setBusy(false);
        return setKept(note);
      }
      setError(WRONG_BACKUP_PASSWORD);
    } catch (e) {
      setFault(messageOf(e));
    }
    setBusy(false);
  };

  if (kept !== null) {
    return (
      <Screen scroll>
        <Header title="Your vault is restored" />
        <Notice tone="warn">{kept}</Notice>
        <Button label="Continue" onPress={onRestored} block />
      </Screen>
    );
  }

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
