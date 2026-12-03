import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import type { ActivityEntry, FirewallApi, FirewallRuleKind, FirewallStatus } from 'open-tunnel-native';

import { dataUseSince, joinAppUse, type AppUseRow, type DataPeriod } from './data-use.ts';
import { acceptResult, nextRequestId } from './read-order.ts';

export const STATUS_POLL_MS = 2000;
export const APPS_POLL_MS = 30_000;
export const ACTIVITY_LIMIT = 100;

export interface ActivityView {
  uid?: number;
  blockedOnly: boolean;
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

const sameStatus = (a: FirewallStatus, b: FirewallStatus) =>
  a.enabled === b.enabled &&
  a.running === b.running &&
  a.paused === b.paused &&
  a.usageAccess === b.usageAccess &&
  a.privateDns.mode === b.privateDns.mode &&
  a.privateDns.provider === b.privateDns.provider;

export function useFirewall(api: FirewallApi, view: ActivityView, period: DataPeriod, cycleDay = 1) {
  const [status, setStatus] = useState<FirewallStatus | null>(null);
  const [apps, setApps] = useState<AppUseRow[] | null>(null);
  const [activity, setActivity] = useState<ActivityEntry[]>([]);
  const [readError, setReadError] = useState<string | null>(null);
  const [appsError, setAppsError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const mounted = useRef(true);
  const latest = useRef(0);
  // The apps list's own ids: a slow read for an earlier period, or one that started before a rule change, is dropped.
  const latestApps = useRef(0);

  const readLive = useCallback(async () => {
    const mine = nextRequestId(latest);
    try {
      const [next, entries] = await Promise.all([
        api.getFirewallStatus(),
        api.getActivityLog({ uid: view.uid, blockedOnly: view.blockedOnly, limit: ACTIVITY_LIMIT }),
      ]);
      if (!mounted.current || !acceptResult(latest.current, mine)) return;
      setStatus((current) => (current !== null && sameStatus(current, next) ? current : next));
      setActivity(entries);
      setReadError(null);
    } catch (error) {
      if (mounted.current && acceptResult(latest.current, mine)) setReadError(message(error));
    }
  }, [api, view.uid, view.blockedOnly]);

  const readApps = useCallback(async () => {
    const mine = nextRequestId(latestApps);
    try {
      const [rules, use] = await Promise.all([api.getAppRules(), api.getDataUse(dataUseSince(period, new Date(), cycleDay))]);
      if (!mounted.current || !acceptResult(latestApps.current, mine)) return;
      setApps(joinAppUse(rules, use));
      setAppsError(null);
    } catch (error) {
      // Its own error: the 2 s live read must not clear it while apps is still null.
      if (mounted.current && acceptResult(latestApps.current, mine)) setAppsError(message(error));
    }
  }, [api, period, cycleDay]);

  useEffect(() => {
    mounted.current = true;
    void readApps();
    const poll = setInterval(() => {
      if (AppState.currentState === 'active') void readApps();
    }, APPS_POLL_MS);
    // Back from the VPN dialog or the Usage access screen: read again now, not at the next tick.
    const resume = AppState.addEventListener('change', (state) => {
      if (state === 'active') void readApps();
    });
    return () => {
      mounted.current = false;
      clearInterval(poll);
      resume.remove();
    };
  }, [readApps]);

  useEffect(() => {
    void readLive();
    const poll = setInterval(() => {
      if (AppState.currentState === 'active') void readLive();
    }, STATUS_POLL_MS);
    return () => clearInterval(poll);
  }, [readLive]);

  const act = useCallback(
    async (run: () => Promise<void>) => {
      setBusy(true);
      setActionError(null);
      try {
        await run();
      } catch (error) {
        if (mounted.current) setActionError(message(error));
      }
      if (mounted.current) setBusy(false);
      await readLive();
    },
    [readLive],
  );

  const reload = useCallback(async () => {
    setRefreshing(true);
    await Promise.all([readLive(), readApps()]);
    if (mounted.current) setRefreshing(false);
  }, [readLive, readApps]);

  const setRule = useCallback(
    (uid: number, rule: FirewallRuleKind) =>
      act(async () => {
        await api.setAppRule(uid, rule);
        // A read that started before the rule was saved would put the old rule back: drop it.
        nextRequestId(latestApps);
        setApps((current) => current && current.map((app) => (app.uid === uid ? { ...app, rule } : app)));
      }),
    [api, act],
  );

  return {
    status,
    apps,
    activity,
    readError,
    appsError,
    actionError,
    busy,
    refreshing,
    reload,
    reloadApps: readApps,
    dismissActionError: () => setActionError(null),
    enable: () => act(() => api.setFirewallEnabled(true)),
    disable: () => act(() => api.setFirewallEnabled(false)),
    setPaused: (paused: boolean) => act(() => api.setPaused(paused)),
    openUsageAccess: () => act(() => api.openUsageAccessSettings()),
    clearLog: () => act(() => api.clearActivityLog()),
    setRule,
  };
}
