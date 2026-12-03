// ux-audit A1: the status line under each Links switch, from Halo's own last read. Counts and the time of the read only;
// never a title, line or name from another app. The Links screen is in the unlocked app, never on the lock screen.
import type { LinkStatus, SiblingApp, SourceId, SourceStatus } from '../modules/halo-engine/src/linkStatus.ts';

interface Source {
  app: SiblingApp;
  name: string;
  /** The other app's own switch for this share, word for word; null when it has none (Inflow's suggestions). */
  needs: string | null;
  some: (n: number, alert: boolean) => string;
  none: string;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export const SOURCES: Record<SourceId, Source> = {
  tunnelwall_shield: {
    app: 'tunnelwall',
    name: 'TunnelWall',
    needs: 'Shields',
    some: (_n, alert) => (alert ? 'TunnelWall sees a network you do not trust' : 'Shields is on in TunnelWall'),
    none: 'Shields is off in TunnelWall',
  },
  homenet_devices: {
    app: 'homenet',
    name: 'HomeNet',
    needs: 'Share with my other Haroon apps',
    some: (n) => `${plural(n, 'new device', 'new devices')} from HomeNet`,
    none: 'No new devices from HomeNet',
  },
  inflow_waiting: {
    app: 'inflow',
    name: 'Inflow',
    needs: null,
    some: (n) => `${n} waiting from Inflow`,
    none: 'Nothing waiting from Inflow',
  },
  deputy_waiting: {
    app: 'deputy',
    name: 'Deputy',
    needs: 'Share what is waiting with my other Haroon apps',
    some: (n) => `${n} waiting from Deputy`,
    none: 'Nothing waiting from Deputy',
  },
  inflow_briefing: {
    app: 'inflow',
    name: 'Inflow',
    needs: 'Show my morning briefing in Halo',
    some: (n) => `${plural(n, 'briefing line', 'briefing lines')} from Inflow`,
    none: 'No briefing from Inflow yet',
  },
};

/** Which Links group shows which sources. */
export const GROUP_SOURCES: Record<'safety' | 'waiting' | 'briefing', readonly SourceId[]> = {
  safety: ['tunnelwall_shield', 'homenet_devices'],
  waiting: ['inflow_waiting', 'deputy_waiting'],
  briefing: ['inflow_briefing'],
};

export const hhmm = (ms: number): string => {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

export interface LinkLine {
  id: SourceId;
  text: string;
  /** The app to offer "Open <name>" for: only when nothing arrives and the fix is in that app. */
  open: SiblingApp | null;
  openLabel: string | null;
}

export function linkLine(s: SourceStatus, readAt: number | null): LinkLine {
  const src = SOURCES[s.id];
  const at = readAt === null ? null : hhmm(readAt);
  // TunnelWall serves its row only while Shields is on, so no row means it is off; for the others no rows may just mean
  // nothing is there, so the line says what to check.
  const fix = (lead: string): string => {
    if (!src.needs) return `${lead} ${src.name} suggests things only while Use AI is on in its Settings.`;
    if (s.id === 'tunnelwall_shield') return `${lead} Turn on ${src.needs} in ${src.name}.`;
    return `${lead} If you expect something, check that ${src.needs} is on in ${src.name}.`;
  };
  const offer = (text: string): LinkLine => ({ id: s.id, text, open: src.app, openLabel: `Open ${src.name}` });
  if (s.reach === null || at === null) return { id: s.id, text: `Halo has not read ${src.name} yet.`, open: null, openLabel: null };
  if (s.reach === 'not_installed') return { id: s.id, text: `${src.name} is not installed from your Store.`, open: null, openLabel: null };
  if (s.reach === 'no_answer') return offer(src.needs ? `${src.name} did not answer at ${at}. In ${src.name}, check that ${src.needs} is on.` : `${src.name} did not answer at ${at}.`);
  if (s.count > 0) return { id: s.id, text: `${src.some(s.count, s.alert)}, read ${at}.`, open: null, openLabel: null };
  // Inflow sent its briefing, but only private lines: the fix is Halo's own switch, so no Open Inflow.
  if (s.hiddenPrivate) return { id: s.id, text: `Only private lines arrived, read ${at}. Turn on Show private briefing lines in the preview to see them.`, open: null, openLabel: null };
  return offer(fix(`${src.none}, read ${at}.`));
}

/** The lines for one group, in the group's order, for the sources the switches on now read. */
export function groupLines(status: LinkStatus, group: keyof typeof GROUP_SOURCES): LinkLine[] {
  return GROUP_SOURCES[group].flatMap((id) => {
    const s = status.sources.find((x) => x.id === id);
    return s ? [linkLine(s, status.readAt)] : [];
  });
}
