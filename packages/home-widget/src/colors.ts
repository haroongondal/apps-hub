import path from 'node:path';
import { palette, type BrandKey, type Scheme } from '@apps-hub/ui/tokens';

const root = path.join(import.meta.dirname, '../../..');
const res = (module: string) => path.join(root, module, 'android/src/main/res');

/** Each app's own colours, in its module's resources, replace the package's defaults of the same name (Inflow's) when the app is built. */
export const TARGETS: ReadonlyArray<{ brand: BrandKey; res: string }> = [
  { brand: 'inflow', res: res('packages/home-widget') },
  { brand: 'inflow', res: res('apps/inflow/modules/inflow-core') },
  { brand: 'deputy', res: res('apps/deputy/modules/deputy-agent') },
  { brand: 'pdf', res: res('apps/pdf-editor-mobile/modules/nexus-links') },
];

export const colorsFile = (dir: string, scheme: Scheme) => path.join(dir, scheme === 'dark' ? 'values-night' : 'values', 'home_widget_colors.xml');

export function colorsXml(brand: BrandKey, scheme: Scheme): string {
  const p = palette(brand, scheme);
  const colors = { surface: p.surface, raised: p.raised, text: p.text, muted: p.muted, accent: p.accent, on_accent: p.onAccent };
  const rows = Object.entries(colors).map(([name, hex]) => `    <color name="home_widget_${name}">${hex}</color>`);
  return ['<?xml version="1.0" encoding="utf-8"?>', '<!-- Made from packages/ui/src/tokens.ts by the build:colors script of packages/home-widget. Do not edit. -->', '<resources>', ...rows, '</resources>', ''].join('\n');
}
