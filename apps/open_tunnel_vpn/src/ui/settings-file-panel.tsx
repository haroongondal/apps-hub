/**
 * B2 "Move to a new phone": export the settings to a sealed file and import one, inside the Settings sheet. Android only.
 * Every file goes through the system file picker on the owner's tap; nothing is saved, sent or scheduled by itself. An import
 * opens and checks the whole file first, shows what it would change, and writes nothing until Apply.
 */
import React, { useState } from 'react';
import { View } from 'react-native';
import { Button, Field, Group, Notice, Row, Segmented, Text, space, type Tone } from '@apps-hub/ui';

import { OPEN_TUNNEL_ERROR_CODES, OpenTunnelError, type AppRule, type BackupApi } from 'open-tunnel-native';
import type { TunnelSettings } from '../data/settings-store.ts';
import {
  buildExportJson,
  describePlan,
  describeResult,
  exportFileName,
  parseExportJson,
  passphraseProblem,
  planImport,
  type ImportPlan,
  type ImportResult,
} from '../backup/settings-file.ts';

export interface SettingsFilePanelProps {
  settings: TunnelSettings;
  backup: BackupApi;
  /** The firewall's app list (UID, package, rule); rejects where it cannot be read. */
  loadAppRules(): Promise<readonly AppRule[]>;
  /** Writes the plan (App owns the stores) and reloads the settings shown. */
  onApply(plan: ImportPlan, confirmKillSwitch: boolean): Promise<ImportResult>;
}

type Step =
  | { kind: 'idle' }
  | { kind: 'export' }
  | { kind: 'import-pass' }
  | { kind: 'import-review'; plan: ImportPlan };

const YES_NO = [
  { key: 'no', label: 'No' },
  { key: 'yes', label: 'Yes' },
] as const;

/** Plain words for a failure; native text never reaches the screen. */
export function fileErrorText(error: unknown, doing: 'export' | 'import'): string {
  const code = error instanceof OpenTunnelError ? error.code : (error as { code?: unknown } | null)?.code;
  if (code === OPEN_TUNNEL_ERROR_CODES.BACKUP_NEWER) return 'A newer TunnelWall made this file. Update TunnelWall from the Store, then import again.';
  if (code === OPEN_TUNNEL_ERROR_CODES.BACKUP_FORMAT) return "That isn't a TunnelWall settings file, or it is broken. Pick the file you exported.";
  if (code === OPEN_TUNNEL_ERROR_CODES.NO_CONTEXT) return `Open TunnelWall and tap ${doing === 'export' ? 'Export' : 'Import'} again.`;
  if (code === OPEN_TUNNEL_ERROR_CODES.NOT_SUPPORTED) return 'Export and import are on Android only.';
  return doing === 'export'
    ? "TunnelWall couldn't save the file. Try again and pick another place to save it."
    : "TunnelWall couldn't read that file. Pick it again.";
}

export function SettingsFilePanel({ settings, backup, loadAppRules, onApply }: SettingsFilePanelProps) {
  const [step, setStep] = useState<Step>({ kind: 'idle' });
  const [first, setFirst] = useState('');
  const [second, setSecond] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<{ tone: Tone; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmKillSwitch, setConfirmKillSwitch] = useState(false);

  // Typed passphrases live only in this panel's state and are dropped on every way out.
  const reset = (next: Step, message: { tone: Tone; text: string } | null = null) => {
    setFirst('');
    setSecond('');
    setError(null);
    setConfirmKillSwitch(false);
    setStep(next);
    setNote(message);
  };

  const saveExport = async () => {
    const problem = passphraseProblem(first, second);
    if (problem !== null) {
      setError(problem);
      return;
    }
    setBusy(true);
    try {
      // Without the app list (Android 9 and older, or a failed read) the file holds the settings and no firewall rules.
      const rules = await loadAppRules().catch(() => null);
      const outcome = await backup.saveSealed(buildExportJson(settings, rules, Date.now()), first, exportFileName(new Date()));
      reset(
        { kind: 'idle' },
        outcome === 'saved'
          ? {
              tone: 'ok',
              text:
                (rules === null ? 'Saved, without firewall rules: TunnelWall can\'t read the app list on this phone. ' : 'Saved. ') +
                'Keep the passphrase somewhere safe: without it nobody, TunnelWall included, can open the file.',
            }
          : { tone: 'neutral', text: 'Nothing was saved because no place was picked.' },
      );
    } catch (e: unknown) {
      setError(fileErrorText(e, 'export'));
    } finally {
      setBusy(false);
    }
  };

  const startImport = async () => {
    setBusy(true);
    setNote(null);
    try {
      const picked = await backup.pickSealed();
      if (picked === 'picked') reset({ kind: 'import-pass' });
    } catch (e: unknown) {
      setNote({ tone: 'warn', text: fileErrorText(e, 'import') });
    } finally {
      setBusy(false);
    }
  };

  const openImport = async () => {
    if (first.length === 0) {
      setError('Type the passphrase you chose when you exported.');
      return;
    }
    setBusy(true);
    try {
      const text = await backup.openSealed(first);
      if (text === null) {
        setError("That passphrase doesn't open this file, or the file was changed. Check it and try again.");
        return;
      }
      const parsed = parseExportJson(text);
      if (!parsed.ok) {
        reset(
          { kind: 'idle' },
          {
            tone: 'warn',
            text:
              parsed.reason === 'newer'
                ? 'A newer TunnelWall made this file. Update TunnelWall from the Store, then import again.'
                : "That file doesn't hold TunnelWall settings. Nothing was changed.",
          },
        );
        return;
      }
      const installed = await loadAppRules().catch(() => null);
      reset({ kind: 'import-review', plan: planImport(parsed.data, settings, installed) });
    } catch (e: unknown) {
      reset({ kind: 'idle' }, { tone: 'warn', text: fileErrorText(e, 'import') });
    } finally {
      setBusy(false);
    }
  };

  const cancelImport = () => {
    void backup.cancelSealed();
    reset({ kind: 'idle' }, { tone: 'neutral', text: 'Import cancelled. Nothing was changed.' });
  };

  const apply = async (plan: ImportPlan) => {
    setBusy(true);
    try {
      const result = await onApply(plan, confirmKillSwitch);
      reset({ kind: 'idle' }, { tone: result.rulesFailed > 0 ? 'warn' : 'ok', text: describeResult(result) });
    } catch {
      reset({ kind: 'idle' }, { tone: 'warn', text: "TunnelWall couldn't save everything. Check Settings and import again." });
    } finally {
      setBusy(false);
    }
  };

  const pad = { paddingHorizontal: space.lg, paddingVertical: space.md, gap: space.sm };

  return (
    <Group
      title="Move to a new phone"
      footer="You save and pick each file yourself; nothing is saved or sent by itself. The file holds the kill switch, the Trusted Wi-Fi, Shields and HomeNet switches, the apps outside the tunnel, the firewall's app rules and the mobile data budget. Not in it: VPN Gate relays and their history, the Wi-Fi names you trusted, and the firewall's on or off and its activity."
    >
      {step.kind === 'idle' && (
        <>
          <Row
            title="Export my settings"
            subtitle="Seals them with a passphrase you choose, then you pick where to save the file."
            onPress={() => reset({ kind: 'export' })}
            accessibilityHint="Asks for a passphrase twice"
          />
          <Row
            title="Import settings from a file"
            subtitle="Pick the file, type its passphrase, check what changes, then apply."
            onPress={busy ? undefined : () => void startImport()}
            accessibilityHint="Opens the file picker"
          />
          {note !== null && (
            <View style={pad}>
              <Notice tone={note.tone}>{note.text}</Notice>
            </View>
          )}
        </>
      )}

      {step.kind === 'export' && (
        <View style={pad}>
          <Text variant="meta" tone="muted">
            Use at least 12 characters. TunnelWall can't recover the passphrase, and the file is only as safe as it.
          </Text>
          <Field
            label="Passphrase"
            value={first}
            onChangeText={(value) => {
              setFirst(value);
              setError(null);
            }}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="off"
          />
          <Field
            label="Passphrase again"
            value={second}
            onChangeText={(value) => {
              setSecond(value);
              setError(null);
            }}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="off"
            error={error}
          />
          <Button label="Save the file" busy={busy} onPress={() => void saveExport()} />
          <Button label="Cancel" variant="ghost" disabled={busy} onPress={() => reset({ kind: 'idle' })} />
        </View>
      )}

      {step.kind === 'import-pass' && (
        <View style={pad}>
          <Field
            label="Passphrase of the file"
            value={first}
            onChangeText={(value) => {
              setFirst(value);
              setError(null);
            }}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="off"
            error={error}
          />
          <Text variant="meta" tone="muted">
            The whole file is checked before anything changes.
          </Text>
          <Button label="Open the file" busy={busy} onPress={() => void openImport()} />
          <Button label="Cancel" variant="ghost" disabled={busy} onPress={cancelImport} />
        </View>
      )}

      {step.kind === 'import-review' && (
        <>
          <View style={pad}>
            <Text variant="bodyStrong">Nothing has changed yet. Apply makes these changes:</Text>
            {describePlan(step.plan, settings).map((line) => (
              <Text key={line} variant="meta">
                {line}
              </Text>
            ))}
            <Text variant="meta" tone="muted">
              Apply never connects a VPN and never turns on the firewall.
            </Text>
          </View>
          {step.plan.killSwitchFromFile !== null && (
            <Row
              title={`Also turn the kill switch ${step.plan.killSwitchFromFile ? 'on' : 'off'}, as in the file?`}
              subtitle={`Block internet while the VPN is off is ${settings.killSwitchEnabled ? 'on' : 'off'} on this phone. It stays that way unless you choose Yes.`}
              trailing={
                <Segmented
                  options={YES_NO}
                  value={confirmKillSwitch ? 'yes' : 'no'}
                  onChange={(key) => setConfirmKillSwitch(key === 'yes')}
                  accessibilityLabel="Also change the kill switch as in the file"
                />
              }
            />
          )}
          <View style={pad}>
            <Button label="Apply" busy={busy} onPress={() => void apply(step.plan)} />
            <Button label="Cancel" variant="ghost" disabled={busy} onPress={cancelImport} />
          </View>
        </>
      )}
    </Group>
  );
}
