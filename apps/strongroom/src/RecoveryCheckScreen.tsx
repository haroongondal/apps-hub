import React, { useState } from 'react';
import { View } from 'react-native';
import { Button, Dot, Group, Header, Notice, Row, Screen, Text, space } from '@apps-hub/ui';
import Vault, { type SyncStatus } from 'strongroom-vault';
import { isLocked, messageOf } from './call.ts';
import { BackButton, SecretField } from './parts.tsx';
import { checkLines, hasServerCopy, proveResult, serverCopyResult, type CheckResult } from './recovery-check.ts';
import { useEmailRecovery } from './useEmailRecovery.ts';

interface Props {
  onBack: () => void;
  onLocked: () => void;
}

function readSync(): SyncStatus | null {
  try {
    return Vault.syncStatus();
  } catch {
    return null;
  }
}

function Result({ r }: { r: CheckResult }) {
  return (
    <Notice tone={r.tone} title={r.title}>
      {r.lines.join('\n')}
    </Notice>
  );
}

// "Can I get back in?": reads only. Nothing here uploads, merges or changes the vault, its keys or its settings.
export function RecoveryCheckScreen({ onBack, onLocked }: Props) {
  const { status: email, now } = useEmailRecovery();
  const [sync] = useState(readSync);
  const [server, setServer] = useState<CheckResult | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [key, setKey] = useState('');
  const [proved, setProved] = useState<CheckResult | null>(null);
  const [keyError, setKeyError] = useState<string | null>(null);
  const [proving, setProving] = useState(false);

  const checkServer = async () => {
    setChecking(true);
    setServer(null);
    setServerError(null);
    try {
      setServer(serverCopyResult(await Vault.checkServerCopy()));
    } catch (e) {
      if (isLocked(e)) return onLocked();
      setServerError(messageOf(e));
    }
    setChecking(false);
  };

  // The typed key is cleared once checked, so it stays on screen no longer than it has to.
  const prove = async () => {
    setProving(true);
    setProved(null);
    setKeyError(null);
    try {
      setProved(proveResult(await Vault.proveRecoveryKey(key)));
      setKey('');
    } catch (e) {
      if (isLocked(e)) return onLocked();
      setKeyError(messageOf(e));
    }
    setProving(false);
  };

  return (
    <Screen scroll>
      <BackButton onPress={onBack} />
      <Header title="Can I get back in?" subtitle="Checks whether you could open your vault on a new phone. Nothing here changes anything." />
      {sync === null ? (
        <Notice tone="warn">Couldn't read the sync status. Go back and open this screen again.</Notice>
      ) : (
        <Group>
          {checkLines(sync, email, now).map((l) => (
            <Row key={l.key} leading={<Dot tone={l.tone} />} title={l.title} subtitle={l.subtitle} />
          ))}
        </Group>
      )}
      {sync !== null && hasServerCopy(sync) && (
        <Group title="Server copy" footer="Downloads the copy on your vault server and opens it on this phone only. Nothing is uploaded or merged.">
          <View style={{ padding: space.md }}>
            <Button label="Check the server copy" variant="secondary" onPress={checkServer} busy={checking} block />
          </View>
        </Group>
      )}
      {sync !== null && !hasServerCopy(sync) && <Text tone="muted">There's no server copy to check until sync is on and signed in.</Text>}
      {server && <Result r={server} />}
      {serverError && <Notice tone="danger">{serverError}</Notice>}
      <Group title="Prove my recovery key" footer="Strongroom checks the key on this phone. It isn't sent anywhere or saved, and nothing changes.">
        <View style={{ padding: space.md, gap: space.md }}>
          <SecretField label="Recovery key" value={key} onChangeText={setKey} onSubmitEditing={prove} error={keyError} mono />
          <Button label="Check this key" onPress={prove} busy={proving} disabled={key.trim() === ''} block />
        </View>
      </Group>
      {proved && <Result r={proved} />}
    </Screen>
  );
}
