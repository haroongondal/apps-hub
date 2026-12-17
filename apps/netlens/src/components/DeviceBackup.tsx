import React, { useRef, useState } from 'react';
import { Platform, View } from 'react-native';
import { Button, Group, Notice, Text, space } from '@apps-hub/ui';
import {
  BACKUP_WARNING,
  backupFileName,
  buildDeviceBackup,
  importSummary,
  newBackupSalt,
  parseDeviceBackup,
  planImport,
  serializeDeviceBackup,
  type ImportPlan,
  type StoredDevice,
} from '@apps-hub/core';
import { createDeviceFileBinding } from 'netlens-core';

import { useNetworkScan } from '../scan/ScanProvider';

type Say = { tone: 'ok' | 'warn' | 'danger'; text: string } | null;

// Names, tags and trusted flags only, through the system file picker on a tap; the file is plain text and says so first.
export function DeviceBackup() {
  const { store, applyImported } = useNetworkScan();
  const files = useRef(createDeviceFileBinding()).current;
  const [busy, setBusy] = useState(false);
  const [say, setSay] = useState<Say>(null);
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  if (Platform.OS !== 'android') return null;

  const devicesOf = async (): Promise<Record<string, StoredDevice[]>> => {
    const out: Record<string, StoredDevice[]> = {};
    for (const n of await store!.listNetworks()) out[n.networkId] = await store!.listDevices(n.networkId);
    return out;
  };

  const exportNow = async (): Promise<void> => {
    if (!store) return;
    setBusy(true);
    setSay(null);
    setPlan(null);
    try {
      const now = Date.now();
      const networks = await store.listNetworks();
      const text = serializeDeviceBackup(buildDeviceBackup(networks, await devicesOf(), now, newBackupSalt()));
      const result = await files.saveTextFile(backupFileName(now), text);
      if (result.outcome === 'saved') setSay({ tone: 'ok', text: 'Saved. Keep the file somewhere private.' });
      else if (result.outcome === 'failed') setSay({ tone: 'danger', text: "HomeNet couldn't save the file. Try again, or pick another folder." });
    } catch {
      setSay({ tone: 'danger', text: "HomeNet couldn't read your saved devices. Try again." });
    }
    setBusy(false);
  };

  const pickNow = async (): Promise<void> => {
    if (!store) return;
    setBusy(true);
    setSay(null);
    setPlan(null);
    try {
      const picked = await files.pickTextFile();
      if (picked.outcome === 'picked' && picked.text !== null) {
        const parsed = parseDeviceBackup(picked.text);
        if (!parsed.ok) setSay({ tone: 'warn', text: parsed.message });
        else {
          const next = planImport(parsed.backup, await devicesOf());
          setPlan(next);
          setSay({ tone: next.changed > 0 ? 'ok' : 'warn', text: importSummary(next) });
        }
      } else if (picked.outcome === 'failed') {
        setSay({ tone: 'danger', text: "HomeNet couldn't read that file. Pick it again." });
      }
    } catch {
      setSay({ tone: 'danger', text: "HomeNet couldn't read your saved devices. Try again." });
    }
    setBusy(false);
  };

  const merge = async (): Promise<void> => {
    if (!plan || plan.changed === 0) return;
    setBusy(true);
    const done = await applyImported(plan.updates);
    setSay(done ? { tone: 'ok', text: `Done. ${plan.changed} devices updated.` } : { tone: 'danger', text: "HomeNet couldn't save the imported names. Try again." });
    setPlan(null);
    setBusy(false);
  };

  return (
    <Group title="Move to a new phone" footer="Only the names, tags and trusted flags you set, with each device's hardware address. Never the guest Wi-Fi password, your router's ID or scan results.">
      <View style={{ gap: space.sm, padding: space.md }}>
        <Text variant="meta" tone="muted">
          {BACKUP_WARNING}
        </Text>
        <Button label="Export my devices" variant="secondary" block busy={busy} disabled={store === null || busy} onPress={() => void exportNow()} accessibilityHint="Saves a file where you choose" />
        <Button label="Import my devices" variant="secondary" block disabled={store === null || busy} onPress={() => void pickNow()} accessibilityHint="Reads a file you choose and shows what would change" />
        {say ? <Notice tone={say.tone}>{say.text}</Notice> : null}
        {plan && plan.changed > 0 ? (
          <Button label={`Add to ${plan.changed} devices`} block busy={busy} disabled={busy} onPress={() => void merge()} />
        ) : null}
      </View>
    </Group>
  );
}
