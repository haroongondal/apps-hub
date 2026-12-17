// ux-audit A1: what Halo's own last read of the other apps found, as the native module reports it (Links.status). Ids,
// counts, one flag and a time only: never a title, line or name from another app. In memory on the phone, never stored.

export type SourceId = 'tunnelwall_shield' | 'homenet_devices' | 'inflow_waiting' | 'deputy_waiting' | 'inflow_briefing';
/** not_installed: the app is missing or not our signed sibling; no_answer: it refused, timed out or gave no cursor. */
export type Reach = 'not_installed' | 'no_answer' | 'answered';

export interface SourceStatus {
  id: SourceId;
  /** null until a read has landed since Halo opened (or since the switch went on). */
  reach: Reach | null;
  count: number;
  /** TunnelWall only: it sees a network you do not trust now. */
  alert: boolean;
  /** Inflow's briefing only: private lines arrived but are hidden while Show private briefing lines is off. */
  hiddenPrivate: boolean;
}

export interface LinkStatus {
  readAt: number | null;
  sources: SourceStatus[];
}

/** The apps the Links screen can open (the native side maps them to packages and checks the signature first). */
export type SiblingApp = 'inflow' | 'deputy' | 'tunnelwall' | 'homenet';

const IDS: readonly SourceId[] = ['tunnelwall_shield', 'homenet_devices', 'inflow_waiting', 'deputy_waiting', 'inflow_briefing'];
const REACHES: readonly Reach[] = ['not_installed', 'no_answer', 'answered'];

/** Checks what the bridge sent; anything unexpected is dropped, so a bad value shows as "not read yet", never as data. */
export function parseLinkStatus(raw: unknown): LinkStatus {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const readAt = typeof r.readAt === 'number' && Number.isFinite(r.readAt) && r.readAt > 0 ? r.readAt : null;
  const sources: SourceStatus[] = [];
  for (const s of Array.isArray(r.sources) ? r.sources : []) {
    if (!s || typeof s !== 'object') continue;
    const o = s as Record<string, unknown>;
    if (!IDS.includes(o.id as SourceId) || sources.some((x) => x.id === o.id)) continue;
    const reach = REACHES.includes(o.reach as Reach) ? (o.reach as Reach) : null;
    const count = typeof o.count === 'number' && Number.isInteger(o.count) && o.count >= 0 && o.count <= 1000 ? o.count : 0;
    sources.push({ id: o.id as SourceId, reach, count, alert: o.alert === true, hiddenPrivate: o.hiddenPrivate === true });
  }
  return { readAt, sources };
}
