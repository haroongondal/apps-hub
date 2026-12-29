import { requireNativeModule } from 'expo';
import { normalize, type FaceOptions, type Settings, type Theme } from './settings.ts';
import { parseLinkStatus, type LinkStatus, type SiblingApp } from './linkStatus.ts';

export * from './settings.ts';
export * from './linkStatus.ts';

export type PermissionKind = 'overlay' | 'listener' | 'battery' | 'appDetails' | 'usage';

export interface Status {
  running: boolean;
  overlayAllowed: boolean;
  listenerAllowed: boolean;
  audioAllowed: boolean;
  notificationsAllowed: boolean;
  /** Battery optimisation is off for Halo, so the system does not stop it in the background. */
  batteryUnrestricted: boolean;
  /** Usage access, needed only to hide the lights while chosen apps are open. */
  usageAllowed: boolean;
  /** "blocked" means another app holds the audio effect; "idle" means no sound has arrived yet. */
  audio: 'ok' | 'blocked' | 'idle';
  playingApp: string | null;
  frameP95Ms: number | null;
}

export type PatternFamily = 'lights' | 'lines' | 'particles' | 'waves';

export interface PatternInfo {
  id: string;
  family: PatternFamily;
  name: string;
}

export interface AppInfo {
  pkg: string;
  label: string;
  /** The app has posted a notification since Halo could see them. */
  notified: boolean;
}

export interface FaceInfo {
  id: string;
  name: string;
  /** The face can show seconds, so the Seconds option applies to it. */
  supportsSeconds: boolean;
}

/** The battery this moment; null fields are what this phone does not tell. */
export interface BatteryNow {
  percent: number;
  plugged: boolean;
  charging: boolean;
  celsius: number;
  /** Charging speed; null when it is not charging or the phone's figure cannot be read safely. */
  watts: number | null;
  minutesToFull: number | null;
  minutesLeft: number | null;
  /** Full charges the phone has counted since it was new (Android 14 and later). */
  cycles: number | null;
}

/** One charge. points and mah are what the size is worked out from; moved false means the counter only copied the percentage. */
export interface BatteryCharge {
  start: number;
  end: number | null;
  from: number;
  to: number;
  celsius: number;
  fullMs: number;
  hotMs: number;
  points: number;
  mah: number | null;
  moved: boolean;
}

export interface BatteryTotals {
  fullMs: number;
  hotMs: number;
  points: number;
}

export interface BatteryHistory {
  /** Newest first, up to 90 days. */
  charges: BatteryCharge[];
  /** Since the first of this month. */
  month: BatteryTotals;
}

export interface BatteryAccess {
  id: 'report' | 'health' | 'time';
  ok: boolean;
  ms: number;
}

/** A group of the gallery behind "Add theme". */
export interface ReadyGroup {
  name: string;
  themes: Theme[];
}

export interface Subscription {
  remove(): void;
}

/** What importing a settings file would change, in plain lines; nothing has changed yet. */
export interface ImportPreview {
  token: string;
  changes: string[];
}

interface NativeApi {
  start(): void;
  stop(): void;
  getStatus(): Status;
  openPermission(kind: PermissionKind): void;
  probeLog(): string;
  clearProbeLog(): void;
  getSettings(): string;
  setSettings(json: string): void;
  setPreview(on: boolean): void;
  listPatterns(): PatternInfo[];
  renderStyle(patternId: string, colours: string[], width: number, height: number): Promise<string>;
  listApps(): Promise<AppInfo[]>;
  appIconUri(pkg: string): Promise<string | null>;
  pickBackground(themeId: string): Promise<boolean>;
  clearBackground(themeId: string): Promise<void>;
  renderFacePreview(themeId: string, width: number, height: number): Promise<string>;
  previewAod(themeId: string): void;
  readyThemes(): { name: string; themes: string[] }[];
  renderReadyTheme(id: string, width: number, height: number): Promise<string>;
  listFaces(): FaceInfo[];
  renderFaceThumb(faceId: string, options: FaceOptions, colours: string[], width: number, height: number): Promise<string>;
  exportSettings(): Promise<boolean>;
  pickImport(): Promise<{ token: string; changes: string[] } | null>;
  applyImport(token: string): Promise<void>;
  cancelImport(): void;
  linkStatus(): unknown;
  openSibling(app: SiblingApp): boolean;
  batteryNow(): BatteryNow | null;
  batteryHistory(): Promise<BatteryHistory>;
  deleteBatteryHistory(): Promise<void>;
  checkBatteryAccess(): Promise<BatteryAccess[]>;
  takePage(): string | null;
  addListener(event: 'onStatus', listener: (s: Status) => void): Subscription;
  addListener(event: 'onFaceAdded', listener: () => void): Subscription;
}

const native = requireNativeModule<NativeApi>('HaloEngine');

export interface HaloEngineApi {
  start(): void;
  /** Halo stays off, also after the phone restarts, until start() or until a switch that needs it is turned on. */
  stop(): void;
  /** Also restarts a killed service when something needs it, unless Stop was pressed. */
  getStatus(): Status;
  openPermission(kind: PermissionKind): void;
  probeLog(): string;
  clearProbeLog(): void;
  getSettings(): Settings;
  setSettings(s: Settings): void;
  /** On while a settings screen is open: the lights show even when switched off, moving by themselves if nothing plays. */
  setPreview(on: boolean): void;
  listPatterns(): PatternInfo[];
  /** A file:// URI of a PNG (width x height px, 3:4) of one light style on black in 1 to 4 '#RRGGBB' colours, drawn now by the code that draws the edges. */
  renderStyle(patternId: string, colours: string[], width: number, height: number): Promise<string>;
  /** Launchable apps, those that have notified first, then by label. */
  listApps(): Promise<AppInfo[]>;
  /** A file:// URI of the app's icon as a 96 px PNG; null when the app is not installed. */
  appIconUri(pkg: string): Promise<string | null>;
  /** Opens the system photo picker and stores a copy (long side 1440 px) as the theme's background; false when cancelled. The theme must already be saved in settings. */
  pickBackground(themeId: string): Promise<boolean>;
  /** Deletes the theme's photo and sets photo=false. Call it before removing a theme from settings so no photo is left behind. */
  clearBackground(themeId: string): Promise<void>;
  /** A file:// URI of a PNG (width x height px) of the theme's face on its background, drawn now with sample values. */
  renderFacePreview(themeId: string, width: number, height: number): Promise<string>;
  /** Opens the always-on screen with this theme over the app (not over the lock screen); back or a tap closes it. */
  previewAod(themeId: string): void;
  /** Every face the always-on screen can draw, in the order the grid shows them. */
  readyThemes(): ReadyGroup[];
  /** One of them as a PNG on black, with its edge lights; the URI of a file in the cache folder. */
  renderReadyTheme(id: string, width: number, height: number): Promise<string>;
  listFaces(): FaceInfo[];
  /** A file:// URI of a PNG (width x height px) of one face on black with these options and 1 to 4 '#RRGGBB' colours, drawn now with sample values. An unknown face draws big-digits. */
  renderFaceThumb(faceId: string, options: FaceOptions, colours: string[], width: number, height: number): Promise<string>;
  /** Saves the settings and themes (photos included, link switches always off) where the owner picks in the system file picker; false when they closed it. */
  exportSettings(): Promise<boolean>;
  /** Opens the system file picker and reads a Halo settings file; null when closed. Nothing changes until applyImport. Rejects with a code: TOO_BIG, NOT_HALO_FILE or READ_FAILED. */
  pickImport(): Promise<ImportPreview | null>;
  /** Applies the import that pickImport showed. The phone's own link switches stay as they are. Rejects with NO_IMPORT or CHANGED. */
  applyImport(token: string): Promise<void>;
  cancelImport(): void;
  /** A1: what Halo's own last read found per switch that is on: counts and ids only. Reads nothing new. */
  linkStatus(): LinkStatus;
  /** A1: opens one of the four apps Halo reads from, after the package and signature check; false when it is not installed. */
  openSibling(app: SiblingApp): boolean;
  batteryNow(): BatteryNow | null;
  batteryHistory(): Promise<BatteryHistory>;
  /** Deletes every charge and the daily totals; a charge that is going on starts again from now. */
  deleteBatteryHistory(): Promise<void>;
  /** Tries the three permissions given from a computer; reads nothing into Halo. */
  checkBatteryAccess(): Promise<BatteryAccess[]>;
  /** The page a tapped notification asked for, once; null otherwise. */
  takePage(): string | null;
  addStatusListener(cb: (s: Status) => void): Subscription;
  /** A face from Design Editor was stored; the settings read before it are old. */
  addFaceAddedListener(cb: () => void): Subscription;
}

const HaloEngine: HaloEngineApi = {
  start: () => native.start(),
  stop: () => native.stop(),
  getStatus: () => native.getStatus(),
  openPermission: (kind) => native.openPermission(kind),
  probeLog: () => native.probeLog(),
  clearProbeLog: () => native.clearProbeLog(),
  getSettings: () => normalize(JSON.parse(native.getSettings())),
  setSettings: (s) => native.setSettings(JSON.stringify(s)),
  setPreview: (on) => native.setPreview(on),
  listPatterns: () => native.listPatterns(),
  renderStyle: async (patternId, colours, width, height) => String(await native.renderStyle(patternId, colours, Math.round(width), Math.round(height))),
  listApps: async () =>
    (await native.listApps()).map((a) => ({ pkg: String(a.pkg), label: String(a.label), notified: a.notified === true })),
  appIconUri: async (pkg) => (await native.appIconUri(pkg)) ?? null,
  pickBackground: async (themeId) => (await native.pickBackground(themeId)) === true,
  clearBackground: (themeId) => native.clearBackground(themeId),
  renderFacePreview: async (themeId, width, height) => String(await native.renderFacePreview(themeId, Math.round(width), Math.round(height))),
  previewAod: (themeId) => native.previewAod(themeId),
  // Each theme comes as a settings document that holds only it.
  readyThemes: () => native.readyThemes().map((g) => ({ name: String(g.name), themes: g.themes.map((json) => normalize(JSON.parse(json)).themes[0]) })),
  renderReadyTheme: async (id, width, height) => String(await native.renderReadyTheme(id, Math.round(width), Math.round(height))),
  listFaces: () => native.listFaces().map((f) => ({ id: String(f.id), name: String(f.name), supportsSeconds: f.supportsSeconds === true })),
  renderFaceThumb: async (faceId, options, colours, width, height) =>
    String(await native.renderFaceThumb(faceId, options, colours, Math.round(width), Math.round(height))),
  exportSettings: async () => (await native.exportSettings()) === true,
  pickImport: async () => {
    const r = await native.pickImport();
    return r ? { token: String(r.token), changes: Array.isArray(r.changes) ? r.changes.map(String) : [] } : null;
  },
  applyImport: (token) => native.applyImport(token),
  cancelImport: () => native.cancelImport(),
  linkStatus: () => parseLinkStatus(native.linkStatus()),
  openSibling: (app) => native.openSibling(app) === true,
  batteryNow: () => native.batteryNow() ?? null,
  batteryHistory: () => native.batteryHistory(),
  deleteBatteryHistory: () => native.deleteBatteryHistory(),
  checkBatteryAccess: () => native.checkBatteryAccess(),
  takePage: () => native.takePage() ?? null,
  addStatusListener: (cb) => native.addListener('onStatus', cb),
  addFaceAddedListener: (cb) => native.addListener('onFaceAdded', cb),
};

export default HaloEngine;
