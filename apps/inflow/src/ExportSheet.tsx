import React, { useState } from 'react';
import { View } from 'react-native';
import { Button, Notice, Segmented, Sheet, Text, space } from '@apps-hub/ui';
import InflowCore, { type ExportRange } from 'inflow-core';
import { beginPermissionPrompt, endPermissionPrompt } from './lockGrace.ts';
import { EXPORT_FAILED, EXPORT_RANGES, EXPORT_WARNING, exportMessage } from './money.ts';

// P4: the owner picks a range, reads the warning, then saves through the system file picker. Nothing is shared or sent.
export function ExportSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const [range, setRange] = useState<ExportRange>('month');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    setDone(null);
    setError(null);
    onClose();
  };

  const save = async () => {
    setBusy(true);
    setDone(null);
    setError(null);
    beginPermissionPrompt(Date.now());
    try {
      setDone(exportMessage(await InflowCore.exportMoneyCsv(range)));
    } catch {
      setError(EXPORT_FAILED);
    } finally {
      endPermissionPrompt();
      setBusy(false);
    }
  };

  return (
    <Sheet visible={visible} onClose={close} title="Export money as CSV" doneLabel="Close">
      <View style={{ gap: space.md }}>
        <Segmented options={EXPORT_RANGES} value={range} onChange={setRange} accessibilityLabel="Range to export" />
        <Notice tone="warn">{EXPORT_WARNING}</Notice>
        <Text tone="muted">Each row has the date, amount, name, account (last four digits only), category and where it came from. No message text.</Text>
        {done !== null && <Notice tone="ok">{done}</Notice>}
        {error !== null && <Notice tone="danger">{error}</Notice>}
        <Button label="Choose where to save" busy={busy} disabled={busy} onPress={save} />
      </View>
    </Sheet>
  );
}
