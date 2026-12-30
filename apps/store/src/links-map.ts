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
  /** The provider's own switches must all be on; a reader's switch only decides what that reader reads. None at all on a health row. */
  switches: readonly Switch[];
  /** The provider checks only that the caller is one of the owner's apps, not which one. */
  anyApp?: boolean;
  /** What a switch line cannot say. */
  note?: string;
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
  /** Said instead of the usual line about `asksFirst`. */
  note?: string;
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

const share = (provider: string, authority: string, path: string, title: string, readers: string[], switches: Switch[], more?: Pick<ShareLink, 'anyApp' | 'note'>): ShareLink => ({
  kind: 'share', provider, authority, path, title, readers, switches, ...more,
});

export const HEALTH_LINKS: readonly ShareLink[] = HEALTH.map(([app, authority]) =>
  share(app, authority, 'health', 'Whether it is set up and when it last ran (no personal data)', ['store'], []),
);

const INFLOW = 'com.haroon.inflow.autopilot';
const NETLENS = 'com.haroon.netlens.applink';

export const SHARE_LINKS: readonly ShareLink[] = [
  ...HEALTH_LINKS,
  share('inflow', INFLOW, 'suggestions', 'What Inflow suggests you do, such as reply, pay a bill or add an event, with the names in it. When you tap Start on a payment draft from Inflow, Deputy tells Inflow it was started', ['deputy', 'halo'], [
    { app: 'halo', name: 'Pulse while something waits, Waiting on the always-on screen or Waiting bubble' },
  ], { anyApp: true, note: 'Inflow has no switch for this. Replies and most suggestions come from Use AI; unusual payments are spotted without it.' }),
  share('inflow', INFLOW, 'items', 'The whole message a reply suggestion is about, with who sent it, read by Deputy when you tap Run on that suggestion', ['deputy'], [], {
    note: 'Inflow has no switch for this. It serves a message only while a reply suggestion about it is open, and those come from Use AI.',
  }),
  share('inflow', INFLOW, 'briefing', 'Your morning briefing: bills and events due, what you spent yesterday, who is home and how much is waiting. Medicine time and steps too, if you add them in Inflow', ['halo'], [
    { app: 'inflow', name: 'Show my morning briefing in Halo' },
    { app: 'halo', name: 'Briefing on the always-on screen' },
  ]),
  share('inflow', INFLOW, 'ask_items', 'Your text messages and emails, never one-time codes. Nexus keeps a copy and sends text to Gemini or Groq through AI hub', ['pdf-editor'], [
    { app: 'inflow', name: 'Let Nexus read my messages' },
    { app: 'pdf-editor', name: 'Inflow messages (Ask my life)' },
  ]),
  share('inflow', INFLOW, 'ask_ids', 'Which of those messages still qualify, so Nexus deletes the rest', ['pdf-editor'], [
    { app: 'inflow', name: 'Let Nexus read my messages' },
    { app: 'pdf-editor', name: 'Inflow messages (Ask my life)' },
  ]),
  share('inflow', INFLOW, 'debits', 'Money you spent in the last 60 days: amount, date, shop or person, and the end of the account number', ['pdf-editor'], [
    { app: 'inflow', name: 'Let Nexus match my receipts' },
  ]),
  share('inflow', INFLOW, 'money_total', 'Your money totals for the days you ask Jarvis about: by category, with how many payments, no names. Shown after your fingerprint, unless you chose "Without" in Inflow; sent to no AI', ['ai-hub'], [
    { app: 'inflow', name: 'Let Jarvis read my totals and dates' },
  ]),
  share('inflow', INFLOW, 'coming_up', 'What is coming up when you ask Jarvis: that a bill or a meeting is due and when, and your dated to-dos by their text. Shown after your fingerprint, unless you chose "Without" in Inflow; sent to no AI', ['ai-hub'], [
    { app: 'inflow', name: 'Let Jarvis read my totals and dates' },
  ]),
  share('deputy', 'com.haroon.deputy.applink', 'broker_reading', 'The totals Deputy last saw in your broker app and when, not your single shares. Shown after your fingerprint, sent to no AI by Jarvis', ['ai-hub'], [
    { app: 'deputy', name: 'Let Jarvis show my broker account' },
  ]),
  share(
    'netlens', NETLENS, 'who_is_home', 'The names you gave tagged phones, whether each is home and when last seen (no addresses)', ['halo', 'inflow'], [
      { app: 'netlens', name: 'Tell me who is home' },
      { app: 'netlens', name: 'Share with my other Haroon apps' },
      { app: 'halo', name: 'Briefing on the always-on screen' },
      { app: 'halo', name: 'Show private briefing lines in the preview' },
    ], { anyApp: true },
  ),
  share('netlens', NETLENS, 'new_devices', 'New devices found on your home Wi-Fi, when, and a plain guess at what each is (no addresses)', ['halo'], [
    { app: 'netlens', name: 'Tell me when a new device joins' },
    { app: 'netlens', name: 'Share with my other Haroon apps' },
    { app: 'halo', name: 'Red pulse when a network may not be safe' },
  ], { anyApp: true }),
  share('netlens', NETLENS, 'home_now', 'Whether this phone is on your home Wi-Fi, and since when', ['open-tunnel'], [
    { app: 'netlens', name: 'Share with my other Haroon apps' },
    { app: 'netlens', name: "Tell my other apps when I'm on my home Wi-Fi" },
  ], { anyApp: true }),
  share('open-tunnel', 'com.haroon.opentunnel.applink', 'shield', "Whether TunnelWall's Shields sees a network you do not trust (no network names). Inflow and Deputy warn you on the payment screen", ['halo', 'inflow', 'deputy'], [
    { app: 'open-tunnel', name: 'Shields' },
    { app: 'halo', name: 'Red pulse when a network may not be safe' },
  ]),
  // The same health row Store reads always; Halo reads it only while its red pulse is on, so it gets its own entry.
  share('open-tunnel', 'com.haroon.opentunnel.applink', 'health', 'Whether TunnelWall is set up and when it last ran, so Halo can tell Shields is running (no personal data)', ['halo'], [
    { app: 'halo', name: 'Red pulse when a network may not be safe' },
  ], { anyApp: true }),
  share('deputy', 'com.haroon.deputy.applink', 'waiting', 'What waits for you in Deputy: the names of tasks and drafts, and when they are due', ['halo', 'inflow'], [
    { app: 'deputy', name: 'Share what is waiting with my other Haroon apps' },
    { app: 'halo', name: 'Pulse while something waits, Waiting on the always-on screen or Waiting bubble' },
  ], { anyApp: true }),
  share('deputy', 'com.haroon.deputy.applink', 'runs', 'Finished tasks you typed: the words, how they ended and when (no screen contents). Nexus sends their text to Gemini or Groq through AI hub', ['pdf-editor'], [
    { app: 'deputy', name: 'Let Nexus read my run history' },
    { app: 'pdf-editor', name: 'Deputy run history (Ask my life)' },
  ]),
  share('strongroom', 'com.haroon.strongroom.applink', 'expiry', 'When cards and passes expire (their names too if you choose Show names)', ['inflow'], [
    { app: 'strongroom', name: 'Share expiry dates with my other Haroon apps' },
  ], { anyApp: true }),
  share('clipboard', 'com.haroon.clipboard.applink', 'pinned', 'Your pinned text clips and the app each came from. Marked passwords and one-time codes are left out, but a password copied as plain text is included. Nexus sends their text to Gemini or Groq through AI hub', ['pdf-editor'], [
    { app: 'clipboard', name: 'Let Nexus read my pinned clips' },
    { app: 'pdf-editor', name: 'Clipboard pinned clips (Ask my life)' },
  ]),
  share('pdf-editor', 'com.haroon.pdfeditor.applink', 'today', 'Titles of your own items due today (Inflow shows a count)', ['inflow'], [
    { app: 'pdf-editor', name: 'Show what is due today in my other apps' },
  ], { anyApp: true }),
];

export const ACTION_LINKS: readonly ActionLink[] = [
  {
    kind: 'action', key: 'com.haroon.deputy.action.PROPOSE_TASK', name: 'PROPOSE_TASK', title: 'Hand Deputy a task to review',
    target: 'deputy', starters: ['netlens', 'inflow', 'pdf-editor', 'design-editor', 'ai-hub'], asksFirst: true,
  },
  {
    kind: 'action', key: 'com.haroon.inflow.action.ADD_TODO', name: 'ADD_TODO', title: 'Add a to-do in Inflow',
    target: 'inflow', starters: ['pdf-editor', 'clipboard', 'ai-hub'], asksFirst: true,
  },
  {
    kind: 'action', key: 'com.haroon.inflow.action.ADD_TODOS', name: 'ADD_TODOS', title: 'Add several to-dos in Inflow at once',
    target: 'inflow', starters: ['pdf-editor'], asksFirst: true,
  },
  {
    kind: 'action', key: 'com.haroon.inflow.action.ADD_MEDICINE', name: 'ADD_MEDICINE', title: 'Add a medicine in Inflow',
    target: 'inflow', starters: ['pdf-editor'], asksFirst: true,
  },
  {
    kind: 'action', key: 'com.haroon.inflow.action.LINK_RECEIPT', name: 'LINK_RECEIPT', title: 'Link a Nexus receipt to a payment in Inflow (the amount and shop name stay in Nexus)',
    target: 'inflow', starters: ['pdf-editor'], asksFirst: true,
  },
  {
    kind: 'action', key: 'com.haroon.aihub.action.OPEN_JARVIS', name: 'OPEN_JARVIS', title: 'Open Jarvis over the app you are in, with its Jarvis button',
    target: 'ai-hub', starters: ['inflow', 'deputy', 'pdf-editor'], asksFirst: false, note: 'Starts to listen as soon as it opens. No text or screen of the app you were in goes with it',
  },
  {
    kind: 'action', key: 'com.haroon.halo.action.ADD_FACE', name: 'ADD_FACE', title: "Add a face you designed to Halo's always-on screen",
    target: 'halo', starters: ['design-editor'], asksFirst: true,
  },
  {
    kind: 'action', key: 'com.haroon.pdfeditor.action.ASK_NEXUS', name: 'ASK_NEXUS', title: 'Put the question you asked Jarvis in Nexus',
    target: 'pdf-editor', starters: ['ai-hub'], asksFirst: true,
  },
  {
    kind: 'action', key: 'com.haroon.autopilot.CHANGED', name: 'CHANGED', title: 'Tell Halo to look again when something it may read changes. No information goes with it',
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

/** Installed apps that hold one of the link's switches, for the buttons that open them. */
export function switchApps(link: Link, installed: Record<string, boolean>): string[] {
  if (link.kind !== 'share') return [];
  return [...new Set(link.switches.map((s) => s.app))].filter((id) => installed[id]);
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

/** The sharing app's own switches first, then what only changes one reader, then what the code does not lock. */
function switchLines(link: ShareLink): string[] {
  const lines = [...new Set([link.provider, ...link.switches.map((s) => s.app)])].flatMap((id) => {
    const names = link.switches.filter((s) => s.app === id).map((s) => s.name);
    const verb = id === link.provider ? 'shares' : 'reads';
    return names.length ? [`${appName(id)} ${verb} it only while on: ${names.join(', and ')}`] : [];
  });
  if (link.note) lines.push(link.note);
  if (link.anyApp) lines.push(`${appName(link.provider)} would also answer any other of your apps that asked.`);
  return lines.length ? lines : ['Always on'];
}

export function viewLink(link: Link, installed: Record<string, boolean>): LinkView {
  const needs = link.kind === 'share' ? [link.provider, ...link.readers] : [link.target, ...link.starters];
  const missing = [...new Set(needs)].filter((id) => installed[id] === false).map(appName);
  if (link.kind === 'share') {
    return { title: link.title, who: `From ${appName(link.provider)}. Read by ${list(link.readers)}.`, switchLines: switchLines(link), missing };
  }
  return {
    title: link.title,
    who: `Goes to ${appName(link.target)}. May be started by ${list(link.starters)}.`,
    switchLines: [link.note ?? (link.asksFirst ? `Asks you first: ${appName(link.target)} shows its own screen and does nothing until you tap` : 'No screen: it carries no data, only a nudge to read again')],
    missing,
  };
}
