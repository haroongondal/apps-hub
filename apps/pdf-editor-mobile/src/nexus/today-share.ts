import { File, Paths } from 'expo-file-system';
import { NexusLinks } from 'nexus-links';
import { AppState } from 'react-native';

import { metaFlags, TODAY_KEY } from './meta-flags';
import { closedFile, createHeartbeat, todayQueue } from './share-files';
import { buildTodaySnapshot, todayWindow, WIDGET_DAYS } from './today';
import { onQueueChange, openKnowledge } from './worker';

// Paths.document is the app's filesDir, where ai_source goes and where the provider in nexus-links reads today.json and last_seen.
// A temp file moved into place, so a reader sees the old file, nothing, or the new one, never half of one.
function writeAtomic(name: string, text: string): void {
  const tmp = new File(Paths.document, `${name}.tmp`);
  const target = new File(Paths.document, name);
  if (tmp.exists) tmp.delete();
  tmp.write(text);
  if (target.exists) target.delete(); // File.move doesn't document overwriting
  tmp.move(target);
}

const closed = (name: string) =>
  closedFile({
    write: (text) => writeAtomic(name, text),
    remove: () => {
      const target = new File(Paths.document, name);
      if (target.exists) target.delete();
    },
  });
const today = closed('today.json');
const heartbeat = createHeartbeat({ now: Date.now, write: (text) => writeAtomic('last_seen', text) });
const share = todayQueue({
  file: today,
  async snapshot() {
    const kn = await openKnowledge();
    const on = await metaFlags(kn.lib.db).get(TODAY_KEY);
    const now = Date.now();
    const rows = on ? await kn.lib.dueBetween(...todayWindow(now)) : [];
    return buildTodaySnapshot(rows, on, now);
  },
  setOn: async (on) => metaFlags((await openKnowledge()).lib.db).set(TODAY_KEY, on),
});

// The home-screen widget's own copy, read by nexus-links in this app only: no sharing switch, and a longer look ahead.
const widget = todayQueue({
  file: closed('widget.json'),
  async snapshot() {
    const now = Date.now();
    return buildTodaySnapshot(await (await openKnowledge()).lib.dueBetween(...todayWindow(now, WIDGET_DAYS)), true, now, WIDGET_DAYS);
  },
  setOn: async () => {},
});

/** Rewrites files/today.json and the widget's files/widget.json from the due dates and the switch. Call it when either changes. Never throws. */
export async function refreshTodayShare(): Promise<void> {
  await Promise.all([share.refresh(), widget.refresh()]);
  NexusLinks?.refreshWidget();
}

export async function todayShareOn(): Promise<boolean> {
  return metaFlags((await openKnowledge()).lib.db).get(TODAY_KEY);
}

export const setTodayShare = (on: boolean): Promise<void> => share.set(on);

export const beatHeartbeat = (): boolean => heartbeat.beat();

/** On app start, on coming back to the foreground and after each worker step (the heartbeat is throttled to once a minute). */
export function startShares(): () => void {
  const open = () => {
    beatHeartbeat();
    void refreshTodayShare();
  };
  open();
  const sub = AppState.addEventListener('change', (state) => {
    if (state === 'active') open();
    // Leaving Nexus: a due date changed on a screen that does not call refresh itself still reaches the widget.
    else if (state === 'background') void refreshTodayShare();
  });
  const off = onQueueChange(beatHeartbeat);
  return () => {
    sub.remove();
    off();
  };
}
