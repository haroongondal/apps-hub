/**
 * DiagnosticsScreen — FR-3 / AC-4 (Phase 4). Runs the Phase 2 engine stack:
 * PingEngine over the three SPEC §5 hops + DnsBenchmark, then renders the
 * per-hop groups (RTT / jitter / loss) and the plain-English verdict.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Linking, Platform, Share, View } from 'react-native';
import {
  Button,
  Empty,
  Group,
  Header,
  Notice,
  Pill,
  Progress,
  Readout,
  Row,
  Screen,
  Text,
  space,
} from '@apps-hub/ui';

import {
  CONNECTION_LOG_KEEP,
  CONNECTION_LOG_SHOW,
  DEFAULT_DIAGNOSTIC_THRESHOLDS,
  DnsBenchmark,
  MAX_SWEEP_PREFIX,
  VERDICT_LABEL,
  buildProviderSummary,
  formatRunTime,
  hashNetworkId,
  usualBefore,
  usualText,
  type ConnectionRun,
  PingEngine,
  diagnose,
  isDnsSlow,
  isGatewayDegraded,
  isWanDegraded,
  summarizeWan,
  type DnsBenchmarkResult,
  type HopMetrics,
  type PingHopName,
  type PingReport,
} from '@apps-hub/core';
import { createNetLensNativeBinding } from 'netlens-core';

import { DeputyRestartCard } from '../components/DeputyRestartCard';
import { LinkWatchCard } from '../components/LinkWatchCard';
import { useNetworkScan } from '../scan/ScanProvider';

type Phase = 'idle' | 'running' | 'done' | 'error';

interface RunOutput {
  report: PingReport;
  dns: DnsBenchmarkResult;
}

const HOP_NAMES: Record<PingHopName, string> = {
  gateway: 'Router',
  wan_cloudflare: 'Cloudflare',
  wan_google: 'Google',
};

function fmt(value: number | null): string {
  return value === null ? '—' : value.toFixed(1);
}

function unreachable(metrics: { avgRttMs: number | null; packetLossPct: number }): boolean {
  return metrics.avgRttMs === null && metrics.packetLossPct >= 100;
}

function StatusPill({ dead, slow }: { dead: boolean; slow: boolean }) {
  if (dead) return <Pill label="No reply" tone="danger" />;
  if (slow) return <Pill label="Slow" tone="warn" />;
  return <Pill label="Good" tone="ok" />;
}

function Readouts({ children }: { children: React.ReactNode }) {
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xl }}>{children}</View>;
}

// onRestartRouter opens the Router tab at the Deputy card (Android only; Deputy has no iOS build).
export default function DiagnosticsScreen({ onRestartRouter }: { onRestartRouter?: () => void } = {}) {
  const bindingProxy = useRef(createNetLensNativeBinding()).current;
  const [phase, setPhase] = useState<Phase>('idle');
  const [output, setOutput] = useState<RunOutput | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const { store } = useNetworkScan();
  const [log, setLog] = useState<ConnectionRun[]>([]);
  const [shareNote, setShareNote] = useState<string | null>(null);
  const [probes, setProbes] = useState<{ done: number; total: number } | null>(null);

  const loadLog = useCallback(async (): Promise<void> => {
    if (!store) return;
    try {
      setLog(await store.listConnectionRuns(CONNECTION_LOG_KEEP));
    } catch {
      setLog([]);
    }
  }, [store]);

  useEffect(() => {
    void loadLog();
  }, [loadLog]);

  const runDiagnostics = useCallback(async (): Promise<void> => {
    if (phase === 'running') return;
    setPhase('running');
    setNote(null);
    setOutput(null);
    setProbes(null);
    try {
      const ping = new PingEngine(bindingProxy);
      const dns = new DnsBenchmark(bindingProxy);
      // SPEC §5: the three bursts run side by side, with DNS beside them.
      const [report, dnsResult] = await Promise.all([
        ping.pingAll({ onProbe: (done, total) => setProbes({ done, total }) }),
        dns.benchmark().catch((): DnsBenchmarkResult => ({
          hostname: 'example.com',
          resolveMs: null,
          addresses: [],
          success: false,
          attemptCount: 3,
          attemptDurationsMs: [],
        })),
      ]);
      setOutput({ report, dns: dnsResult });
      setPhase('done');
      // Save the run on this phone only; a failed save never hides the result.
      if (store) {
        try {
          const iface = await bindingProxy.detectInterface();
          const wanHopMetrics = report.hops.filter((hop) => hop.hop !== 'gateway').map((hop) => hop.metrics);
          const gw = report.gateway?.metrics ?? null;
          const wanSummary = summarizeWan(wanHopMetrics);
          const run: ConnectionRun = {
            id: null,
            at: Date.now(),
            networkId: iface === null ? 'net_unknown' : hashNetworkId(iface.gatewayIp ?? iface.localIp, MAX_SWEEP_PREFIX),
            gatewayMs: gw?.avgRttMs ?? null,
            gatewayJitterMs: gw?.jitterMs ?? null,
            gatewayLossPct: gw?.packetLossPct ?? null,
            wanMs: wanSummary.avgRttMs,
            wanLossPct: wanHopMetrics.length === 0 ? null : wanSummary.packetLossPct,
            dnsMs: dnsResult.resolveMs,
            verdict: diagnose({ gateway: gw, wan: wanHopMetrics, dnsResolveMs: dnsResult.resolveMs }).verdict,
          };
          await store.appendConnectionRun(run, CONNECTION_LOG_KEEP);
          await loadLog();
        } catch {
          // The log is a convenience; the result on screen stands.
        }
      }
    } catch (error: unknown) {
      setNote(error instanceof Error ? error.message : String(error));
      setPhase('error');
    }
  }, [bindingProxy, loadLog, phase, store]);

  const gateway: HopMetrics | null = output?.report.gateway?.metrics ?? null;
  const wanResults = useMemo(
    () => (output ? output.report.hops.filter((hop) => hop.hop !== 'gateway') : []),
    [output],
  );
  const wanHops = useMemo(() => wanResults.map((hop) => hop.metrics), [wanResults]);
  const wan = summarizeWan(wanHops);
  const dnsMs = output?.dns.resolveMs ?? null;
  const verdict =
    output !== null
      ? diagnose({ gateway, wan: wanHops, dnsResolveMs: dnsMs })
      : null;

  const running = phase === 'running';

  const copySummary = useCallback(async (): Promise<void> => {
    const text = buildProviderSummary(log);
    if (text === null) return;
    setShareNote(null);
    try {
      await Share.share({ message: text, title: 'Connection checks' });
    } catch {
      setShareNote("The share sheet didn't open. Try again.");
    }
  }, [log]);

  const shownLog = log.slice(0, CONNECTION_LOG_SHOW);

  useEffect(() => {
    if (verdict !== null) AccessibilityInfo.announceForAccessibility(verdict.title);
  }, [verdict?.title]);

  return (
    <Screen scroll>
      <Header
        title="Diagnostics"
        subtitle="Find out whether a slow connection comes from your Wi-Fi, your internet provider or DNS."
      />

      <View style={{ gap: space.md }}>
        <Button
          label={running ? 'Measuring' : output !== null ? 'Run again' : 'Run diagnostics'}
          block
          busy={running}
          onPress={runDiagnostics}
          accessibilityHint="Measures your router, the internet path and DNS"
        />
        {running ? (
          <View style={{ gap: space.sm }}>
            <Progress value={probes === null ? null : probes.done / probes.total} />
            <Text variant="meta" tone="muted">
              {probes === null ? 'Measuring your router, the internet and DNS' : `Measuring your router, the internet and DNS: ${probes.done} of ${probes.total} probes done`}
            </Text>
          </View>
        ) : null}
      </View>

      {note !== null ? (
        <Notice tone="danger" title="Diagnostics didn't finish">
          {`${note} Check that you're connected to Wi-Fi, then run again.`}
        </Notice>
      ) : null}

      {output === null && !running && note === null ? (
        <Empty
          title="Check where your connection slows down"
          body="HomeNet times your router, two internet servers and a DNS lookup, then tells you which one is slowing you down."
        />
      ) : null}

      {output !== null && verdict !== null ? (
        <>
          <Notice tone={verdict.verdict === 'HEALTHY' ? 'ok' : 'warn'} title={verdict.title}>
            <Text variant="meta">{verdict.advice}</Text>
            {verdict.reasons.map((reason) => (
              <Text key={reason} variant="data" tone="muted">
                {reason}
              </Text>
            ))}
          </Notice>

          {Platform.OS === 'android' &&
          (verdict.verdict === 'ISP_WAN_DEGRADATION' || verdict.verdict === 'LOCAL_WIFI_CONGESTION') ? (
            <DeputyRestartCard />
          ) : null}

          <Group
            title="Wi-Fi to router"
            trailing={
              gateway === null ? (
                <Pill label="Skipped" />
              ) : (
                <StatusPill
                  dead={unreachable(gateway)}
                  slow={isGatewayDegraded(gateway, DEFAULT_DIAGNOSTIC_THRESHOLDS)}
                />
              )
            }
          >
            {gateway === null ? (
              <Row title="No router found" subtitle="HomeNet couldn't detect your router, so this step was skipped." />
            ) : (
              <Row title={
                <Readouts>
                  <Readout value={fmt(gateway.avgRttMs)} unit="ms" label="Average" />
                  <Readout value={fmt(gateway.jitterMs)} unit="ms" label="Jitter" />
                  <Readout value={gateway.packetLossPct.toFixed(1)} unit="%" label="Lost" />
                </Readouts>
              } />
            )}
            {output.report.gateway !== null ? (
              <Row
                title="Router"
                subtitle={output.report.gateway.targetIp}
                mono
                trailing={
                  <Button
                    label="Settings"
                    variant="secondary"
                    size="sm"
                    onPress={() => void Linking.openURL(`http://${output.report.gateway?.targetIp}/`).catch(() => undefined)}
                    accessibilityHint="Opens your router's settings page in your browser"
                  />
                }
              />
            ) : null}
          </Group>

          <Group
            title="Router to internet"
            trailing={
              <StatusPill
                dead={unreachable(wan)}
                slow={isWanDegraded(wanHops, DEFAULT_DIAGNOSTIC_THRESHOLDS)}
              />
            }
            footer="Speed is judged on the faster server, loss on the worse one."
          >
            {unreachable(wan) ? (
              <Row
                title="No internet server answered"
                subtitle="Your router may be offline. Restart it and run again."
                trailing={
                  Platform.OS === 'android' && onRestartRouter ? (
                    <Button
                      label="Restart the router"
                      variant="secondary"
                      size="sm"
                      onPress={onRestartRouter}
                      accessibilityHint="Opens the Router tab at Restart the router with Deputy"
                    />
                  ) : undefined
                }
              />
            ) : (
              <Row title={
                <Readouts>
                  <Readout value={fmt(wan.avgRttMs)} unit="ms" label="Fastest path" />
                  <Readout value={wan.packetLossPct.toFixed(1)} unit="%" label="Lost" />
                </Readouts>
              } />
            )}
            {wanResults.map((hop) => (
              <Row
                key={hop.hop}
                title={HOP_NAMES[hop.hop]}
                subtitle={hop.port === null ? hop.targetIp : `${hop.targetIp}:${hop.port}`}
                mono
                trailing={
                  <Text variant="data" tone={unreachable(hop.metrics) ? 'danger' : 'text'}>
                    {unreachable(hop.metrics) ? 'No reply' : `${fmt(hop.metrics.avgRttMs)} ms`}
                  </Text>
                }
              />
            ))}
          </Group>

          <Group
            title="DNS lookup"
            trailing={
              <StatusPill
                dead={dnsMs === null}
                slow={isDnsSlow(dnsMs, DEFAULT_DIAGNOSTIC_THRESHOLDS)}
              />
            }
          >
            {dnsMs === null ? (
              <Row
                title={`Couldn't look up ${output.dns.hostname}`}
                subtitle={`All ${output.dns.attemptCount} attempts failed. Check your router's DNS settings.`}
              />
            ) : (
              <Row title={<Readout value={fmt(dnsMs)} unit="ms" label="Average lookup" />} />
            )}
            <Row title="Looked up" subtitle={output.dns.hostname} mono />
            {output.dns.addresses.length > 0 ? (
              <Row title="Answers" subtitle={output.dns.addresses.join('\n')} mono />
            ) : null}
          </Group>
        </>
      ) : null}

      <LinkWatchCard />

      {shownLog.length > 0 ? (
        <Group
          title="Recent checks"
          footer="Kept on this phone only. Checks are grouped by router address, so usual can include another Wi-Fi with the same router address. HomeNet keeps your last 100 manual checks and shows 20."
        >
          {shownLog.map((entry) => {
            const usual = usualBefore(log, entry);
            const wanUsual = usualText(usual?.wanMs ?? null, 'ms');
            const dnsUsual = usualText(usual?.dnsMs ?? null, 'ms');
            const gwUsual = usualText(usual?.gatewayMs ?? null, 'ms');
            const lines = [
              `Router ${fmt(entry.gatewayMs)} ms${gwUsual ? ` (${gwUsual})` : ''}`,
              `Internet ${fmt(entry.wanMs)} ms${wanUsual ? ` (${wanUsual})` : ''}`,
              `DNS ${fmt(entry.dnsMs)} ms${dnsUsual ? ` (${dnsUsual})` : ''}`,
            ];
            return (
              <Row
                key={entry.id ?? entry.at}
                title={VERDICT_LABEL[entry.verdict]}
                subtitle={`${formatRunTime(entry.at)}\n${lines.join('\n')}`}
              />
            );
          })}
        </Group>
      ) : null}

      {log.length > 0 ? (
        <View style={{ gap: space.sm }}>
          <Button
            label="Copy summary for my provider"
            variant="secondary"
            block
            onPress={() => void copySummary()}
            accessibilityHint="Opens the share sheet with a plain-text summary of your recent checks"
          />
          <Text variant="meta" tone="muted">
            The summary has times, speeds and the result only. It has no device names, addresses or Wi-Fi names, and can include another Wi-Fi that uses the same router address, and nothing is sent until you pick where to share it.
          </Text>
          {shareNote !== null ? <Notice tone="warn">{shareNote}</Notice> : null}
        </View>
      ) : null}
    </Screen>
  );
}
