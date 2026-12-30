import { requireNativeModule } from 'expo';

export interface ServiceState {
  /** Switched on in Settings; it may not be bound yet right after a boot. */
  accessibilityEnabled: boolean;
  /** The service is bound and running now. Enabled but not connected means Android or the phone stopped it. */
  connected: boolean;
  notificationsAllowed: boolean;
  batteryUnrestricted: boolean;
  keySet: boolean;
  /** Optional: lets find_contact read numbers. */
  contactsAllowed: boolean;
  /** Optional: lets make_video read photos. */
  photosAllowed: boolean;
  runActive: boolean;
}

export interface ApiKey {
  id: string;
  /** The key's last four characters, so the owner can tell keys apart. */
  ending: string;
}

export interface TreeDump {
  pkg: string | null;
  nodes: number;
  text: string;
}

export type RunStatus = 'done' | 'failed' | 'stopped' | 'declined' | 'capped' | 'interrupted';

export interface Gate {
  id: string;
  kind: 'confirm' | 'question';
  app: string;
  /** For a question, the question itself. */
  action: string;
  target: string | null;
  /** All of what an approval does, line by line (an event's day, times and calendar). */
  details?: string | null;
  draftText: string | null;
  reason: string | null;
  options: string[];
  expiresAt: number;
  /** Whether the OK screen asks TunnelWall for "This Wi-Fi isn't trusted". Screen only: never part of the gate's decision. */
  payment?: boolean;
}

export type RunEvent =
  | {
      type: 'step';
      runId: string;
      n: number;
      app: string;
      action: string;
      verdict: 'allow' | 'confirm' | 'deny' | 'none' | 'question';
      result: string;
      costUsd: number;
      /** The model call that chose the step, and the action plus the wait for the screen to settle. 0 in older runs. */
      modelMs: number;
      actMs: number;
    }
  | { type: 'gate'; runId: string; gate: Gate }
  | { type: 'finished'; runId: string; status: RunStatus; summary: string | null; costUsd: number };

export interface RunSnapshot {
  runId: string | null;
  active: boolean;
  events: RunEvent[];
  gate: Gate | null;
}

export type TrustLevel = 'blocked' | 'read_only' | 'standard';

export interface AppTrust {
  pkg: string;
  label: string;
  trust: TrustLevel;
  /** A money app by default, so it needs its name typed before it can be standard. */
  financial: boolean;
  /** What Deputy uses until the owner changes it; setting this level clears the owner's choice. */
  defaultTrust: TrustLevel;
}

/** Prices are dollars per million tokens. With `customPrices` false they are the known model's published prices. */
export interface Settings {
  baseUrl: string;
  model: string;
  /** The known model's name, or '' for one Deputy doesn't know. Read-only. */
  knownModel: string;
  customPrices: boolean;
  inputPerM: number;
  cachedPerM: number;
  outputPerM: number;
  maxSteps: number;
  maxCostUsd: number;
  maxMinutes: number;
  dailyCostUsd: number;
}

/** A model whose prices Deputy knows. A model that can't read `images` works from the screen's text only. */
export interface KnownModel {
  name: string;
  baseUrl: string;
  model: string;
  images: boolean;
  inputPerM: number;
  cachedPerM: number;
  outputPerM: number;
}

export interface RunSummary {
  runId: string;
  task: string;
  startedAt: number;
  status: RunStatus | 'running';
  summary: string | null;
  costUsd: number;
  steps: number;
}

export interface SavedTask {
  id: string;
  name: string;
  task: string;
  /** Package names. Empty means any app the trust table allows. */
  apps: string[];
}

/** What an import would add, task by task, so the owner reads the text before Add. Days run 1 (Monday) to 7 (Sunday). */
export interface TaskImportPreview {
  tasks: number;
  schedules: number;
  skipped: number;
  summary: string;
  taskItems: { name: string; task: string; apps: string[] }[];
  scheduleItems: { name: string; task: string; hour: number; minute: number; days: number[] }[];
}

/** A task Deputy starts by itself. Days run from 1 (Monday) to 7 (Sunday); every day, weekdays and weekly are all day sets. */
export interface Schedule {
  id: string;
  name: string;
  task: string;
  hour: number;
  minute: number;
  days: number[];
  enabled: boolean;
  createdAt: number;
  /** Epoch ms of the next start, or null when switched off. */
  nextRunAt: number | null;
}

/** `running` and `waiting` (at a step that needs the owner's OK) describe only the run going on now. */
export type ScheduleOutcome = 'running' | 'waiting' | 'finished' | 'stopped' | 'failed' | 'skipped';

export interface ScheduleRun {
  at: number;
  outcome: ScheduleOutcome;
  /** The run's summary, or why Deputy skipped it. */
  summary: string;
  /** Links to the run's steps in History while they are kept; null for a skip. */
  runId: string | null;
}

/** Text another app shared with Deputy, cleaned and cut to 4,000 characters (`cut` says it was cut). Someone else wrote it. */
export interface SharedText {
  text: string;
  subject: string | null;
  cut: boolean;
}

export interface AppRef {
  pkg: string;
  label: string;
}

/** A task written about shared text, or proposed by a signed sibling app (`source` is its label). Only `instruction` is the task; `text` reaches the model as information only; `apps`, when any, limit the run. */
export interface Draft {
  id: string;
  instruction: string;
  text: string;
  subject: string | null;
  createdAt: number;
  source: string | null;
  apps: AppRef[];
}

/** A task another of the owner's apps proposed. `instruction` is its suggestion; `text` is someone else's words (may be empty). */
export interface Proposal {
  id: string;
  instruction: string;
  text: string;
  source: string;
  apps: AppRef[];
}

/**
 * What the Quick Settings tile or a pinned saved-task shortcut asked to show: an empty task, a saved task's text (looked up in Deputy by
 * the shortcut's id), or that the saved task was deleted. It only fills the screen; Start there is the owner's tap.
 */
export type QuickDraft =
  | { kind: 'new' }
  | { kind: 'task'; id: string; name: string; task: string; apps: AppRef[] }
  | { kind: 'deleted' };

/** The widget's Saved, History and Repeating buttons: a part of the screen to show, no draft. */
export interface ShowPlace {
  kind: 'show';
  place: 'saved' | 'history' | 'repeat';
}

export interface LinkShares {
  waiting: boolean;
  runs: boolean;
  /** Jarvis (AI hub) may show the last reading of the broker app. */
  broker: boolean;
}

/** `proposalId` is set only for a draft that another app proposed: the Start tap then tells that app (Inflow: a bill was started). */
export type DraftInput = Omit<Draft, 'id' | 'createdAt'> & { id: string | null; proposalId?: string | null };

interface DeputyAgentApi {
  getServiceState(): ServiceState;
  openAccessibilitySettings(): void;
  openAppInfo(): void;
  openBatterySettings(): void;
  /** False when the service isn't connected, so the caller must send the owner to Accessibility settings. */
  disableService(): boolean;
  startRun(task: string, allowedApps?: string[] | null): { runId: string | null; error: string | null };
  stopRun(): void;
  /** False when the gate is unknown, already answered or expired. A question's answer never counts as approval. */
  resolveGate(gateId: string, approve: boolean, text: string | null): boolean;
  getRun(): RunSnapshot;
  /** True only while TunnelWall's Shields is on and says this network is not trusted; false on any refusal, timeout (2 s) or bad row. */
  untrustedWifi(): Promise<boolean>;
  listRuns(limit: number): RunSummary[];
  getRunLog(runId: string): RunEvent[];
  /** Deletes one finished run; false when it is unknown or still running. Today's spend still counts toward the daily limit. */
  deleteRun(runId: string): boolean;
  /** Keeps a run in progress, and today's spend still counts toward the daily limit. */
  clearHistory(): void;
  listApps(): Promise<AppTrust[]>;
  /** Copy for the screen when the change isn't allowed, or null once saved. */
  setAppTrust(pkg: string, level: TrustLevel, typedConfirmation: string | null): Promise<string | null>;
  getSettings(): Settings;
  knownModels(): KnownModel[];
  /** Copy for the screen when a value isn't valid, or null once saved. Keys stay with the address they were saved for. */
  setSettings(settings: Settings): string | null;
  listSavedTasks(): SavedTask[];
  saveTask(task: Omit<SavedTask, 'id'> & { id: string | null }): { id: string | null; error: string | null };
  /** Also switches off that task's home screen shortcut, which then says "This task was deleted". */
  deleteTask(id: string): void;
  /** Asks the launcher to add a shortcut that opens this saved task as a draft. Null once asked; copy for the screen when it can't. */
  pinTask(id: string): string | null;
  /** The tile's, a shortcut's or the widget's request since the last call, once; null when there is none. Starts nothing. */
  takeQuickDraft(): QuickDraft | ShowPlace | null;
  /** The text shared with Deputy since the last call, once; null when there is none. */
  takeSharedText(): SharedText | null;
  /** The proposed task since the last call, once; null when there is none. */
  takeProposal(): Proposal | null;
  /** Tells the app that proposed it whether the owner kept it (saved or started) or closed it. Starts nothing. */
  settleProposal(id: string, kept: boolean): void;
  listDrafts(): Draft[];
  saveDraft(draft: DraftInput): { id: string | null; error: string | null };
  deleteDraft(id: string): void;
  /** Only the owner's Start tap may call this: a share must never start a run by itself. */
  startDraft(draft: DraftInput): { runId: string | null; error: string | null };
  /** All off until the owner turns them on. */
  getLinkShares(): LinkShares;
  setLinkShare(name: keyof LinkShares, on: boolean): void;
  /** When Deputy last saw the broker app's account page (epoch ms), or null without a reading. The figures never come to the screen. */
  brokerReadAt(): number | null;
  deleteBrokerReading(): void;
  listSchedules(): Schedule[];
  /**
   * Copy for the screen when a value isn't valid, or null error once saved; saving also sets the next start. `notice` is one
   * sentence for the Repeating tab when the task reads like a payment: Deputy never starts it by itself, only on Run now.
   */
  saveSchedule(schedule: Omit<Schedule, 'id' | 'createdAt' | 'nextRunAt'> & { id: string | null }): { id: string | null; error: string | null; notice: string | null };
  deleteSchedule(id: string): void;
  /**
   * Opens the system "save as" picker, then writes one JSON file of the saved tasks and repeating tasks (text, apps, time, days, on/off).
   * Never the AI key, run history or anything a run saw. Resolves null when the owner cancels the picker.
   */
  exportTasks(): Promise<{ tasks: number; schedules: number } | null>;
  /** Opens the system file picker and reads the file; adds nothing. Resolves null on cancel, rejects with plain copy for a file Deputy refuses. */
  pickTaskImport(): Promise<TaskImportPreview | null>;
  /** Adds what `pickTaskImport` read. Imported repeating tasks arrive switched off. Only the owner's Add tap may call this. */
  commitTaskImport(): { tasks: number; schedules: number };
  cancelTaskImport(): void;
  /** Newest first, up to 30 from the last 30 days. */
  listScheduleRuns(id: string): ScheduleRun[];
  /** The keys for the current address, in the order a run tries them; when one reaches its limit, the next takes over. */
  listApiKeys(): ApiKey[];
  /** Copy for the screen, or null once saved. */
  addApiKey(key: string): string | null;
  removeApiKey(id: string): void;
  testProvider(keyId: string): Promise<{ ok: boolean; message: string }>;
  setPalette(json: string): void;
  /** Listens in the language from `getSpeechLanguage`. Resolves null when nothing was heard; rejects with plain copy when the phone can't listen. */
  listen(prompt: string): Promise<string | null>;
  /** 'en', 'ur' or 'ar'; English until the owner picks another. */
  getSpeechLanguage(): string;
  setSpeechLanguage(id: string): void;
  /** Debug: waits so the owner can switch apps, then dumps the app in front. Never dumps Deputy's own screens. */
  dumpForegroundTree(delaySeconds: number): Promise<TreeDump>;
  copyToClipboard(text: string): void;
  addListener(event: 'onRunEvent', listener: (e: RunEvent) => void): { remove(): void };
  /** Something was shared with Deputy while it is open: call `takeSharedText`. */
  addListener(event: 'onShare', listener: () => void): { remove(): void };
  /** Another app proposed a task while Deputy is open: call `takeProposal`. */
  addListener(event: 'onProposal', listener: () => void): { remove(): void };
  /** The tile, a pinned shortcut or the widget was tapped while Deputy is open: call `takeQuickDraft`. */
  addListener(event: 'onQuickDraft', listener: () => void): { remove(): void };
}

export default requireNativeModule<DeputyAgentApi>('DeputyAgent');
