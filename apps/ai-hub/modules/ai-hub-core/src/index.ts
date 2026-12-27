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
