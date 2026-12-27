/**
 * OpenTunnel — phase-4 shell. The tunnel client (`createTunnelClient`) is
 * the single tunnel-state authority; the node list and preferences come
 * from the local database; both sheets are presentation modals. No tunnel
 * state is duplicated here: everything rendered descends from a client
 * snapshot or a native event.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Linking, PermissionsAndroid, Platform, View } from 'react-native';
import { Button, Header, Screen, TabBar, ThemeProvider } from '@apps-hub/ui';

import {
  HOME_NOW_READ_AT_MS,
  HOME_NOW_REFRESH_MS,
  LatencyProber,
  VpnGateService,
  connectRankedRelay,
  homeTrusted,
  listIsStale,
  rankWithHistory,
  shouldRefreshList,
  type RelayAttempt,
  withProbe,
  type VpnNode,
} from 'open-tunnel-core';
import { openAppDatabase, type AppDatabase } from './src/data/open-database.ts';
import type { TunnelSettings } from './src/data/settings-store.ts';
import { xhrVpnGateFetcher } from './src/data/vpngate-fetcher.ts';
import { FirewallScreen } from './src/firewall/firewall-screen.tsx';
import { serverHoldsSlot } from './src/firewall/status.ts';
import type { KillSwitchStatus, NetworkInfo } from 'open-tunnel-native';
import { killSwitchView } from './src/tunnel/kill-switch.ts';
import { autoConnectDecision, forgetNetwork, trustNetwork, untrustedNow, waitsForHome } from './src/tunnel/trusted-wifi.ts';
import { backupBinding, firewallBinding, openTunnelBinding, nativeTcpProbe, protectionBinding } from './src/tunnel/native-tcp-probe.ts';
import { applyImport, type ImportPlan } from './src/backup/settings-file.ts';
import { MAX_ATTEMPTS, attemptRelay, bestRelayFailure, isAuthError, startUnlessCancelled } from './src/tunnel/relay-failover.ts';
import {
  createTunnelClient,
  OpenTunnelError,
  settled,
  type TunnelClient,
  type TunnelSnapshot,
} from './src/tunnel/tunnel-client.ts';
import { oneAtATime } from './src/ui/one-at-a-time.ts';
import { countryCode, countryOptions, emptyServers, noticeAfterList } from './src/ui/format.ts';
import { HomeScreen } from './src/ui/home-screen.tsx';
import { ServerSheet } from './src/ui/server-sheet.tsx';
import { shieldTarget } from './src/ui/shield-state.ts';
import { SettingsSheet } from './src/ui/settings-sheet.tsx';
import { TunnelShield } from './src/ui/tunnel-shield.tsx';

const prober = new LatencyProber(nativeTcpProbe);
// VPN Gate relays come and go within hours, so a cache older than this is
// refetched on open; a fresher cache shows as-is and manual refresh
// (pull-to-refresh, the Refresh button) stays available.
const AUTO_REFRESH_AFTER_MS = 60 * 60 * 1000;

type SheetKind = 'none' | 'servers' | 'settings';

const FIREWALL_TAB = Platform.OS === 'android';
const TABS = [
  { key: 'home', label: 'Connection' },
  { key: 'firewall', label: 'Firewall' },
] as const;
type TabKey = (typeof TABS)[number]['key'];
// The firewall notification opens this link (FirewallService.FIREWALL_LINK).
const FIREWALL_LINK = 'opentunnel://firewall';

export default function App() {
  return (
    <ThemeProvider brand="opentunnel">
      <OpenTunnelApp />
    </ThemeProvider>
  );
}

function OpenTunnelApp() {
  const [database, setDatabase] = useState<AppDatabase | null>(null);
  const [settings, setSettings] = useState<TunnelSettings | null>(null);
  const [nodes, setNodes] = useState<readonly VpnNode[]>([]);
  const [activeNode, setActiveNode] = useState<VpnNode | null>(null);
  const [country, setCountry] = useState<string | null>(null);
  // The picked country's label, kept so an empty country can still be named after a refresh drops all its relays.
  const [countryName, setCountryName] = useState<string | null>(null);
  // The home screen's country list; the server sheet opens it when the chosen country has no relays.
  const [countryOpen, setCountryOpen] = useState(false);
  const [tunnel, setTunnel] = useState<TunnelSnapshot>({
    state: 'disconnected',
    message: null,
    code: null,
    traffic: null,
  });
  const [sheet, setSheet] = useState<SheetKind>('none');
  const [tab, setTab] = useState<TabKey>('home');
  const [scanning, setScanning] = useState(false);
  const [attempt, setAttempt] = useState<{ n: number; of: number } | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [killSwitch, setKillSwitch] = useState<KillSwitchStatus>({ blocking: false, alwaysOn: null, lockdown: null });
  const [network, setNetwork] = useState<NetworkInfo | null>(null);
  const [trustedWifiError, setTrustedWifiError] = useState<string | null>(null);
  const [shieldsError, setShieldsError] = useState<string | null>(null);
  const [homeTrustNote, setHomeTrustNote] = useState<string | null>(null);
  // HomeNet's answer for one network object (each network event is a new object): yes or no, and whether auto-connect may decide.
  const [homeRead, setHomeRead] = useState<{ network: NetworkInfo; trusted: boolean; settled: boolean } | null>(null);
  const lastNetworkKey = useRef<string | null>(null);
  // When each network event arrived (0 for the first one of a watch): HomeNet's answer must come from a check started after it.
  const networkSince = useRef(new WeakMap<NetworkInfo, number>());
  // Turning Trusted Wi-Fi on never connects on the network the user is on right then; they can mark it first.
  const skipNextNetwork = useRef(false);
  const mountedRef = useRef(true);
  const failedIds = useRef(new Set<string>());
  // The phone's own network while the watch runs; the metered flag decides whether an automatic list refresh may use it.
  const networkRef = useRef<NetworkInfo | null>(null);
  networkRef.current = network;

  const busy = tunnel.state === 'connecting' || tunnel.state === 'disconnecting';
  const live = tunnel.state === 'connected' || tunnel.state === 'reasserting' || busy;
  const activeId = activeNode?.id ?? null;
  const inCountry = (list: readonly VpnNode[]) =>
    country === null ? list : list.filter((node) => countryCode(node) === country);
  const shown = inCountry(nodes);

  const clientRef = useRef<TunnelClient | null>(null);
  if (clientRef.current === null) clientRef.current = createTunnelClient(openTunnelBinding);
  const client = clientRef.current;

  // One subscription: the snapshot feeds the screens; native events own
  // cadence. Removed on unmount (plan §4 cleanup rule).
  useEffect(() => {
    mountedRef.current = true;
    const handle = client.subscribe(setTunnel);
    void client.refresh();
    return () => {
      mountedRef.current = false;
      handle.remove();
    };
  }, [client]);

  useEffect(() => {
    const handle = protectionBinding.addOnKillSwitchChanged((blocking) =>
      setKillSwitch((current) => ({ ...current, blocking })),
    );
    return () => handle.remove();
  }, []);

  // Always-on and lockdown are read by the VPN service when it runs, so they are re-read on every state change.
  useEffect(() => {
    let cancelled = false;
    void protectionBinding.getKillSwitchStatus().then((status) => {
      if (!cancelled) setKillSwitch(status);
    });
    return () => {
      cancelled = true;
    };
  }, [tunnel.state]);

  useEffect(() => {
    if (!FIREWALL_TAB) return;
    const open = (url: string | null) => {
      if (url === FIREWALL_LINK) setTab('firewall');
    };
    void Linking.getInitialURL().then(open);
    const subscription = Linking.addEventListener('url', ({ url }) => open(url));
    return () => subscription.remove();
  }, []);

  // Android's metered flag for the phone's own network: the watch's reading when it runs, else one read; null when unknown.
  const readMetered = useCallback(async (): Promise<boolean | null> => {
    const watched = networkRef.current;
    return watched !== null ? watched.metered : protectionBinding.isNetworkMetered();
  }, []);

  // Cached order with what the phone remembers about each relay: ones that connected before first, repeat failures last.
  const rankByHistory = useCallback(async (opened: AppDatabase | null, list: readonly VpnNode[]): Promise<VpnNode[]> => {
    if (opened === null) return [...list];
    try {
      // The time zone is the only hint of where the phone is: no location permission, nothing sent anywhere.
      return rankWithHistory(list, await opened.relays.loadAll(), Date.now(), -new Date().getTimezoneOffset() / 60);
    } catch {
      return [...list];
    }
  }, []);

  // A fetch that failed or came back empty keeps the cache, and brings back the last relays that connected (with their config).
  const keepRemembered = useCallback(
    async (opened: AppDatabase) => {
      try {
        const remembered = await opened.relays.loadRemembered();
        if (remembered.length === 0) return;
        await opened.nodes.restoreNodes(remembered);
        const ranked = await rankByHistory(opened, await opened.nodes.loadNodes());
        if (mountedRef.current) setNodes(ranked);
      } catch {
        // The cached list stays as it was.
      }
    },
    [rankByHistory],
  );

  // `manual` is the owner's pull or tap and always fetches; an automatic refresh waits while the network is metered.
  const refreshList = useCallback(async (opened: AppDatabase, manual = true): Promise<readonly VpnNode[] | null> => {
    if (!shouldRefreshList({ lastFetchedAtMs: null, nowMs: Date.now(), staleAfterMs: 0, metered: await readMetered(), manual })) {
      return null;
    }
    setRefreshing(true);
    setLoadError(null);
    try {
      const fetched = await new VpnGateService({ fetcher: xhrVpnGateFetcher() }).fetchNodes();
      // An empty list is a failed fetch: it must not wipe the cache.
      if (fetched.length === 0) throw new Error('VPN Gate returned no relays. Try again later.');
      await opened.nodes.replaceAllNodes(fetched);
      // The cache holds one VPN Gate fetch (~100 relays); all of them load so every country is offered.
      const ranked = await rankByHistory(opened, await prober.probeAndScoreNodes(await opened.nodes.loadNodes()));
      if (mountedRef.current) setNodes(ranked);
      return ranked;
    } catch (error) {
      if (mountedRef.current) {
        setLoadError(error instanceof Error ? error.message : String(error));
      }
      await keepRemembered(opened);
      return null;
    } finally {
      if (mountedRef.current) setRefreshing(false);
    }
  }, [readMetered, rankByHistory, keepRemembered]);

  // Auto-refresh only a stale cache: VPN Gate relays come and go within
  // hours, so the app refetches when the cache is an hour old or more,
  // while a fresh one shows as-is. The cached list still renders first,
  // before any refetch, and pull-to-refresh plus the Refresh button stay
  // manual.
  useEffect(() => {
    let cancelled = false;
    openAppDatabase()
      .then(async (opened) => {
        if (cancelled) return;
        setDatabase(opened);
        const loaded = await opened.settings.loadSettings();
        if (cancelled) return;
        setSettings(loaded);
        const { state } = await client.refresh();
        // Only a still-running tunnel gets its label back; an idle one would make the button retry an old, likely gone relay.
        if (loaded.lastNodeId !== null && state !== 'disconnected' && state !== 'error') {
          // Configless label lookup — the payload is only fetched at
          // connect time (plan §5).
          const node = await opened.nodes.getNode(loaded.lastNodeId, { withConfig: false });
          if (!cancelled && node) setActiveNode(node);
        }
        const cached = await rankByHistory(opened, await opened.nodes.loadNodes());
        if (cancelled) return;
        setNodes(cached);
        const lastFetchedAt = await opened.nodes.lastFetchedAtMs();
        if (cancelled) return;
        // An empty cache has never been fetched (stamp null), so it counts as stale. Mobile data waits for the owner.
        if (
          shouldRefreshList({
            lastFetchedAtMs: lastFetchedAt,
            nowMs: Date.now(),
            staleAfterMs: AUTO_REFRESH_AFTER_MS,
            metered: await readMetered(),
            manual: false,
          })
        ) {
          await refreshList(opened, false);
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) setLoadError(String(error));
      });
    return () => {
      cancelled = true;
    };
  }, [client, refreshList, rankByHistory, readMetered]);

  // Starts one relay, or throws why it could not (auto-select counts a throw as a failed relay and tries the next).
  const startRelay = useCallback(
    async (node: VpnNode, cancelled: () => boolean = () => false) => {
      if (database === null) throw new Error('The local database is still opening. Try again in a moment.');
      setActionError(null);
      await requestNotifications();
      // Connect-time payload fetch by node id (list reads are configless).
      let resolved = await database.nodes.getNode(node.id, { withConfig: true });
      if (resolved === null) {
        // A picked relay can vanish between listing and connecting (VPN
        // Gate churns within hours): refresh the list once, then re-read.
        setActionError('This relay is no longer in the cache. Refreshing the relay list.');
        await refreshList(database);
        resolved = await database.nodes.getNode(node.id, { withConfig: true });
        if (resolved === null) {
          // Exactly one retry — no loops; a still-missing relay is gone.
          throw new Error('This relay is gone from the refreshed list. Pick another server.');
        }
        // The recovery succeeded, so the in-progress wording must not linger.
        setActionError(null);
      }
      const config = client.configFromNode(resolved, {
        enableKillSwitch: settings?.killSwitchEnabled ?? true,
        disallowedApps: Platform.OS === 'android' ? (settings?.disallowedApps ?? []) : [],
      });
      await database.settings.setLastNodeId(node.id);
      // The cache holds no reply time: keep the one just measured for the connected line.
      setActiveNode(withProbe(resolved, { measuredRttMs: node.measuredRttMs }));
      // Switching relays never double-starts: a live tunnel gets an
      // explicit stop before the new start (plan §5).
      const current = client.getSnapshot();
      const switching = current.state === 'connected' || current.state === 'reasserting' || current.state === 'connecting';
      // With the kill switch on, Android's service replaces the engine itself and blocks traffic in between; a stop would lift the block.
      if (switching && !(Platform.OS === 'android' && config.enableKillSwitch)) {
        await client.stopTunnel();
      }
      await startUnlessCancelled(client, config, cancelled);
      setSheet('none');
    },
    [client, database, settings, refreshList],
  );

  // A tap on a relay: the same start, with any failure shown instead of thrown. One at a time: the state reads
  // disconnected until the start returns, so a second tap in that moment would start a second tunnel.
  const connecting = useRef(false);
  const connect = useCallback(
    (node: VpnNode) =>
      oneAtATime(connecting, async () => {
        try {
          await startRelay(node);
        } catch (error) {
          // Typed pre-start failures (invalid config, payload mismatch) —
          // surfaced verbatim next to the native error surface.
          setActionError(describeLocalError(error));
        }
      }),
    [startRelay],
  );

  // The "no servers" notice the shield last showed; it clears once relays are shown (the cached list or a refresh).
  const emptyNotice = useRef<string | null>(null);
  useEffect(() => {
    if (shown.length === 0) return;
    const stale = emptyNotice.current;
    emptyNotice.current = null;
    setActionError((current) => noticeAfterList(current, stale, shown.length));
  }, [shown.length]);

  // The running auto-select pass; a tap on the shield sets its flag.
  const pass = useRef<{ cancelled: boolean } | null>(null);
  const autoSelect = useCallback(async (refetch = false) => {
    if (pass.current !== null) return;
    if (busy || scanning || shown.length === 0) {
      // "No servers yet" only when the whole list is empty; a country with no relays asks for another country.
      if (shown.length === 0) {
        emptyNotice.current = emptyServers(nodes.length, countryName).notice;
        setActionError(emptyNotice.current);
      }
      return;
    }
    setActionError(null);
    const run = { cancelled: false };
    pass.current = run;
    setScanning(true);
    try {
      // A refetched list comes back probed and ranked; a failed refetch falls back to the cache.
      const refetched = refetch && database !== null ? await refreshList(database, false) : null;
      // Bounded native probe (concurrency 8) + fitness scoring; socket work
      // happens in the native module, never on the JS thread.
      const ranked =
        refetched !== null
          ? inCountry(refetched)
          : await rankByHistory(database, await prober.probeAndScoreNodes(shown, { concurrency: 8 }));
      const rankedIds = new Set(ranked.map((node) => node.id));
      if (mountedRef.current) setNodes((all) => [...ranked, ...all.filter((node) => !rankedIds.has(node.id))]);
      const options = {
        failedIds: failedIds.current,
        maxAttempts: MAX_ATTEMPTS,
        onAttempt: (n: number, of: number) => {
          if (mountedRef.current) setAttempt({ n, of });
        },
        // A relay that cannot start throws, and connectRankedRelay moves on; only the owner stopping the tunnel ends the pass.
        cancelled: () => run.cancelled,
        tryConnect: (node: VpnNode): Promise<RelayAttempt> =>
          attemptRelay(() => startRelay(node, () => run.cancelled), () => settled(client)),
      };
      let result = await connectRankedRelay(ranked, options);
      // Every relay already failed: a stale cache is the likely cause (relays churn within hours), so refresh once.
      if (result.outcome === 'none-left' && database !== null) {
        const lastFetchedAt = await database.nodes.lastFetchedAtMs();
        if (lastFetchedAt !== null && listIsStale(lastFetchedAt, Date.now(), AUTO_REFRESH_AFTER_MS)) {
          const refreshed = await refreshList(database, false);
          if (refreshed !== null) {
            const reRanked = inCountry(refreshed);
            const reRankedIds = new Set(reRanked.map((node) => node.id));
            if (mountedRef.current) {
              setNodes((all) => [...reRanked, ...all.filter((node) => !reRankedIds.has(node.id))]);
            }
            result = await connectRankedRelay(reRanked, options);
          }
        }
      }
      const failure = bestRelayFailure(result);
      if (failure !== null && mountedRef.current) setActionError(failure);
    } catch (error) {
      if (mountedRef.current) setActionError(describeLocalError(error));
    } finally {
      pass.current = null;
      if (mountedRef.current) {
        setScanning(false);
        setAttempt(null);
      }
    }
  }, [busy, scanning, startRelay, shown, nodes.length, countryName, client, database, refreshList, inCountry, rankByHistory]);

  const lastState = useRef(tunnel.state);
  useEffect(() => {
    const was = lastState.current;
    lastState.current = tunnel.state;
    if (tunnel.state !== 'error' || was === 'error') return;
    // Auto-select skips relays that already failed this session, whoever picked them.
    if (activeNode !== null) {
      failedIds.current.add(activeNode.id);
      // Remembered across restarts: repeated failures rank a relay lower for a few days.
      void database?.relays.recordFailure(activeNode.id, activeNode.hostName, Date.now()).catch(() => undefined);
    }
    // A tunnel that was up and dropped moves to the best relay of a fresh
    // list; an auth rejection fails over even on a first connect — the
    // relay refused this client, so retrying it cannot succeed. Failed
    // relays stay benched across refreshes so a just-failed relay is never
    // retried in a loop.
    const auth = tunnel.code !== null && isAuthError(tunnel.code);
    if (was === 'connected' || was === 'reasserting' || auth) void autoSelect(true);
  }, [tunnel.state, tunnel.code, activeNode, autoSelect]);

  // A relay that connected is remembered with its config, so a failed list fetch can still offer it.
  useEffect(() => {
    if (tunnel.state !== 'connected' || activeNode === null || database === null) return;
    void database.relays.recordSuccess(activeNode, Date.now()).catch(() => undefined);
  }, [tunnel.state, activeNode?.id, database]);

  const shieldsOn = Platform.OS === 'android' && settings?.shieldsEnabled === true;
  const watchingNetwork = Platform.OS === 'android' && (settings?.trustedWifiEnabled === true || shieldsOn);
  useEffect(() => {
    if (!watchingNetwork) {
      setNetwork(null);
      lastNetworkKey.current = null;
      return;
    }
    let prev: NetworkInfo | null = null;
    const handle = protectionBinding.addOnNetworkChanged((next) => {
      // The same connection with new details (a name now readable) keeps its time; a new connection starts now.
      const same = prev !== null && next.connection !== null && next.connection === prev.connection;
      networkSince.current.set(next, prev === null ? 0 : same ? (networkSince.current.get(prev) ?? 0) : Date.now());
      prev = next;
      setNetwork(next);
    });
    protectionBinding.startNetworkWatch().catch((error: unknown) => {
      if (mountedRef.current) setTrustedWifiError(error instanceof Error ? error.message : String(error));
    });
    return () => {
      handle.remove();
      void protectionBinding.stopNetworkWatch();
    };
  }, [watchingNetwork]);

  // "Trust my home Wi-Fi as HomeNet sees it": on a Wi-Fi, ask HomeNet a few times after the change (it checks its router
  // when a Wi-Fi comes up), then every minute. Any failure reads as no (homeTrusted fails closed).
  const homeTrustOn = Platform.OS === 'android' && settings?.homeTrustEnabled === true;
  useEffect(() => {
    if (network === null || !waitsForHome(network, homeTrustOn)) {
      setHomeRead(null);
      return;
    }
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    setHomeRead({ network, trusted: false, settled: false });
    const ask = async (last: boolean): Promise<boolean> => {
      const reading = await protectionBinding.readHomeNow();
      const yes = homeTrusted({
        enabled: true,
        connected: network.connected,
        wifi: network.wifi,
        reading,
        nowMs: Date.now(),
        networkSinceMs: networkSince.current.get(network) ?? 0,
      });
      if (!cancelled) setHomeRead((prev) => ({ network, trusted: yes, settled: yes || last || (prev?.network === network && prev.settled) }));
      return yes;
    };
    const later = (ms: number, step: () => void) => {
      if (!cancelled) timer = setTimeout(step, ms);
    };
    const refresh = () => later(HOME_NOW_REFRESH_MS, () => void ask(true).then(refresh));
    const first = (i: number) => {
      void ask(i === HOME_NOW_READ_AT_MS.length - 1).then((yes) => {
        if (yes || i === HOME_NOW_READ_AT_MS.length - 1) refresh();
        else later(HOME_NOW_READ_AT_MS[i + 1] - HOME_NOW_READ_AT_MS[i], () => first(i + 1));
      });
    };
    first(0);
    return () => {
      cancelled = true;
      if (timer !== null) clearTimeout(timer);
    };
  }, [network, homeTrustOn]);
  const homeSettled = network === null || !waitsForHome(network, homeTrustOn) || (homeRead?.network === network && homeRead.settled);
  const homeYes = homeTrustOn && homeRead !== null && homeRead.network === network && homeRead.trusted;

  useEffect(() => {
    if (network === null || settings === null) return;
    // Auto-connect waits for HomeNet's first answers on this Wi-Fi (about 10 s at most); a yes means trusted.
    if (!homeSettled) return;
    const decision = autoConnectDecision(lastNetworkKey.current, {
      enabled: settings.trustedWifiEnabled,
      network,
      trusted: settings.trustedNetworks,
      tunnelState: tunnel.state,
      scanning,
      home: homeYes,
    });
    lastNetworkKey.current = decision.key;
    if (skipNextNetwork.current) {
      skipNextNetwork.current = false;
      return;
    }
    if (decision.connect) void autoSelect();
  }, [network, homeSettled]);

  // Halo reads this through the shield share; only two flags leave the JS side, never the network itself.
  const trustedNetworks = settings?.trustedNetworks;
  useEffect(() => {
    if (Platform.OS !== 'android' || trustedNetworks === undefined) return;
    if (shieldsOn && network === null) return;
    // Shields follows the same decision: HomeNet's yes counts, and until it comes the network counts as untrusted.
    const untrusted = shieldsOn && network !== null && untrustedNow(network, trustedNetworks, homeYes);
    protectionBinding.publishShield(shieldsOn, untrusted).then(
      () => mountedRef.current && setShieldsError(null),
      () => mountedRef.current && setShieldsError("Halo can't see Shields right now. Turn Shields off and on again."),
    );
  }, [shieldsOn, network, trustedNetworks, homeYes]);

  const changeTrustedWifi = useCallback(
    async (enabled: boolean): Promise<boolean> => {
      if (database === null) return false;
      setTrustedWifiError(null);
      if (enabled && !(await requestPreciseLocation())) {
        // Without names only HomeNet's home can be trusted; with the HomeNet switch off, Trusted Wi-Fi stays off as before.
        if (settings?.homeTrustEnabled !== true) {
          setTrustedWifiError('Trusted Wi-Fi stays off: Android shows the Wi-Fi name only to apps allowed precise location.');
          return false;
        }
        setTrustedWifiError('Without precise location, only your home Wi-Fi as HomeNet sees it counts as trusted.');
      }
      // A watch that already runs has decided the current network, so it never connects there anyway.
      skipNextNetwork.current = enabled && !watchingNetwork;
      await database.settings.setTrustedWifiEnabled(enabled);
      setSettings((current) => (current === null ? current : { ...current, trustedWifiEnabled: enabled }));
      return true;
    },
    [database, watchingNetwork, settings],
  );

  const changeHomeTrust = useCallback(
    async (enabled: boolean) => {
      if (database === null) return;
      setHomeTrustNote(null);
      await database.settings.setHomeTrustEnabled(enabled);
      setSettings((current) => (current === null ? current : { ...current, homeTrustEnabled: enabled }));
      if (enabled && (await protectionBinding.readHomeNow()) === null && mountedRef.current) {
        setHomeTrustNote(
          "HomeNet isn't answering yet. In HomeNet's background checks, turn on 'Share with my other Haroon apps' and 'Tell my other apps when I'm on my home Wi-Fi'.",
        );
      }
    },
    [database],
  );

  // One switch: on turns on Trusted Wi-Fi auto-connect too (asking for location then), off turns both off.
  const changeShields = useCallback(
    async (enabled: boolean) => {
      if (database === null) return;
      setShieldsError(null);
      // Auto-connect first: the watch must not start (and decide this network) before Trusted Wi-Fi knows it is on.
      const autoConnectSet = enabled === settings?.trustedWifiEnabled || (await changeTrustedWifi(enabled));
      await database.settings.setShieldsEnabled(enabled);
      setSettings((current) => (current === null ? current : { ...current, shieldsEnabled: enabled }));
      if (!autoConnectSet) {
        setTrustedWifiError(
          "Shields is on, but auto-connect is off: without precise location TunnelWall can't tell your Wi-Fi apart, so it warns on every network.",
        );
      }
    },
    [database, settings, changeTrustedWifi],
  );

  const saveTrustedNetworks = useCallback(
    async (next: ReturnType<typeof forgetNetwork>) => {
      if (database === null) return;
      await database.settings.setTrustedNetworks(next);
      setSettings((current) => (current === null ? current : { ...current, trustedNetworks: next }));
    },
    [database],
  );

  const selectCountry = useCallback(
    (code: string | null, label?: string) => {
      setCountry(code);
      setCountryName(code === null ? null : (label ?? code));
      setActionError(null);
      // The connect button retries the last relay; it must not jump back to another country.
      if (!live && code !== null && activeNode !== null && countryCode(activeNode) !== code) setActiveNode(null);
    },
    [live, activeNode],
  );

  const changeKillSwitch = useCallback(
    async (enabled: boolean) => {
      if (database === null) return;
      await database.settings.setKillSwitchEnabled(enabled);
      setSettings((current) =>
        current === null
          ? current
          : { ...current, killSwitchEnabled: enabled },
      );
    },
    [database],
  );

  const confirmFirewallConsent = useCallback(async () => {
    if (database === null) return;
    try {
      await database.settings.setFirewallConsented();
      setSettings((current) => (current === null ? current : { ...current, firewallConsented: true }));
    } catch {
      // The flag stays unset, so the sheet shows again on the next turn-on.
    }
  }, [database]);

  const addDisallowedApp = useCallback(
    async (packageName: string) => {
      if (database === null) return;
      const current = settings?.disallowedApps ?? [];
      await database.settings.setDisallowedApps([...current, packageName]);
      setSettings((current2) =>
        current2 === null ? current2 : { ...current2, disallowedApps: [...current2.disallowedApps, packageName] },
      );
    },
    [database, settings],
  );

  const removeDisallowedApp = useCallback(
    async (packageName: string) => {
      if (database === null) return;
      const current = settings?.disallowedApps ?? [];
      await database.settings.setDisallowedApps(current.filter((app) => app !== packageName));
      setSettings((current2) =>
        current2 === null
          ? current2
          : { ...current2, disallowedApps: current2.disallowedApps.filter((app) => app !== packageName) },
      );
    },
    [database, settings],
  );

  const changeDataBudget = useCallback(
    async (cycleDay: number, capBytes: number | null) => {
      if (database === null) return;
      await database.settings.setDataBudget(cycleDay, capBytes);
      setSettings((current) => (current === null ? current : { ...current, dataCycleDay: cycleDay, dataCapBytes: capBytes }));
    },
    [database],
  );

  // The installed apps the firewall already reads, for the "Apps outside the tunnel" picker (the stored value stays the package name).
  const loadInstalledApps = useCallback(
    async () => (await firewallBinding.getAppRules()).map((app) => ({ pkg: app.pkg, label: app.label })),
    [],
  );

  // B2: the owner's Apply tap on an import they reviewed. Nothing here connects, starts the firewall or turns on auto-connect.
  const applySettingsImport = useCallback(
    async (plan: ImportPlan, confirmKillSwitch: boolean) => {
      if (database === null || settings === null) throw new Error('settings are not loaded yet');
      try {
        return await applyImport(plan, settings, database.settings, (uid, rule) => firewallBinding.setAppRule(uid, rule), confirmKillSwitch);
      } finally {
        const next = await database.settings.loadSettings().catch(() => null);
        if (next !== null && mountedRef.current) setSettings(next);
      }
    },
    [database, settings],
  );

  const openSystemSettings = useCallback(() => {
    void client.openSystemVpnSettings();
  }, [client]);

  const disconnect = useCallback(() => {
    if (pass.current !== null) pass.current.cancelled = true;
    setAttempt(null);
    void client.stopTunnel();
  }, [client]);

  return (
    <View style={{ flex: 1 }}>
      <View style={{ flex: 1, display: tab === 'home' ? 'flex' : 'none' }}>
        <Screen scroll refreshing={refreshing} onRefresh={database ? () => void refreshList(database) : undefined}>
          <Header
            title="TunnelWall"
            subtitle="Free VPN Gate relays, no account"
            trailing={
              <Button
                label="Settings"
                size="sm"
                variant="secondary"
                onPress={() => setSheet('settings')}
                accessibilityHint="Blocking without the VPN, trusted Wi-Fi, apps outside the VPN, and privacy notes"
              />
            }
          />
          <HomeScreen
            tunnel={tunnel}
            activeNode={activeNode}
            nodeCount={shown.length}
            countries={countryOptions(nodes)}
            country={country}
            onSelectCountry={selectCountry}
            countryOpen={countryOpen}
            onCountryOpenChange={setCountryOpen}
            refreshing={refreshing}
            onRefreshList={() => {
              if (database !== null) void refreshList(database);
            }}
            loadError={loadError}
            actionError={actionError}
            killSwitch={killSwitchView(tunnel.state, killSwitch.blocking, scanning)}
            onStopBlocking={disconnect}
            onOpenServers={() => setSheet('servers')}
            onOpenSystemSettings={openSystemSettings}
          />
        </Screen>
        <TunnelShield
          tunnel={tunnel}
          activeNode={shieldTarget(activeNode, country, tunnel.state)}
          scanning={scanning}
          attempt={attempt}
          onConnect={(node) => void connect(node)}
          onAutoSelect={() => void autoSelect()}
          onDisconnect={disconnect}
        />
      </View>

      {FIREWALL_TAB && tab === 'firewall' && (
        <View style={{ flex: 1 }}>
          <FirewallScreen
            api={firewallBinding}
            serverConnected={serverHoldsSlot(tunnel.state)}
            consented={settings?.firewallConsented ?? false}
            onConsent={() => void confirmFirewallConsent()}
            cycleDay={settings?.dataCycleDay ?? 1}
            capBytes={settings?.dataCapBytes ?? null}
          />
        </View>
      )}
      {FIREWALL_TAB && <TabBar tabs={TABS} value={tab} onChange={setTab} />}

      <ServerSheet
        visible={sheet === 'servers'}
        onClose={() => setSheet('none')}
        nodes={shown}
        totalCount={nodes.length}
        countryName={countryName}
        onPickCountry={() => {
          setSheet('none');
          setCountryOpen(true);
        }}
        activeId={activeId}
        live={live}
        tunnel={tunnel}
        busy={busy || scanning}
        onConnect={(node) => void connect(node)}
        onRefresh={() => {
          if (database !== null) void refreshList(database);
        }}
        refreshing={refreshing}
      />

      {settings !== null && (
        <SettingsSheet
          visible={sheet === 'settings'}
          onClose={() => setSheet('none')}
          settings={settings}
          killSwitch={killSwitch}
          network={network}
          homeTrusted={homeYes}
          homeTrustNote={homeTrustNote}
          onChangeHomeTrust={(enabled) => void changeHomeTrust(enabled)}
          trustedWifiError={trustedWifiError}
          shieldsError={shieldsError}
          onChangeShields={(enabled) => void changeShields(enabled)}
          onChangeTrustedWifi={(enabled) => void changeTrustedWifi(enabled)}
          onTrustNetwork={() => {
            const next = network === null ? null : trustNetwork(network, settings.trustedNetworks);
            if (next !== null) void saveTrustedNetworks(next);
          }}
          onForgetNetwork={(ssid) => void saveTrustedNetworks(forgetNetwork(ssid, settings.trustedNetworks))}
          onChangeKillSwitch={(enabled) => void changeKillSwitch(enabled)}
          onAddDisallowedApp={(packageName) => void addDisallowedApp(packageName)}
          onRemoveDisallowedApp={(packageName) => void removeDisallowedApp(packageName)}
          onChangeDataBudget={(cycleDay, capBytes) => void changeDataBudget(cycleDay, capBytes)}
          loadInstalledApps={loadInstalledApps}
          backup={backupBinding}
          loadAppRules={() => firewallBinding.getAppRules()}
          onApplyImport={applySettingsImport}
          onOpenSystemSettings={() => {
            setSheet('none');
            openSystemSettings();
          }}
        />
      )}
    </View>
  );
}

/**
 * Verbatim wording for failures caught before the native call (config
 * build, cache read). Native-side failures flow through the snapshot.
 */
function describeLocalError(error: unknown): string {
  if (error instanceof OpenTunnelError) return `${error.code}: ${error.message}`;
  if (error instanceof Error) return error.message;
  return `the connect attempt failed (${typeof error})`;
}

async function requestPreciseLocation(): Promise<boolean> {
  if (Platform.OS !== 'android') return false;
  try {
    const { ACCESS_FINE_LOCATION, ACCESS_COARSE_LOCATION } = PermissionsAndroid.PERMISSIONS;
    const result = await PermissionsAndroid.requestMultiple([ACCESS_FINE_LOCATION, ACCESS_COARSE_LOCATION]);
    return result[ACCESS_FINE_LOCATION] === PermissionsAndroid.RESULTS.GRANTED;
  } catch {
    return false;
  }
}

// A denial only hides the connection notice; the tunnel still runs.
async function requestNotifications(): Promise<void> {
  if (Platform.OS !== 'android' || Number(Platform.Version) < 33) return;
  try {
    await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
  } catch {
    // ignored: see above
  }
}
