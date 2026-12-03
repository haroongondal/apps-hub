/**
 * Settings sheet (phase-4 plan §6). The kill switch is the engine's
 * in-app packet blocking plus the system deep link — the Android-only
 * packet-bypass API is never referenced. On iOS the same preference is the
 * module's on-demand CONNECT posture. The disallowed-apps picker lists the installed
 * apps the firewall already reads; the stored value is still the package name.
 * Typing a package name stays as the fallback when the list cannot load. Android only.
 */
import React, { useEffect, useState } from 'react';
import { Platform, View } from 'react-native';
import {
  Button,
  Field,
  Group,
  Notice,
  Row,
  Segmented,
  Sheet,
  Text,
  space,
} from '@apps-hub/ui';

import type { AppRule, BackupApi, KillSwitchStatus, NetworkInfo } from 'open-tunnel-native';
import type { ImportPlan, ImportResult } from '../backup/settings-file.ts';
import type { TunnelSettings } from '../data/settings-store.ts';
import { capToBytes, capToField, parseCapAmount, parseCycleDay, type CapUnit } from '../firewall/data-cycle.ts';
import { OWN_PACKAGE } from '../tunnel/own-package.ts';
import { filterPickable, labelFor, pickableApps, type PickableApp } from './app-picker.ts';
import { SettingsFilePanel } from './settings-file-panel.tsx';
import { lockdownHint } from '../tunnel/kill-switch.ts';
import { describeNetwork, isTrusted, ssidLabel, trustNetwork } from '../tunnel/trusted-wifi.ts';

export interface SettingsSheetProps {
  visible: boolean;
  onClose(): void;
  settings: TunnelSettings;
  killSwitch: KillSwitchStatus;
  /** The phone's own network while Trusted Wi-Fi watches it; null otherwise. */
  network: NetworkInfo | null;
  /** HomeNet says this Wi-Fi is the owner's home (homeTrusted); false whenever the switch is off. */
  homeTrusted: boolean;
  homeTrustNote: string | null;
  onChangeHomeTrust(enabled: boolean): void;
  trustedWifiError: string | null;
  shieldsError: string | null;
  onChangeShields(enabled: boolean): void;
  onChangeTrustedWifi(enabled: boolean): void;
  onTrustNetwork(): void;
  onForgetNetwork(ssid: string): void;
  onChangeKillSwitch(enabled: boolean): void;
  onAddDisallowedApp(packageName: string): void;
  onRemoveDisallowedApp(packageName: string): void;
  /** Saves the billing day and the cap in bytes (null for no cap). */
  onChangeDataBudget(cycleDay: number, capBytes: number | null): void;
  /** Installed apps for the picker (the firewall's app list); rejects where it cannot be read. */
  loadInstalledApps(): Promise<readonly PickableApp[]>;
  onOpenSystemSettings(): void;
  /** B2: the sealed settings file (Android only). */
  backup: BackupApi;
  /** The firewall's app list with UIDs and rules, for the export and for matching an import. */
  loadAppRules(): Promise<readonly AppRule[]>;
  onApplyImport(plan: ImportPlan, confirmKillSwitch: boolean): Promise<ImportResult>;
}

const KILL_SWITCH_OPTIONS = [
  { key: 'on', label: 'On' },
  { key: 'off', label: 'Off' },
] as const;

const CAP_UNIT_OPTIONS = [
  { key: 'MB', label: 'MB' },
  { key: 'GB', label: 'GB' },
] as const;

function killSwitchDetail(platform: string): string {
  if (platform === 'ios') {
    return 'iPhone reconnects the VPN by itself and keeps traffic inside it while this is on.';
  }
  return 'If the VPN drops, TunnelWall blocks internet until a relay connects or you stop blocking.';
}

export function SettingsSheet({
  visible,
  onClose,
  settings,
  killSwitch,
  network,
  homeTrusted,
  homeTrustNote,
  onChangeHomeTrust,
  trustedWifiError,
  shieldsError,
  onChangeShields,
  onChangeTrustedWifi,
  onTrustNetwork,
  onForgetNetwork,
  onChangeKillSwitch,
  onAddDisallowedApp,
  onRemoveDisallowedApp,
  onChangeDataBudget,
  loadInstalledApps,
  onOpenSystemSettings,
  backup,
  loadAppRules,
  onApplyImport,
}: SettingsSheetProps) {
  const [draftApp, setDraftApp] = useState('');
  const [draftError, setDraftError] = useState<string | null>(null);
  const [installed, setInstalled] = useState<PickableApp[] | null>(null);
  const [listFailed, setListFailed] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (!visible || Platform.OS !== 'android' || installed !== null) return;
    let cancelled = false;
    loadInstalledApps().then(
      (rows) => {
        if (!cancelled) {
          setInstalled(pickableApps(rows, OWN_PACKAGE));
          setListFailed(false);
        }
      },
      () => {
        if (!cancelled) setListFailed(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [visible, installed, loadInstalledApps]);

  const addApp = () => {
    const packageName = draftApp.trim();
    if (packageName.length === 0) {
      setDraftError('Enter a package name first.');
      return;
    }
    if (/\s/.test(packageName)) {
      setDraftError('Package names contain no spaces, for example org.mozilla.firefox.');
      return;
    }
    if (settings.disallowedApps.includes(packageName)) {
      setDraftError('That package is already in the list.');
      return;
    }
    setDraftError(null);
    setDraftApp('');
    onAddDisallowedApp(packageName);
  };

  const initialCap = capToField(settings.dataCapBytes);
  const [dayText, setDayText] = useState(String(settings.dataCycleDay));
  const [capText, setCapText] = useState(initialCap.amount);
  const [capUnit, setCapUnit] = useState<CapUnit>(initialCap.unit);
  const [budgetError, setBudgetError] = useState<string | null>(null);
  const [budgetSaved, setBudgetSaved] = useState(false);

  const saveBudget = () => {
    const day = parseCycleDay(dayText);
    if (day === null) {
      setBudgetError('Enter a billing day from 1 to 31.');
      return;
    }
    const amount = capText.trim() === '' ? null : parseCapAmount(capText);
    if (capText.trim() !== '' && amount === null) {
      setBudgetError('Enter the cap as a number above 0, or leave it empty for no cap.');
      return;
    }
    const bytes = amount === null ? null : capToBytes(amount, capUnit);
    if (amount !== null && bytes === null) {
      setBudgetError('That cap is too large.');
      return;
    }
    setBudgetError(null);
    setBudgetSaved(true);
    onChangeDataBudget(day, bytes);
  };

  return (
    <Sheet visible={visible} onClose={onClose} title="Settings">
      <Group
        title="When the VPN drops"
        footer="Applies on the next connect. Changing it does not alter a running connection."
      >
        <Row
          title="Block internet while the VPN is off"
          subtitle={killSwitchDetail(Platform.OS)}
          trailing={
            <Segmented
              options={KILL_SWITCH_OPTIONS}
              value={settings.killSwitchEnabled ? 'on' : 'off'}
              onChange={(key) => onChangeKillSwitch(key === 'on')}
              accessibilityLabel="Block internet while the VPN is off"
            />
          }
        />
        {Platform.OS === 'android' ? (
          <Row
            {...lockdownHint(killSwitch)}
            onPress={onOpenSystemSettings}
            accessibilityHint="Opens Android's VPN settings"
          />
        ) : (
          <Row
            title="VPN settings"
            subtitle="Opens the settings for TunnelWall"
            onPress={onOpenSystemSettings}
            accessibilityHint="Opens the system settings"
          />
        )}
      </Group>

      {Platform.OS === 'android' && (
        <Group
          title="Shields"
          footer="Off unless you turn it on. When on, TunnelWall connects by itself on networks you don't trust, and Halo shows a red pulse while you're on one. It watches only while TunnelWall is open or connected. Halo learns only whether the network is trusted, never its name."
        >
          {Number(Platform.Version) < 31 ? (
            <Row title="Shields" subtitle="Needs Android 12 or newer." />
          ) : (
            <Row
              title="Shields"
              subtitle="Warn me and protect me on networks I don't trust."
              trailing={
                <Segmented
                  options={KILL_SWITCH_OPTIONS}
                  value={settings.shieldsEnabled ? 'on' : 'off'}
                  onChange={(key) => onChangeShields(key === 'on')}
                  accessibilityLabel="Shields: warn me and protect me on networks I don't trust"
                />
              }
            />
          )}
          {shieldsError !== null && (
            <View style={{ paddingHorizontal: space.lg, paddingBottom: space.md }}>
              <Notice tone="warn">{shieldsError}</Notice>
            </View>
          )}
        </Group>
      )}

      {Platform.OS === 'android' && (
        <Group
          title="Trusted Wi-Fi"
          footer="Off unless you turn it on. When on, TunnelWall connects to the best relay by itself on any network that is not a trusted Wi-Fi, while TunnelWall is open or connected. Wi-Fi names stay on this phone."
        >
          {Number(Platform.Version) < 31 ? (
            <Row title="Connect on other networks" subtitle="Needs Android 12 or newer." />
          ) : (
            <Row
              title="Connect on other networks"
              subtitle="Turning this on asks for precise location: Android shows the Wi-Fi name only to apps that have it."
              trailing={
                <Segmented
                  options={KILL_SWITCH_OPTIONS}
                  value={settings.trustedWifiEnabled ? 'on' : 'off'}
                  onChange={(key) => onChangeTrustedWifi(key === 'on')}
                  accessibilityLabel="Connect on networks that are not trusted"
                />
              }
            />
          )}
          {trustedWifiError !== null && (
            <View style={{ paddingHorizontal: space.lg, paddingBottom: space.md }}>
              <Notice tone="warn">{trustedWifiError}</Notice>
            </View>
          )}
          {Number(Platform.Version) >= 31 && (
            <Row
              title="Trust my home Wi-Fi as HomeNet sees it"
              subtitle="Off unless you turn it on. HomeNet tells TunnelWall only whether this phone is on your home Wi-Fi, matched by your router, so it works without location. Needs HomeNet's own switch too."
              trailing={
                <Segmented
                  options={KILL_SWITCH_OPTIONS}
                  value={settings.homeTrustEnabled ? 'on' : 'off'}
                  onChange={(key) => onChangeHomeTrust(key === 'on')}
                  accessibilityLabel="Trust my home Wi-Fi as HomeNet sees it"
                />
              }
            />
          )}
          {homeTrustNote !== null && (
            <View style={{ paddingHorizontal: space.lg, paddingBottom: space.md }}>
              <Notice tone="warn">{homeTrustNote}</Notice>
            </View>
          )}
          {(settings.trustedWifiEnabled || settings.shieldsEnabled) && (
            <Row
              title="This network"
              subtitle={describeNetwork(network, settings.trustedNetworks, homeTrusted)}
              trailing={
                network !== null &&
                !isTrusted(network, settings.trustedNetworks) &&
                trustNetwork(network, settings.trustedNetworks) !== null ? (
                  <Button label="Trust" variant="secondary" size="sm" onPress={onTrustNetwork} />
                ) : undefined
              }
            />
          )}
          {settings.trustedNetworks.map((entry) => (
            <Row
              key={entry.ssid}
              title={ssidLabel(entry.ssid)}
              subtitle={entry.bssids.length === 1 ? 'Trusted on 1 access point' : `Trusted on ${entry.bssids.length} access points`}
              trailing={<Button label="Forget" variant="danger" size="sm" onPress={() => onForgetNetwork(entry.ssid)} />}
            />
          ))}
        </Group>
      )}

      {Platform.OS === 'android' && (
        <Group
          title="Apps outside the tunnel"
          footer="These apps bypass the tunnel, for example an updater that must not route through a relay. Applies on the next connect."
        >
          {listFailed || installed === null ? (
            <View style={{ paddingHorizontal: space.lg, paddingTop: space.md, gap: space.sm }}>
              {listFailed && (
                <Text variant="meta" tone="muted">
                  The app list can't be read on this phone, so type a package name instead.
                </Text>
              )}
              {listFailed && (
                <Field
                  label="Package name"
                  placeholder="org.mozilla.firefox"
                  value={draftApp}
                  onChangeText={(value) => {
                    setDraftApp(value);
                    setDraftError(null);
                  }}
                  onSubmitEditing={addApp}
                  autoCapitalize="none"
                  autoCorrect={false}
                  error={draftError}
                />
              )}
              {listFailed ? (
                <Button label="Add" variant="secondary" size="sm" onPress={addApp} />
              ) : (
                <Text variant="meta" tone="muted">
                  Loading apps.
                </Text>
              )}
            </View>
          ) : (
            <>
              <View style={{ paddingHorizontal: space.lg, paddingTop: space.md, gap: space.sm }}>
                <Button
                  label={pickerOpen ? 'Close the app list' : 'Choose an app'}
                  variant="secondary"
                  size="sm"
                  onPress={() => {
                    setPickerOpen((open) => !open);
                    setQuery('');
                  }}
                />
                {pickerOpen && (
                  <Field
                    label="Search apps"
                    placeholder="Name or package"
                    value={query}
                    onChangeText={setQuery}
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                )}
              </View>
              {pickerOpen &&
                filterPickable(installed, query, settings.disallowedApps).map((app) => (
                  <Row
                    key={app.pkg}
                    title={app.label}
                    subtitle={app.label === app.pkg ? undefined : app.pkg}
                    onPress={() => {
                      onAddDisallowedApp(app.pkg);
                      setQuery('');
                    }}
                    accessibilityLabel={`Keep ${app.label} outside the tunnel`}
                    accessibilityHint="Adds this app to the list"
                  />
                ))}
              {pickerOpen && filterPickable(installed, query, settings.disallowedApps).length === 0 && (
                <Row title="No matching apps" />
              )}
            </>
          )}
          {settings.disallowedApps.map((app) => (
            <Row
              key={app}
              title={installed !== null ? (labelFor(installed, app) ?? app) : app}
              subtitle={installed !== null && labelFor(installed, app) !== null ? app : undefined}
              mono={installed === null || labelFor(installed, app) === null}
              trailing={
                <Button label="Remove" variant="danger" size="sm" onPress={() => onRemoveDisallowedApp(app)} />
              }
            />
          ))}
        </Group>
      )}

      {Platform.OS === 'android' && (
        <Group
          title="Mobile data budget"
          footer="Used and left show on the Firewall tab, with a notice at 80% and at 100% while TunnelWall is open. Apps are never blocked for this. A billing day a month does not have counts as that month's last day. The amounts stay on this phone."
        >
          <View style={{ paddingHorizontal: space.lg, paddingTop: space.md, gap: space.sm }}>
            <Field
              label="Billing day of the month"
              placeholder="1"
              value={dayText}
              onChangeText={(value) => {
                setDayText(value);
                setBudgetError(null);
                setBudgetSaved(false);
              }}
              keyboardType="number-pad"
              maxLength={2}
            />
            <Field
              label="Cap per cycle (optional)"
              placeholder="No cap"
              value={capText}
              onChangeText={(value) => {
                setCapText(value);
                setBudgetError(null);
                setBudgetSaved(false);
              }}
              keyboardType="decimal-pad"
              error={budgetError}
            />
            <Segmented
              options={CAP_UNIT_OPTIONS}
              value={capUnit}
              onChange={(unit) => {
                setCapUnit(unit);
                setBudgetSaved(false);
              }}
              accessibilityLabel="Cap unit"
            />
            <Button label={budgetSaved ? 'Saved' : 'Save'} variant="secondary" size="sm" disabled={budgetSaved} onPress={saveBudget} />
          </View>
        </Group>
      )}

      {Platform.OS === 'android' && (
        <SettingsFilePanel settings={settings} backup={backup} loadAppRules={loadAppRules} onApply={onApplyImport} />
      )}

      <Group title="Privacy">
        <Row
          title="My data lives only on this phone"
          subtitle="No accounts, no analytics, and the server cache dies with the app. Settings leave it only in a sealed file you export yourself."
        />
        <Row
          title="Free relays are not anonymous"
          subtitle="Relay operators can see the sites you visit, and VPN Gate operator terms apply. Use HTTPS sites."
        />
      </Group>

      <Notice tone="neutral" title="Open source">
        TunnelWall is free software under the GPLv2. Source:
        github.com/haroongondal/apps-hub
      </Notice>
      <Text variant="caption" tone="faint">
        The address check contacts checkip.amazonaws.com only when you tap check.
      </Text>
    </Sheet>
  );
}
