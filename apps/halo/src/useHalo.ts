import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import HaloEngine, { type Status } from 'halo-engine';

const START_MS = 1_000;

/** Halo's live status for a screen with a main switch. `starting` covers the second between a start and Halo really running. */
export function useHalo() {
  const [status, setStatus] = useState<Status>(() => HaloEngine.getStatus());
  const [starting, setStarting] = useState(false);
  const refresh = useCallback(() => setStatus(HaloEngine.getStatus()), []);

  useEffect(() => {
    const sub = HaloEngine.addStatusListener(setStatus);
    const app = AppState.addEventListener('change', (s) => s === 'active' && refresh());
    return () => {
      sub.remove();
      app.remove();
    };
  }, [refresh]);

  const settle = () => {
    setStarting(true);
    setTimeout(() => {
      setStarting(false);
      refresh();
    }, START_MS);
  };
  /** A main switch was moved. On in the settings but not running: only a start is missing. */
  const turn = (on: boolean, wasOn: boolean, save: () => void) => {
    if (on && wasOn) HaloEngine.start();
    else save();
    if (on) settle();
  };
  return { status, starting, refresh, settle, turn };
}
