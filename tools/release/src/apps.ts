import { ANDROID_PACKAGES } from '@apps-hub/store-manifest';

export interface ReleasableApp {
  name: string;
  /**
   * One plain line for the Store's app row: what the app does, in sentence case, at most 120 characters, no marketing
   * words, emoji or personal details. Validated by the manifest's DescriptionSchema on every release.
   */
  description: string;
  /** Dir holding app.json and android/: workspace-relative, or absolute for apps outside this repo. */
  dir: string;
  android: { packageName: string };
  prepare?: string[][];
  /** android/ is not committed, so each release regenerates it with `expo prebuild --clean`. */
  prebuild?: boolean;
}

export const APPS: Record<string, ReleasableApp> = {
  netlens: {
    name: 'HomeNet',
    description: 'Shows what is on your Wi-Fi network and helps you check your router and your connection.',
    dir: 'apps/netlens',
    android: { packageName: ANDROID_PACKAGES.netlens },
  },
  'open-tunnel': {
    name: 'TunnelWall',
    description: 'Connects to free VPN Gate servers or your own WireGuard servers, and can block the internet while the VPN is off.',
    dir: 'apps/open_tunnel_vpn',
    android: { packageName: ANDROID_PACKAGES['open-tunnel'] },
  },
  'pdf-editor': {
    name: 'Nexus',
    description: 'Keeps your PDFs, scans, notes and recordings in one searchable library, with optional AI through AI hub.',
    dir: 'apps/pdf-editor-mobile',
    android: { packageName: ANDROID_PACKAGES['pdf-editor'] },
    prepare: [['node', '../../packages/pdf-editor-engine/build.mjs']],
  },
  'design-editor': {
    name: 'Design Editor',
    description: 'Makes cards, posters and reels from your photos and videos, with editing tools that run on the phone.',
    dir: 'apps/design-editor-mobile',
    android: { packageName: ANDROID_PACKAGES['design-editor'] },
    // the canvas page inlines itself into assets/editor/editor.html before a build (SPEC §14.1)
    prepare: [['node', '../../packages/design-editor-engine/build.mjs']],
  },
  store: {
    name: 'Store',
    description: 'Installs your apps and keeps them up to date.',
    dir: 'apps/store',
    android: { packageName: ANDROID_PACKAGES.store },
  },
  deputy: {
    name: 'Deputy',
    description: 'Does tasks in your other apps for you, and asks before it sends, pays or deletes anything.',
    dir: 'apps/deputy',
    android: { packageName: ANDROID_PACKAGES.deputy },
  },
  strongroom: {
    name: 'Strongroom',
    description: 'Keeps your passwords and cards in an encrypted vault on the phone and fills them in for you.',
    dir: 'apps/strongroom',
    android: { packageName: ANDROID_PACKAGES.strongroom },
  },
  inflow: {
    name: 'Inflow',
    description: 'Saves your notifications, texts and chosen emails in an encrypted archive and keeps track of your spending.',
    dir: 'apps/inflow',
    android: { packageName: ANDROID_PACKAGES.inflow },
  },
  clipboard: {
    name: 'Clipboard',
    description: 'Keeps what you copy for longer, so you can find it and paste it again later.',
    dir: 'apps/clipboard',
    android: { packageName: ANDROID_PACKAGES.clipboard },
  },
  halo: {
    name: 'Halo',
    description: 'Lights the screen edge to your music and adds an always-on display and a pill around the camera.',
    dir: 'apps/halo',
    android: { packageName: ANDROID_PACKAGES.halo },
  },
  'ai-hub': {
    name: 'AI hub',
    description: 'Holds your Gemini and Groq keys in one place and lets the apps you allow use AI.',
    dir: 'apps/ai-hub',
    android: { packageName: ANDROID_PACKAGES['ai-hub'] },
  },
};

/** Release ids of the apps whose workspace-relative dir is in `dirs` (the packages pnpm says changed). */
export function releaseIdsForDirs(dirs: string[]): string[] {
  const changed = new Set(dirs);
  return Object.keys(APPS).filter((id) => changed.has(APPS[id].dir));
}
