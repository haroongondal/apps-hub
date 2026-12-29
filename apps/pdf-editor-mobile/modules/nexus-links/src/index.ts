import { requireOptionalNativeModule } from 'expo-modules-core';

export type { AskIdRow, AskItemRow, DebitRow, PinnedRow, RunRow } from './shares.ts';

export type ReaderId = 'inflow.ask_items' | 'inflow.ask_ids' | 'inflow.debits' | 'deputy.runs' | 'clipboard.pinned';

/** `missing`: the app is not installed or has no such share yet. `refused`: its switch or guard said no. */
export type ReadStatus = 'ok' | 'missing' | 'refused' | 'failed';

export interface ReadResult {
  status: ReadStatus;
  rows: Record<string, unknown>[];
}

export interface LinkExtras {
  'com.haroon.inflow.action.ADD_TODO': { title: string; dueAt?: number; note?: string; source?: string };
  /** `dueAts`: absent, or one per title, epoch ms in digits or '' for no time. */
  'com.haroon.inflow.action.ADD_TODOS': { titles: string[]; dueAts?: string[]; source?: string };
  'com.haroon.inflow.action.ADD_MEDICINE': { name: string; dose?: string; timesPerDay?: number; times?: string[]; note?: string; source?: string };
  'com.haroon.inflow.action.LINK_RECEIPT': { nexusItem: string; txnId: number };
  'com.haroon.deputy.action.PROPOSE_TASK': { task: string; context?: string; apps?: string[]; ref?: number };
}

export type LinkAction = keyof LinkExtras;

/** `unavailable`: no open screen, or the app is not there (code `not_installed`) or too old to know the action (code `needs_update`). `failed` with code `bad_extras` started nothing. */
export type LinkStatus = 'done' | 'cancelled' | 'failed' | 'unavailable' | 'refused';

export interface LinkResult {
  status: LinkStatus;
  code?: string;
}

export type OpenableApp = 'store' | 'ai-hub';

export interface NexusLinksModule {
  readShare(id: ReaderId, sinceId?: number): Promise<ReadResult>;
  startLink<A extends LinkAction>(action: A, extras: LinkExtras[A]): Promise<LinkResult>;
  /** Android's date dialog, opened on the day of `from`, then its time dialog: local epoch ms, a day without a time as its last moment, or null when nothing was picked. */
  pickDue(from: number): Promise<number | null>;
  /** Opens the Store or AI hub. `unavailable`: not installed, or not signed like Nexus. */
  openApp(app: OpenableApp): Promise<LinkResult>;
  /** `bytes` (8 to 32) from the phone's SecureRandom as lower-case hex: the code in each AI prompt's fences, preferred over any global crypto.getRandomValues. */
  randomHex(bytes: number): string;
  /** Whether the phone itself has a connection (a VPN alone does not count). Null: it could not be checked, which is not a yes. */
  isOnline(): boolean | null;
  /** The question Jarvis handed over, once; null when none waits. */
  takeQuestion(): string | null;
  /** Redraws the home-screen widget from files/widget.json, if one is placed. */
  refreshWidget(): void;
}

export const NexusLinks = requireOptionalNativeModule<NexusLinksModule>('NexusLinks');
