// A fixed map of every link between the owner's apps, for the "What your apps share" screen.
// Static on purpose: it says what can be read and which switches exist, never whether a switch is on
// (that lives in each app; live state would need a contract change). links-map.test.ts fails when
// packages/app-link-contract or packages/autopilot-contract declares a share or action this table lacks.
import { ANDROID_PACKAGES } from '@apps-hub/store-manifest';

export const APP_NAMES: Readonly<Record<string, string>> = {
  netlens: 'HomeNet',
  'open-tunnel': 'TunnelWall',
  'pdf-editor': 'Nexus',
  'design-editor': 'Design Editor',
  deputy: 'Deputy',
  strongroom: 'Strongroom',
  inflow: 'Inflow',
  clipboard: 'Clipboard',
  halo: 'Halo',
  'ai-hub': 'AI hub',
  store: 'Store',
};

export interface Switch {
  /** Release app id of the app that holds the switch. */
  app: string;
  /** The switch's words as the app shows them. */
  name: string;
}

export interface ShareLink {
  kind: 'share';
  /** Release app id of the app that serves it. */
  provider: string;
  authority: string;
  path: string;
  /** Plain words for what the share holds. */
  title: string;
  /** Release app ids of the apps that may read it. */
  readers: readonly string[];
  /** Empty means always on (health rows). Otherwise every switch listed must be on, each in its own app. */
  switches: readonly Switch[];
}

export interface ActionLink {
  kind: 'action';
  /** Intent action string, or the ping's action. */
  key: string;
  name: string;
  title: string;
  /** The app that receives it. */
  target: string;
  /** The apps that may start it. */
  starters: readonly string[];
  /** True when the target shows its own screen first and does nothing until the owner taps. */
  asksFirst: boolean;
}

export type Link = ShareLink | ActionLink;

export const shareKey = (authority: string, path: string): string => `${authority}/${path}`;

const HEALTH: readonly [string, string][] = [
  ['netlens', 'com.haroon.netlens.applink'],
  ['open-tunnel', 'com.haroon.opentunnel.applink'],
  ['pdf-editor', 'com.haroon.pdfeditor.applink'],
  ['design-editor', 'com.haroon.designeditor.applink'],
  ['deputy', 'com.haroon.deputy.applink'],
  ['strongroom', 'com.haroon.strongroom.applink'],
  ['inflow', 'com.haroon.inflow.autopilot'],
  ['clipboard', 'com.haroon.clipboard.applink'],
  ['halo', 'com.haroon.halo.applink'],
  ['ai-hub', 'com.haroon.aihub.applink'],
];

const share = (provider: string, authority: string, path: string, title: string, readers: string[], switches: Switch[]): ShareLink => ({
  kind: 'share', provider, authority, path, title, readers, switches,
});

export const HEALTH_LINKS: readonly ShareLink[] = HEALTH.map(([app, authority]) =>
  share(app, authority, 'health', 'Whether it is set up and when it last ran (no personal data)', ['store'], []),
);

const INFLOW = 'com.haroon.inflow.autopilot';
const NETLENS = 'com.haroon.netlens.applink';

export const SHARE_LINKS: readonly ShareLink[] = [
  ...HEALTH_LINKS,
  share('inflow', INFLOW, 'suggestions', 'What Inflow suggests you do (reply, pay a bill, add an event). Deputy also marks one started, state only, when you tap Start on a Pay with Deputy draft Inflow sent', ['deputy', 'halo'], [
    { app: 'inflow', name: 'Use AI (suggestions come from its AI check; Autopilot settings choose what it suggests)' },
    { app: 'halo', name: 'Pulse while something waits, Waiting on the always-on screen or Waiting bubble' },
  ]),
  share('inflow', INFLOW, 'items', 'The one message a reply suggestion is about, read by Deputy when you tap Run on that suggestion', ['deputy'], [
    { app: 'inflow', name: 'Use AI (suggestions come from its AI check; Autopilot settings choose what it suggests)' },
  ]),
  share('inflow', INFLOW, 'briefing', 'Your morning briefing lines (no message text)', ['halo'], [
    { app: 'inflow', name: 'Show my morning briefing in Halo' },
    { app: 'halo', name: 'Briefing on the always-on screen' },
  ]),
  share('inflow', INFLOW, 'ask_items', 'Your text messages and emails, for Ask my life (never one-time codes)', ['pdf-editor'], [
    { app: 'inflow', name: 'Let Nexus read my messages' },
    { app: 'pdf-editor', name: 'Inflow messages (Ask my life)' },
  ]),
  share('inflow', INFLOW, 'ask_ids', 'Which of those messages still qualify, so Nexus deletes the rest', ['pdf-editor'], [
    { app: 'inflow', name: 'Let Nexus read my messages' },
    { app: 'pdf-editor', name: 'Inflow messages (Ask my life)' },
  ]),
  share('inflow', INFLOW, 'debits', 'Money you spent in the last 60 days, to match receipts', ['pdf-editor'], [
    { app: 'inflow', name: 'Let Nexus match my receipts' },
  ]),
  share(
    'netlens', NETLENS, 'who_is_home', 'Which tagged people are home and when they were last seen (no addresses)', ['halo', 'inflow'], [
      { app: 'netlens', name: 'Share with my other Haroon apps' },
      { app: 'halo', name: 'Show private briefing lines in the preview' },
    ],
  ),
  share('netlens', NETLENS, 'new_devices', 'New devices found on your home Wi-Fi, as a plain guess (no addresses)', ['halo'], [
    { app: 'netlens', name: 'Share with my other Haroon apps' },
    { app: 'halo', name: 'Red pulse when a network may not be safe' },
  ]),
  share('netlens', NETLENS, 'home_now', 'Whether this phone is on your home Wi-Fi right now', ['open-tunnel'], [
    { app: 'netlens', name: "Tell my other apps when I'm on my home Wi-Fi" },
  ]),
  share('open-tunnel', 'com.haroon.opentunnel.applink', 'shield', "Whether Shields sees a network you do not trust (no network names). Inflow and Deputy show it as one line on Pay with Deputy and on Deputy's OK screen for a payment, read only while that screen is open; Halo's switch is for Halo only", ['halo', 'inflow', 'deputy'], [
    { app: 'open-tunnel', name: 'Shields' },
    { app: 'halo', name: 'Red pulse when a network may not be safe' },
  ]),
  // The same health row Store reads always; Halo reads it only while its red pulse is on, so it gets its own entry.
  share('open-tunnel', 'com.haroon.opentunnel.applink', 'health', 'Whether TunnelWall is set up and when it last ran, so Halo can tell Shields is running (no personal data)', ['halo'], [
    { app: 'halo', name: 'Red pulse when a network may not be safe' },
  ]),
  share('deputy', 'com.haroon.deputy.applink', 'waiting', 'What waits for you in Deputy, by the names you gave', ['halo', 'inflow'], [
    { app: 'deputy', name: 'Share what is waiting with my other Haroon apps' },
  ]),
  share('deputy', 'com.haroon.deputy.applink', 'runs', 'Finished runs whose task you typed (no screen contents)', ['pdf-editor'], [
    { app: 'deputy', name: 'Let Nexus read my run history' },
    { app: 'pdf-editor', name: 'Deputy run history (Ask my life)' },
  ]),
  share('strongroom', 'com.haroon.strongroom.applink', 'expiry', 'When cards and passes expire (names only if you choose Show names)', ['inflow'], [
    { app: 'strongroom', name: 'Share expiry dates with my other Haroon apps' },
  ]),
  share('clipboard', 'com.haroon.clipboard.applink', 'pinned', 'Your pinned text clips (never passwords marked sensitive or one-time codes)', ['pdf-editor'], [
    { app: 'clipboard', name: 'Let Nexus read my pinned clips' },
    { app: 'pdf-editor', name: 'Clipboard pinned clips (Ask my life)' },
  ]),
  share('pdf-editor', 'com.haroon.pdfeditor.applink', 'today', 'Titles of your own items due today (Inflow shows a count)', ['inflow'], [
    { app: 'pdf-editor', name: 'Show what is due today in my other apps' },
  ]),
];

export const ACTION_LINKS: readonly ActionLink[] = [
  {
    kind: 'action', key: 'com.haroon.deputy.action.PROPOSE_TASK', name: 'PROPOSE_TASK', title: 'Hand Deputy a task to review',
    target: 'deputy', starters: ['netlens', 'inflow', 'pdf-editor', 'design-editor'], asksFirst: true,
  },
  {
    kind: 'action', key: 'com.haroon.inflow.action.ADD_TODO', name: 'ADD_TODO', title: 'Add a to-do in Inflow',
    target: 'inflow', starters: ['pdf-editor', 'clipboard'], asksFirst: true,
  },
  {
    kind: 'action', key: 'com.haroon.inflow.action.ADD_MEDICINE', name: 'ADD_MEDICINE', title: 'Add a medicine in Inflow',
    target: 'inflow', starters: ['pdf-editor'], asksFirst: true,
  },
  {
    kind: 'action', key: 'com.haroon.inflow.action.LINK_RECEIPT', name: 'LINK_RECEIPT', title: 'Link a Nexus receipt to a payment in Inflow (carries no amount or shop name)',
    target: 'inflow', starters: ['pdf-editor'], asksFirst: true,
  },
  {
    kind: 'action', key: 'com.haroon.autopilot.CHANGED', name: 'CHANGED', title: 'Tell Halo to look again (carries no data). Deputy sends it when a confirmation opens or closes, only while its waiting share is on',
    target: 'halo', starters: ['netlens', 'open-tunnel', 'inflow', 'deputy'], asksFirst: false,
  },
];

export const ALL_LINKS: readonly Link[] = [...SHARE_LINKS, ...ACTION_LINKS];

export const SWITCH_NOTE = 'The switches themselves live in each app. Store lists them here but cannot see whether they are on.';

export function appName(id: string): string {
  return APP_NAMES[id] ?? id;
}

/** Installed state for every app the table mentions. `isInstalled` takes a package name. */
export function installedApps(isInstalled: (packageName: string) => boolean): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  for (const [id, pkg] of Object.entries(ANDROID_PACKAGES)) out[id] = id === 'store' || isInstalled(pkg);
  return out;
}

const list = (ids: readonly string[]): string => ids.map(appName).join(', ');

export interface LinkView {
  title: string;
  /** Provider and readers or starters, plain words. */
  who: string;
  /** One line per switch, or "Always on". Empty for actions. */
  switchLines: string[];
  /** Apps this link needs that are not installed, by name. */
  missing: string[];
}

export function viewLink(link: Link, installed: Record<string, boolean>): LinkView {
  const needs = link.kind === 'share' ? [link.provider, ...link.readers] : [link.target, ...link.starters];
  const missing = [...new Set(needs)].filter((id) => installed[id] === false).map(appName);
  if (link.kind === 'share') {
    return {
      title: link.title,
      who: `From ${appName(link.provider)}. May be read by ${list(link.readers)}.`,
      switchLines: link.switches.length === 0 ? ['Always on'] : link.switches.map((s) => `${appName(s.app)}: ${s.name}`),
      missing,
    };
  }
  return {
    title: link.title,
    who: `Goes to ${appName(link.target)}. May be started by ${list(link.starters)}.`,
    switchLines: [link.asksFirst ? `Asks you first: ${appName(link.target)} shows its own screen and does nothing until you tap` : 'No screen: it carries no data, only a nudge to read again'],
    missing,
  };
}
