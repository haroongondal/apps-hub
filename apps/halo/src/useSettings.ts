import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import HaloEngine, { type Aod, type Settings } from 'halo-engine';

export type SettingsPatch = Partial<Pick<Settings, 'enabled' | 'pattern'>> & {
  params?: Partial<Settings['params']>;
  colors?: Partial<Settings['colors']>;
  edges?: Partial<Settings['edges']>;
  notify?: Partial<Settings['notify']>;
  rules?: Partial<Settings['rules']>;
  aod?: Partial<Aod>;
  themes?: Settings['themes'];
  links?: Partial<Settings['links']>;
};
export type UpdateSettings = (patch: SettingsPatch) => void;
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
    (patch) => {
      const s = latest.current;
      const next: Settings = {
        ...s,
        ...patch,
        params: { ...s.params, ...patch.params },
        colors: { ...s.colors, ...patch.colors },
        edges: { ...s.edges, ...patch.edges },
        notify: { ...s.notify, ...patch.notify },
        rules: { ...s.rules, ...patch.rules },
        aod: { ...s.aod, ...patch.aod },
        themes: patch.themes ?? s.themes,
        links: { ...s.links, ...patch.links },
      };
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
