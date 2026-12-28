import { requireNativeModule } from 'expo';

export type ClipKind = 'text' | 'secret' | 'code' | 'image' | 'file';

export interface Clip {
  id: number;
  at: number;
  kind: ClipKind;
  /** Null for secrets and codes, which are never stored readable. */
  text: string | null;
  mime: string | null;
  source: string | null;
  /** An accessibility event type, or "app" when the clipboard was read as the app or the bubble opened. */
  via: string;
  grabMs: number | null;
  /** Pinned clips are listed first and stay until deleted, except a one-time code, which goes after 10 minutes. */
  pinned: boolean;
  /** An image clip's thumbnail (a file:// address inside this app), or null. Images saved before Clipboard kept their bytes have none. */
  thumb: string | null;
  /** The name of a saved text, or null for a clip. Saved texts are listed first, in the order they were saved, and stay until deleted. */
  label: string | null;
}

/** What saving a text with a name did; anything but `saved` changed nothing. `code`: the text is only 4 to 8 digits, which is never kept. */
export type SaveTextOutcome = 'saved' | 'no_name' | 'no_text' | 'too_long' | 'code' | 'failed';

export interface ServiceState {
  enabled: boolean;
  connected: boolean;
}

interface ClipboardCoreApi {
  getServiceState(): ServiceState;
  openAccessibilitySettings(): void;
  captureNow(): void;
  recent(limit: number): Clip[];
  /** Saved texts and text clips that hold every word of `q` in the name or the text (Arabic and Urdu spellings folded), saved texts first, then pinned, then newest. A blank `q` gives none. `limit` is capped at 200. */
  search(q: string, limit: number, offset: number): Clip[];
  copy(id: number): boolean;
  remove(id: number): void;
  setPinned(id: number, pinned: boolean): void;
  /** Keeps a text under a name: a new one (`id` null), a clip (it leaves the history) or a saved text that is changed. */
  saveText(id: number | null, name: string, text: string): SaveTextOutcome;
  /** How many days unpinned clips are kept: 7, 30, 90 or 365. */
  getRetentionDays(): number;
  setRetentionDays(days: number): void;
  /** Puts this text on the clipboard. */
  copyText(text: string): void;
  /** Opens an http(s) link, the dialer for a tel: uri, or the map for a geo: query; anything else is refused. False when nothing opened. */
  openAction(uri: string): boolean;
  /** When saving is paused until, in ms since 1970: a past time or 0 when not paused, a huge number for "until I turn it back on". */
  getPausedUntil(): number;
  /** Pauses saving: '10m', '1h' or 'until-resumed'. Returns the end time. */
  pauseSaving(choice: string): number;
  resumeSaving(): void;
  /** Package names Clipboard never saves from. */
  getNeverSaveApps(): string[];
  setNeverSaveApp(pkg: string, on: boolean): void;
  /** Apps with a launcher icon, A to Z. Found with the launcher query, so no all-apps permission. */
  listLaunchableApps(): { pkg: string; label: string }[];
  /** Deletes every clip; saved texts stay. */
  clearAll(): void;
  /** JSON `{ light, dark }` palettes for the bubble, which draws without React Native. */
  setPalettes(json: string): void;
  /** Whether Nexus may read pinned text clips through the link share. Off until the owner turns it on. */
  getNexusReadsPinned(): boolean;
  setNexusReadsPinned(on: boolean): void;
  /** Opens Inflow's "Add to-do?" screen with these extras; nothing is added until the owner taps Add there. */
  addToInflow(title: string, note: string, source: string): Promise<string>;
  addListener(event: 'onClip', listener: () => void): { remove(): void };
}

export default requireNativeModule<ClipboardCoreApi>('ClipboardCore');
