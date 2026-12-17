import React, { useState } from 'react';
import { View } from 'react-native';
import { Button, Group, Header, Notice, Screen, Sheet, Text, space } from '@apps-hub/ui';
import HaloEngine, { type ImportPreview } from 'halo-engine';
import { backupError, previewLines } from './backup.ts';
import { BackButton } from './Stepper.tsx';
import type { SettingsSync } from './useSettings.ts';

type Result = { tone: 'ok' | 'danger'; text: string } | null;

// Only on the owner's tap, and only where they pick in the system file picker. Loading shows what will change first.
export default function BackupScreen({ sync, onBack }: { sync: SettingsSync; onBack: () => void }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);

  const save = async () => {
    setBusy(true);
    setResult(null);
    try {
      sync.flush();
      if (await HaloEngine.exportSettings()) setResult({ tone: 'ok', text: 'Saved. Keep the file somewhere safe to bring your settings to another phone.' });
    } catch (e) {
      setResult({ tone: 'danger', text: backupError(e, 'Halo could not save the file. Try again.') });
    } finally {
      setBusy(false);
    }
  };

  const load = async () => {
    setBusy(true);
    setResult(null);
    try {
      sync.flush();
      setPreview(await HaloEngine.pickImport());
    } catch (e) {
      setResult({ tone: 'danger', text: backupError(e, 'Halo could not read that file. Try again.') });
    } finally {
      setBusy(false);
    }
  };

  const cancel = () => {
    HaloEngine.cancelImport();
    setPreview(null);
  };

  const apply = async () => {
    const p = preview;
    setPreview(null);
    if (!p) return;
    setBusy(true);
    try {
      await HaloEngine.applyImport(p.token);
      sync.reload();
      setResult({ tone: 'ok', text: 'Settings loaded.' });
    } catch (e) {
      setResult({ tone: 'danger', text: backupError(e, 'Halo could not load the settings. Try again.') });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen scroll>
      <BackButton onPress={onBack} />
      <Header title="Settings file" subtitle="Save your lights, alerts, always-on screen and themes as a file, or load them from one." />
      <Group footer="The file holds your theme photos too. It never turns on the links to your other apps.">
        <View style={{ padding: space.md, gap: space.md }}>
          <Button label="Save to a file" block busy={busy} onPress={save} />
          <Button label="Load from a file" variant="secondary" block busy={busy} onPress={load} accessibilityHint="Shows what will change before anything changes" />
        </View>
      </Group>
      {result && <Notice tone={result.tone}>{result.text}</Notice>}
      <Sheet visible={preview !== null} onClose={cancel} title="Load these settings?" doneLabel="Apply" onDone={apply}>
        <View style={{ gap: space.sm }}>
          {previewLines(preview?.changes ?? []).map((line, i) => (
            <Text key={i}>{line}</Text>
          ))}
        </View>
      </Sheet>
    </Screen>
  );
}
