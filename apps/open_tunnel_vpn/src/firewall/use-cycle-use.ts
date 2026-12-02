import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import type { FirewallApi } from 'open-tunnel-native';

import { dataUseSince } from './data-use.ts';

export const CYCLE_POLL_MS = 30_000;

/**
 * Mobile bytes used by every app since the billing day, read while the Firewall tab is open (no background job).
 * Null until the first read, and while usage access is off or a read fails.
 */
export function useCycleUse(api: FirewallApi, cycleDay: number, enabled: boolean): number | null {
  const [used, setUsed] = useState<number | null>(null);
  const mounted = useRef(true);

  const read = useCallback(async () => {
    try {
      const rows = await api.getDataUse(dataUseSince('cycle', new Date(), cycleDay));
      if (mounted.current) setUsed(rows.reduce((sum, row) => sum + row.cellBytes, 0));
    } catch {
      if (mounted.current) setUsed(null);
    }
  }, [api, cycleDay]);

  useEffect(() => {
    mounted.current = true;
    if (!enabled) {
      setUsed(null);
      return () => {
        mounted.current = false;
      };
    }
    void read();
    const poll = setInterval(() => {
      if (AppState.currentState === 'active') void read();
    }, CYCLE_POLL_MS);
    const resume = AppState.addEventListener('change', (state) => {
      if (state === 'active') void read();
    });
    return () => {
      mounted.current = false;
      clearInterval(poll);
      resume.remove();
    };
  }, [enabled, read]);

  return used;
}
