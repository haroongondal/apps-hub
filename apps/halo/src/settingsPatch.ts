import type { Aod, Settings } from 'halo-engine';

export type SettingsPatch = Partial<Pick<Settings, 'enabled' | 'pattern'>> & {
  params?: Partial<Settings['params']>;
  colors?: Partial<Settings['colors']>;
  edges?: Partial<Settings['edges']>;
  notify?: Partial<Settings['notify']>;
  rules?: Partial<Settings['rules']>;
  aod?: Partial<Aod>;
  themes?: Settings['themes'];
  links?: Partial<Settings['links']>;
  battery?: Partial<Settings['battery']>;
};
/** A patch, or one worked out from the newest settings: for a change that ends later than the tap that began it. */
export type SettingsChange = SettingsPatch | ((latest: Settings) => SettingsPatch);

export function applyPatch(s: Settings, change: SettingsChange): Settings {
  const patch = typeof change === 'function' ? change(s) : change;
  return {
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
    battery: { ...s.battery, ...patch.battery },
  };
}
