import React, { memo, useCallback, useMemo, useState } from 'react';
import { FlatList, RefreshControl, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Button,
  Dot,
  Group,
  Header,
  Notice,
  Pill,
  Row,
  Screen,
  Segmented,
  Sheet,
  Text,
  confirmAction,
  radius,
  space,
  useTheme,
  type Tone,
} from '@apps-hub/ui';
import type { ActivityEntry, FirewallApi, FirewallRuleKind, FirewallStatus } from 'open-tunnel-native';

import { formatBytes } from '../ui/format.ts';
import { activityRow } from './activity.ts';
import { FIREWALL_CONSENT_POINTS, LAN_COVERAGE_LINE, OWN_APP_RULE_LINE, privateDnsMessage } from './copy.ts';
import { budgetStatus, cycleDaysLeft, cycleEnd } from './data-cycle.ts';
import { ruleLocked, type AppUseRow, type DataPeriod } from './data-use.ts';
import { firewallView, type FirewallLabel } from './status.ts';
import { useCycleUse } from './use-cycle-use.ts';
import { ACTIVITY_LIMIT, useFirewall, type ActivityView } from './use-firewall.ts';

export interface FirewallScreenProps {
  api: FirewallApi;
  /** True while a server tunnel holds the VPN slot (`serverHoldsSlot(tunnel.state)`). */
  serverConnected: boolean;
  /** True once the owner confirmed the consent sheet; it shows on the first turn-on only. */
  consented: boolean;
  /** Called when the owner confirms the consent sheet, to remember it. */
  onConsent(): void;
  /** Billing day (1 to 31) and the optional cap for the mobile data budget; both are set in Settings. */
  cycleDay: number;
  capBytes: number | null;
}

const LABEL_TONE: Record<FirewallLabel, Tone> = { On: 'ok', Paused: 'warn', Off: 'neutral' };

const RULE_OPTIONS = [
  { key: 'allow', label: 'Allow' },
  { key: 'block_on_mobile', label: 'Block mobile', a11yLabel: 'Block on mobile data' },
  { key: 'block_always', label: 'Block always' },
] as const;

const RULE_PILL: Record<FirewallRuleKind, { label: string; tone: Tone }> = {
  allow: { label: 'Allowed', tone: 'neutral' },
  block_on_mobile: { label: 'Blocked on mobile', tone: 'warn' },
  block_always: { label: 'Blocked always', tone: 'danger' },
};

const FILTER_OPTIONS = [
  { key: 'all', label: 'All connections' },
  { key: 'blocked', label: 'Blocked only' },
] as const;

const PERIOD_OPTIONS = [
  { key: 'today', label: 'Today' },
  { key: 'month', label: 'This month' },
  { key: 'cycle', label: 'My cycle' },
] as const;

const PERIOD_NAME: Record<DataPeriod, string> = { today: 'today', month: 'this month', cycle: 'this billing cycle' };

const APPS_SHOWN = 25;

export function FirewallScreen({ api, serverConnected, consented, onConsent, cycleDay, capBytes }: FirewallScreenProps) {
  const [view, setView] = useState<ActivityView>({ blockedOnly: false });
  const [period, setPeriod] = useState<DataPeriod>('today');
  const [consentOpen, setConsentOpen] = useState(false);
  const fw = useFirewall(api, view, period, cycleDay);
  const { status, apps } = fw;
  const { c } = useTheme();
  const insets = useSafeAreaInsets();

  const names = useMemo(() => new Map((apps ?? []).map((app) => [app.uid, app.label])), [apps]);
  const showActivityFor = useCallback((uid: number) => setView((v) => ({ ...v, uid })), []);

  const confirmClearLog = () =>
    confirmAction({
      title: 'Clear the log?',
      message: 'This deletes every logged connection on this phone. It can\u2019t be undone.',
      confirmLabel: 'Clear log',
      onConfirm: () => void fw.clearLog(),
    });

  const confirmTurnOff = () =>
    confirmAction({
      title: 'Turn off the firewall?',
      message: 'Apps connect without your rules until you turn it on again. Your app rules are kept.',
      confirmLabel: 'Turn off',
      onConfirm: () => void fw.disable(),
    });

  const confirmConsent = () => {
    setConsentOpen(false);
    onConsent();
    void fw.enable();
  };

  const entries = fw.activity;
  const last = entries.length - 1;

  const header = (
    <View style={{ gap: space.xl, paddingBottom: entries.length > 0 ? space.md : 0 }}>
      <Header title="Firewall" subtitle="See which apps connect, and block the ones you choose." />

      {fw.readError !== null && (
        <Notice
          tone="danger"
          title="Couldn't read the firewall"
          action={<Button label="Try again" variant="secondary" size="sm" onPress={() => void fw.reload()} />}
        >
          {fw.readError}
        </Notice>
      )}
      {fw.actionError !== null && (
        <Notice
          tone="danger"
          title="Couldn't change the firewall"
          action={<Button label="Dismiss" variant="secondary" size="sm" onPress={fw.dismissActionError} />}
        >
          {fw.actionError}
        </Notice>
      )}

      {status === null ? (
        fw.readError === null && <Text tone="muted">Checking the firewall.</Text>
      ) : (
        <>
          <StatusGroup
            status={status}
            serverConnected={serverConnected}
            busy={fw.busy}
            onTurnOn={() => (consented ? void fw.enable() : setConsentOpen(true))}
            onRestart={() => void fw.enable()}
            onTurnOff={confirmTurnOff}
            onPause={() => void fw.setPaused(true)}
            onResume={() => void fw.setPaused(false)}
          />

          {status.privateDns.mode === 'strict' && (
            <Notice tone="neutral">
              {privateDnsMessage(status.privateDns.provider ?? 'your Private DNS provider')}
            </Notice>
          )}

          {!status.usageAccess && (
            <Notice
              tone="neutral"
              title="Data use is empty"
              action={
                <Button
                  label="Allow usage access"
                  variant="secondary"
                  size="sm"
                  disabled={fw.busy}
                  onPress={() => void fw.openUsageAccess()}
                />
              }
            >
              Android shares each app's data use only when you allow usage access, so the amounts stay empty until
              then. This is optional, and the firewall works without it.
            </Notice>
          )}

          {status.usageAccess && <BudgetGroup api={api} cycleDay={cycleDay} capBytes={capBytes} />}

          <AppsGroup
            apps={apps}
            error={fw.appsError}
            onRetry={fw.reloadApps}
            usageAccess={status.usageAccess}
            period={period}
            onPeriod={setPeriod}
            onSetRule={fw.setRule}
            onShowActivity={showActivityFor}
          />

          <Group title="Activity">
            <View style={{ padding: space.lg }}>
              <Segmented
                options={FILTER_OPTIONS}
                value={view.blockedOnly ? 'blocked' : 'all'}
                onChange={(key) => setView((v) => ({ ...v, blockedOnly: key === 'blocked' }))}
                accessibilityLabel="Activity filter"
              />
            </View>
            <Row
              title="Clear the log"
              subtitle="Deletes every logged connection on this phone."
              trailing={
                <Button
                  label="Clear log"
                  variant="secondary"
                  size="sm"
                  disabled={fw.busy}
                  onPress={confirmClearLog}
                />
              }
            />
            {view.uid !== undefined && (
              <Row
                title={`Only ${names.get(view.uid) ?? 'one app'}`}
                trailing={
                  <Button
                    label="Show all apps"
                    variant="secondary"
                    size="sm"
                    onPress={() => setView((v) => ({ blockedOnly: v.blockedOnly }))}
                  />
                }
              />
            )}
            {entries.length === 0 && (
              <Row
                title="No connections to show"
                subtitle={
                  status.enabled
                    ? 'Connections appear here as apps use the network.'
                    : 'Turn the firewall on to log connections.'
                }
              />
            )}
          </Group>
        </>
      )}
    </View>
  );

  const footer =
    status !== null ? (
      <Text variant="meta" tone="muted" style={{ paddingHorizontal: space.xs, paddingTop: space.sm }}>
        {`The latest ${ACTIVITY_LIMIT} connections, newest first.`}
      </Text>
    ) : null;

  const renderEntry = ({ item, index }: { item: ActivityEntry; index: number }) => {
    const row = activityRow(item, names.get(item.uid));
    const blocked = item.verdict === 'blocked';
    return (
      <View
        style={{
          backgroundColor: c.surface,
          borderColor: c.line,
          borderWidth: 1,
          borderTopWidth: index === 0 ? 1 : 0,
          borderBottomWidth: index === last ? 1 : 0,
          borderTopLeftRadius: index === 0 ? radius.group : 0,
          borderTopRightRadius: index === 0 ? radius.group : 0,
          borderBottomLeftRadius: index === last ? radius.group : 0,
          borderBottomRightRadius: index === last ? radius.group : 0,
          overflow: 'hidden',
        }}
      >
        {index > 0 && <View style={{ height: 1, backgroundColor: c.line, marginLeft: space.lg }} />}
        <Row
          title={row.title}
          subtitle={row.subtitle}
          trailing={<Pill label={blocked ? 'Blocked' : 'Allowed'} tone={blocked ? 'danger' : 'neutral'} />}
        />
      </View>
    );
  };

  return (
    <>
      <Screen>
        <FlatList
          data={status === null ? [] : entries}
          keyExtractor={(entry, index) => `${entry.timestampMs}-${index}`}
          renderItem={renderEntry}
          ListHeaderComponent={header}
          ListFooterComponent={footer}
          refreshControl={
            <RefreshControl
              refreshing={fw.refreshing}
              onRefresh={() => void fw.reload()}
              colors={[c.accent]}
              tintColor={c.accent}
              progressBackgroundColor={c.surface}
            />
          }
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            paddingTop: space.lg,
            paddingBottom: insets.bottom + space.xxxl,
            paddingHorizontal: space.lg,
          }}
          initialNumToRender={20}
          windowSize={7}
        />
      </Screen>

      <Sheet visible={consentOpen} onClose={() => setConsentOpen(false)} title="Before you turn the firewall on" doneLabel="Cancel">
        <Group title="What to know">
          {FIREWALL_CONSENT_POINTS.map((point) => (
            <Row key={point} title={<Text>{point}</Text>} />
          ))}
        </Group>
        <Notice tone="neutral">{LAN_COVERAGE_LINE}</Notice>
        <Text variant="meta" tone="muted">
          Next, Android asks you to allow a VPN connection. After that you can choose to allow usage access, which fills
          in each app's data use.
        </Text>
        <Button label="Turn on the firewall" block onPress={confirmConsent} />
      </Sheet>
    </>
  );
}

function StatusGroup({
  status,
  serverConnected,
  busy,
  onTurnOn,
  onRestart,
  onTurnOff,
  onPause,
  onResume,
}: {
  status: FirewallStatus;
  serverConnected: boolean;
  busy: boolean;
  onTurnOn(): void;
  onRestart(): void;
  onTurnOff(): void;
  onPause(): void;
  onResume(): void;
}) {
  const view = firewallView(status, serverConnected);
  const tone = LABEL_TONE[view.label];
  const startDisabled = busy || !view.canStart;
  return (
    <Group title="Status" footer={LAN_COVERAGE_LINE}>
      <Row
        title="Firewall"
        subtitle={view.detail ?? undefined}
        leading={<Dot tone={tone} />}
        trailing={<Pill label={view.label} tone={tone} />}
      />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md, padding: space.lg }}>
        {view.label === 'On' && <Button label="Pause" variant="secondary" disabled={busy} onPress={onPause} />}
        {view.label === 'Paused' && <Button label="Resume" disabled={startDisabled} onPress={onResume} />}
        {!status.enabled && <Button label="Turn on" disabled={startDisabled} onPress={onTurnOn} />}
        {status.enabled && view.label === 'Off' && (
          <Button label="Start again" disabled={startDisabled} onPress={onRestart} />
        )}
        {status.enabled && <Button label="Turn off" variant="danger" disabled={busy} onPress={onTurnOff} />}
      </View>
    </Group>
  );
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function BudgetGroup({ api, cycleDay, capBytes }: { api: FirewallApi; cycleDay: number; capBytes: number | null }) {
  const used = useCycleUse(api, cycleDay, true);
  if (used === null) return null;
  const now = new Date();
  const end = cycleEnd(now, cycleDay);
  const left = cycleDaysLeft(now, cycleDay);
  const budget = budgetStatus(used, capBytes);
  const resets = `Resets ${end.getDate()} ${MONTHS[end.getMonth()]}, ${left === 1 ? '1 day' : `${left} days`} left.`;
  const tone: Tone = budget.state === 'over' ? 'danger' : budget.state === 'warn' ? 'warn' : 'neutral';
  return (
    <>
      {budget.state === 'warn' && (
        <Notice tone="warn" title={`${budget.percent}% of your mobile data used`}>
          {`You've used ${formatBytes(budget.usedBytes)} of ${formatBytes(budget.capBytes ?? 0)} this cycle, ${formatBytes(budget.leftBytes ?? 0)} left. ${resets}`}
        </Notice>
      )}
      {budget.state === 'over' && (
        <Notice tone="danger" title="Mobile data cap reached">
          {`You've used ${formatBytes(budget.usedBytes)}, over your ${formatBytes(budget.capBytes ?? 0)} cap. ${resets}`}
        </Notice>
      )}
      <Group
        title="Mobile data budget"
        footer={
          capBytes === null
            ? 'Mobile data used by all apps since your billing day. Set a billing day and a cap in Settings. TunnelWall only tells you; it never blocks apps for this.'
            : `${resets} Counted while TunnelWall is open. It never blocks apps for this.`
        }
      >
        <Row
          title="Used this cycle"
          subtitle={capBytes === null ? undefined : `${budget.percent}% of ${formatBytes(capBytes)}`}
          trailing={<Pill label={formatBytes(budget.usedBytes)} tone={tone} />}
        />
        {budget.leftBytes !== null && <Row title="Left" trailing={<Pill label={formatBytes(budget.leftBytes)} tone={tone} />} />}
      </Group>
    </>
  );
}

const AppsGroup = memo(function AppsGroup({
  apps,
  error,
  onRetry,
  usageAccess,
  period,
  onPeriod,
  onSetRule,
  onShowActivity,
}: {
  apps: AppUseRow[] | null;
  error: string | null;
  onRetry(): void;
  usageAccess: boolean;
  period: DataPeriod;
  onPeriod(period: DataPeriod): void;
  onSetRule(uid: number, rule: FirewallRuleKind): void;
  onShowActivity(uid: number): void;
}) {
  const [openUid, setOpenUid] = useState<number | null>(null);
  const [showAll, setShowAll] = useState(false);

  const failure = error !== null && (
    <Notice
      tone="danger"
      title="Couldn't load apps"
      action={<Button label="Try again" variant="secondary" size="sm" onPress={onRetry} />}
    >
      {error}
    </Notice>
  );
  if (apps === null) {
    return (
      failure || (
        <Group title="Apps">
          <Row title="Loading apps" />
        </Group>
      )
    );
  }
  const shown = showAll ? apps : apps.slice(0, APPS_SHOWN);
  return (
    <>
      {failure}
      <Group
        title="Apps"
        footer={usageAccess ? `Data use for ${PERIOD_NAME[period]}, most mobile data first.` : undefined}
      >
        {usageAccess && (
          <View style={{ padding: space.lg }}>
            <Segmented
              options={PERIOD_OPTIONS}
              value={period}
              onChange={onPeriod}
              accessibilityLabel="Data use period"
            />
          </View>
        )}
        {shown.map((app) => {
          const pill = RULE_PILL[app.rule];
          const open = openUid === app.uid;
          return (
            <Row
              key={app.uid}
              title={app.label}
              subtitle={
                usageAccess ? `Wi-Fi ${formatBytes(app.wifiBytes)} · Mobile ${formatBytes(app.cellBytes)}` : app.pkg
              }
              mono={!usageAccess}
              trailing={<Pill label={pill.label} tone={pill.tone} />}
              onPress={() => setOpenUid(open ? null : app.uid)}
              accessibilityLabel={`${app.label}, ${pill.label}, ${open ? 'expanded' : 'collapsed'}`}
              accessibilityHint="Shows the rule for this app"
            >
              {open && (
                <View style={{ gap: space.md }}>
                  {ruleLocked(app) ? (
                    <Text tone="muted">{OWN_APP_RULE_LINE}</Text>
                  ) : (
                    <Segmented
                      options={RULE_OPTIONS}
                      value={app.rule}
                      onChange={(rule) => onSetRule(app.uid, rule)}
                      accessibilityLabel={`Rule for ${app.label}`}
                    />
                  )}
                  <Button
                    label="Show this app's activity"
                    variant="secondary"
                    size="sm"
                    onPress={() => onShowActivity(app.uid)}
                  />
                </View>
              )}
            </Row>
          );
        })}
        {apps.length > APPS_SHOWN && (
          <Row
            title={showAll ? 'Show fewer apps' : `Show all ${apps.length} apps`}
            onPress={() => setShowAll((all) => !all)}
          />
        )}
      </Group>
    </>
  );
});
