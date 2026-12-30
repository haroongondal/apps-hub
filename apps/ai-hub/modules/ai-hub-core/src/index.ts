import { requireNativeModule } from 'expo';

export type ServiceKey = 'groq' | 'gemini';
export type JobKey = 'chat' | 'vision' | 'embed' | 'transcribe';

/** What the last request or Test showed about one key. Times and an HTTP status only, never the key. */
export interface KeyHealth {
  /** `limit_passed`: it was limited and the wait is over, not yet tried again. */
  state: 'unknown' | 'ok' | 'limited' | 'limit_passed' | 'refused';
  /** When the result came (ms). Absent while unknown. */
  at?: number;
  /** While limited: when the service lets this key try again (ms). */
  until?: number;
  code?: number;
}

export interface KeyInfo {
  index: number;
  service: ServiceKey | '';
  label: string;
  health: KeyHealth;
}

export interface ModelChoice {
  service: ServiceKey;
  model: string;
}

/** Counts of what an app asked for over a period. Never any text, and images and texts are counted, not kept. */
export interface UsageCounts {
  calls: number;
  inputTokens: number;
  outputTokens: number;
  images: number;
  texts: number;
  /** Seconds of audio, counted only when the caller asked for timed segments. */
  audioSeconds: number;
}

export interface UsagePeriod extends UsageCounts {
  byJob: Partial<Record<JobKey, UsageCounts>>;
}

export interface AppInfo {
  packageName: string;
  label: string;
  /** False once the app is gone from the phone; only then can removeApp forget it. */
  installed: boolean;
  enabled: boolean;
  /** Asked to use AI before the owner turned it on or off. */
  pending: boolean;
  /** When it last asked while not allowed, in ms; 0 when it never asked. A never-allowed app has lastUsed 0. */
  pendingAt: number;
  calls: number;
  inputTokens: number;
  outputTokens: number;
  lastUsed: number;
  /** Since local midnight. */
  today: UsagePeriod;
  /** The last 30 days, today included. */
  last30: UsagePeriod;
}

/** One finished request. The log never holds what was asked or answered. A failed one carries the error kind, the provider's HTTP status and whether the other service was tried, never the provider's text. */
export interface CallInfo {
  packageName: string;
  label: string;
  job: JobKey;
  service: ServiceKey;
  time: number;
  error?: string;
  code?: number;
  fellBack?: boolean;
  detail?: string;
}

interface AiHubCoreApi {
  apiVersion(): number;
  keys(): Promise<KeyInfo[]>;
  addKey(key: string): Promise<void>;
  removeKey(index: number): Promise<void>;
  clearKeys(): Promise<void>;
  testKey(index: number): Promise<KeyHealth>;
  models(): Promise<Record<JobKey, ModelChoice>>;
  setModel(job: JobKey, service: ServiceKey, model: string): Promise<void>;
  apps(): Promise<AppInfo[]>;
  setAppEnabled(packageName: string, enabled: boolean): Promise<void>;
  removeApp(packageName: string): Promise<void>;
  calls(): Promise<CallInfo[]>;
  clearCalls(): Promise<void>;
}

const native = requireNativeModule<AiHubCoreApi>('AiHubCore');

/** The native contract version, so the JS side can refuse a stale build. */
export function apiVersion(): number {
  const v = native.apiVersion();
  return typeof v === 'number' && Number.isInteger(v) ? v : 0;
}

/** Labels only: a key itself never leaves the native side. */
export const keys = (): Promise<KeyInfo[]> => native.keys();
export const addKey = (key: string): Promise<void> => native.addKey(key);
export const removeKey = (index: number): Promise<void> => native.removeKey(index);
export const clearKeys = (): Promise<void> => native.clearKeys();
/** Makes one 1-token chat call with this key alone and saves what it shows. */
export const testKey = (index: number): Promise<KeyHealth> => native.testKey(index);
export const models = (): Promise<Record<JobKey, ModelChoice>> => native.models();
export const setModel = (job: JobKey, service: ServiceKey, model: string): Promise<void> => native.setModel(job, service, model);
export const apps = (): Promise<AppInfo[]> => native.apps();
export const setAppEnabled = (packageName: string, enabled: boolean): Promise<void> => native.setAppEnabled(packageName, enabled);
/** Forgets an app that is gone from the phone: its switch, counts and logged requests. Refused while it is installed. */
export const removeApp = (packageName: string): Promise<void> => native.removeApp(packageName);
export const calls = (): Promise<CallInfo[]> => native.calls();
export const clearCalls = (): Promise<void> => native.clearCalls();

interface JarvisApi {
  /** One chat request through the hub's own service, Groq only (JarvisRequest.kt refuses the rest). Rejects with the hub's error kind as `code`. */
  ask(requestJson: string): Promise<string>;
  phoneFacts(): { alarmAt: number | null; alarmApp: string | null; battery: number | null; charging: boolean; freeBytes: number | null; totalBytes: number | null };
  // `card` is the number the card was opened with: a card that was closed or replaced can't act any more.
  /** The phone's speech window. `code` is its result code; null when a newer window or card took its place. */
  listen(card: number, tag: string, prompt: string): Promise<{ code: number; text: string | null } | null>;
  handOver(card: number, action: string, extras: Record<string, unknown>): Promise<string>;
  /** The fingerprint or screen lock, once for each card. A null message: the owner closed the prompt. */
  unlock(card: number): Promise<{ ok: boolean; message: string | null }>;
  /** What the owner chose in that app: Jarvis is off, asks for the fingerprint, or needs nothing (Inflow alone, and it opens this card to it). Holds nothing else. */
  asks(card: number, app: 'inflow' | 'deputy'): Promise<'off' | 'fingerprint' | 'nothing'>;
  /** One of Inflow's two lists for Jarvis between two times. `locked` while the card is not open to it (`unlock`, or `asks` said `nothing`): then nothing was read. */
  readInflow(card: number, share: 'money_total' | 'coming_up', from: number, to: number): Promise<{ status: 'rows'; columns: string[]; rows: unknown[][] } | { status: 'no_answer' | 'not_installed' | 'locked' }>;
  /** Deputy's last reading of the broker app, always after `unlock`. */
  readBroker(card: number): Promise<{ status: 'rows'; columns: string[]; rows: unknown[][] } | { status: 'no_answer' | 'not_installed' | 'locked' }>;
  openApp(app: 'inflow'): boolean;
  openCard(): boolean;
  closeCard(card: number): void;
  /** The app whose Jarvis button opened this card; null for every other way in. */
  openedFrom(card: number): 'inflow' | 'deputy' | 'nexus' | null;
  /** Whether the lock screen is up. `listen` then answers null without opening anything. */
  isLocked(): boolean;
  isAssistant(): boolean;
  openAssistantSettings(): boolean;
  addTile(): Promise<'added' | 'not_added' | 'unsupported'>;
  getLanguage(): string | null;
  setLanguage(id: string): void;
  /** An open card was opened again: which of the two entries, and its new number. */
  addListener(event: 'onRestart', listener: (e: { own: boolean; card: number }) => void): { remove(): void };
}

export const jarvis = requireNativeModule<JarvisApi>('Jarvis');
