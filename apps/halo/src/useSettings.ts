import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import HaloEngine, { type Settings } from 'halo-engine';
import { applyPatch, type SettingsChange } from './settingsPatch.ts';

export type UpdateSettings = (change: SettingsChange) => void;
/** flush sends a waiting write now; reload drops any waiting write and reads the settings again (after an import changed them natively). */
export interface SettingsSync {
  flush: () => void;
  reload: () => void;
}

const WRITE_DELAY_MS = 150;

/** The settings document: local state changes at once, the native write waits for a 150 ms pause. */
export function useSettings(): [Settings, UpdateSettings, SettingsSync] {
  const [settings, setSettings] = useState(() => HaloEngine.getSettings());
  const latest = useRef(settings);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const write = useCallback(() => {
    timer.current = null;
    HaloEngine.setSettings(latest.current);
  }, []);

  // A write still waiting when the app closes is sent rather than lost.
  useEffect(
    () => () => {
      if (timer.current) {
        clearTimeout(timer.current);
        write();
      }
    },
    [write],
  );

  const update = useCallback<UpdateSettings>(
    (change) => {
      const next = applyPatch(latest.current, change);
      latest.current = next;
      setSettings(next);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(write, WRITE_DELAY_MS);
    },
    [write],
  );

  const sync = useMemo<SettingsSync>(
    () => ({
      flush: () => {
        if (!timer.current) return;
        clearTimeout(timer.current);
        write();
      },
      reload: () => {
        if (timer.current) clearTimeout(timer.current);
        timer.current = null;
        const next = HaloEngine.getSettings();
        latest.current = next;
        setSettings(next);
      },
    }),
    [write],
  );

  // Design Editor added a face while Halo stayed open beside it (split screen): send what waits, then read both.
  useEffect(() => {
    const sub = HaloEngine.addFaceAddedListener(() => {
      sync.flush();
      sync.reload();
    });
    return () => sub.remove();
  }, [sync]);

  // A Quick Settings tile may have flipped a switch while Halo was in the back; read the stored settings again
  // so a later write from this screen does not put the old switch back. A write still waiting wins.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') sync.flush();
      else if (!timer.current) sync.reload();
    });
    return () => sub.remove();
  }, [sync]);

  return [settings, update, sync];
}
