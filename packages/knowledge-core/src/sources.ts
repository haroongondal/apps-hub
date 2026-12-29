import { normalizeForSearch, type ItemSource, type SourceApp } from '@apps-hub/library-core';

import { pruneConcepts, type Knowledge } from './knowledge.ts';

export type SourceStatus = 'ready' | 'off' | 'missing';

export interface SourceRow {
  id: number;
  text: string;
  at: number;
  from: string | null;
}

/** A reader throws or returns null when the app could not be read, so an unreachable app never looks empty and nothing is deleted. */
export type SourceProvider = PagedSource | SnapshotSource;
export interface PagedSource {
  status(): Promise<SourceStatus>;
  items(sinceId: number, limit: number): Promise<unknown[] | null>;
  liveIds(sinceId: number): Promise<unknown[] | null>;
}
export interface SnapshotSource {
  status(): Promise<SourceStatus>;
  snapshot(): Promise<unknown[] | null>;
}

export interface SwitchStore {
  get(app: SourceApp): Promise<boolean>;
  set(app: SourceApp, on: boolean): Promise<void>;
}

export interface SyncReport {
  status: SourceStatus | 'disabled' | 'failed';
  added: number;
  updated: number;
  removed: number;
  error?: string;
}

export const MAX_SOURCE_TEXT = 8000;
const MAX_FROM = 60;
const MAX_ID_PAGES = 1000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const NAMES: Record<SourceApp, { app: string; thing: string }> = {
  inflow: { app: 'Inflow', thing: 'message' },
  clipboard: { app: 'Clipboard', thing: 'pin' },
  deputy: { app: 'Deputy', thing: 'run' },
};
const LINE_BREAKS = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]+/gu;
// A lone surrogate (half an emoji from a bad cut in another app) is no text; a whole pair is one code point and stays.
const LONE_SURROGATE = /\p{Cs}/gu;
// Date's own limit: a later time has no day to show.
const MAX_DATE_MS = 8.64e15;
const CONTROL_BUT_LINES = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const OTP_WORDS = 'otp|one[- ]?time|verification|verify|passcode|pass code|security code|log[- ]?in code|sign[- ]?in code|auth(?:entication)? code|2fa|code';
// A code alone or split once by a space or dash ("482 913", "482-913"), as Inflow and Clipboard read it; spaces and dashes are folded first.
// Owner ruling (Wave 9): one space or dash between every digit ("4 8 2 9 1 3") counts too, next to a code word.
const DIGITS = '(?<!\\d)(?:\\d{4,8}|\\d{2,4}[- ]\\d{2,4}|(?<!\\d[- ])\\d(?:[- ]\\d){3,7}(?![- ]\\d))(?!\\d)';
// A code word may touch the code ("OTP482913", "otp_482913", "482913OTP"): only a letter on either side makes it part of a longer word.
const OTP_WORD = `(?<![a-z])(?:${OTP_WORDS})(?![a-z])`;
const OTP_NEAR = new RegExp(`${OTP_WORD}[\\s\\S]{0,40}${DIGITS}|${DIGITS}[\\s\\S]{0,40}${OTP_WORD}`, 'i');
const BARE_CODE = /^\s*(?:[a-z]{1,3}-)?\d{4,8}\s*\.?\s*$/i;
// The same split forms as DIGITS, alone (Clipboard's ClipKind and Inflow's rule): split once by a space or dash, or three groups of two or
// three split by spaces (three dash groups read as dates), 4 to 8 digits in all.
const BARE_SPLIT = /^\s*(?:\d{2,4} ?- ?\d{2,4}|\d{2,4} \d{2,4}|\d{2,3} \d{2,3} \d{2,3})\s*\.?\s*$/;
const bareSplit = (text: string) => BARE_SPLIT.test(text) && (text.match(/\d/g) ?? []).length <= 8;
// "code" in Urdu (کوڈ, کود) and Arabic (كود, رمز), as whole words, with و, ال, بال, ل or لل before and ك or كم after. The text is folded
// first like the Library's search (NFKC, so full-width digits too; tatweel and marks off; Arabic kaf and yeh to Urdu's).
const LOCAL_WORDS = '(?<![\\p{L}\\p{M}])\u0648?(?:\u0627\u0644|\u0628\u0627\u0644|\u0644\u0644|\u0644)?(?:\u06A9\u0648\u0688|\u06A9\u0648\u062F|\u0631\u0645\u0632|\u0627\u0648\\s*\u0679\u06CC\\s*\u067E\u06CC)(?:\u06A9\u0645|\u06A9)?(?![\\p{L}\\p{M}])';
const LOCAL_NEAR = new RegExp(`${LOCAL_WORDS}[\\s\\S]{0,40}${DIGITS}|${DIGITS}[\\s\\S]{0,40}${LOCAL_WORDS}`, 'u');
const NATIVE_DIGITS = /[\u0660-\u0669\u06F0-\u06F9]/g;
export const asciiDigits = (text: string) => text.replace(NATIVE_DIGITS, (d) => String(d.charCodeAt(0) - (d.charCodeAt(0) >= 0x06f0 ? 0x06f0 : 0x0660)));

const isId = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) > 0;
const markKey = (app: SourceApp) => `source_mark:${app}`;
const rescanKey = (app: SourceApp) => `source_rescan:${app}`;
const SET_META = 'INSERT INTO kn_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value';

export const dayLabel = (ms: number) => {
  const d = new Date(ms);
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
};

export const sourceLabel = (s: Pick<ItemSource, 'app' | 'sourceAt'>) => `From ${NAMES[s.app].app} ${NAMES[s.app].thing}, ${dayLabel(s.sourceAt)}`;

export function sourceTitle(app: SourceApp, row: SourceRow): string {
  const day = dayLabel(row.at);
  if (app === 'inflow') return row.from ? `Message from ${row.from}, ${day}` : `Message, ${day}`;
  return app === 'clipboard' ? `Pinned clip, ${day}` : `Deputy run, ${day}`;
}

export const sourceBody = (app: SourceApp, row: SourceRow) =>
  `${sourceLabel({ app, sourceAt: row.at })}${row.from ? `, from ${row.from}` : ''}\n\n${row.text}`;

export const looksLikeOneTimeCode = (raw: string) => {
  const text = asciiDigits(normalizeForSearch(raw)).replace(/\p{Cf}+/gu, '').replace(/[\p{Zs}\t]+/gu, ' ').replace(/[\u2010-\u2015\u2212]/g, '-');
  return BARE_CODE.test(text) || bareSplit(text) || OTP_NEAR.test(text) || LOCAL_NEAR.test(text);
};

function cutText(text: string, max = MAX_SOURCE_TEXT): string {
  const cut = text.slice(0, max);
  const last = cut.charCodeAt(cut.length - 1);
  return last >= 0xd800 && last <= 0xdbff ? cut.slice(0, -1) : cut;
}

export function cleanRow(raw: unknown): SourceRow | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { id, text, at, from } = raw as Record<string, unknown>;
  if (!isId(id) || typeof text !== 'string' || !Number.isSafeInteger(at) || (at as number) < 0 || (at as number) > MAX_DATE_MS) return null;
  if (from !== undefined && from !== null && typeof from !== 'string') return null;
  const body = cutText(text.replace(CONTROL_BUT_LINES, ' ').replace(LONE_SURROGATE, ' ').trim()).trim();
  if (!body) return null;
  const sender = typeof from === 'string' ? cutText(from.replace(LINE_BREAKS, ' ').trim(), MAX_FROM).trim() : '';
  return { id, text: body, at: at as number, from: sender || null };
}

const answer = (x: unknown[] | null, what: string): unknown[] => {
  if (!Array.isArray(x)) throw new Error(`The app did not answer the ${what} request.`);
  return x;
};
const idOf = (raw: unknown): number | null => {
  const id = typeof raw === 'object' && raw !== null ? (raw as { id?: unknown }).id : undefined;
  return isId(id) ? id : null;
};

class Stale extends Error {}

export class SourceSync {
  private readonly kn: Knowledge;
  private readonly providers: Partial<Record<SourceApp, SourceProvider>>;
  private readonly switches: SwitchStore;
  private readonly epochs = new Map<SourceApp, number>();

  constructor(kn: Knowledge, providers: Partial<Record<SourceApp, SourceProvider>>, switches: SwitchStore) {
    this.kn = kn;
    this.providers = providers;
    this.switches = switches;
  }

  private epoch = (app: SourceApp) => this.epochs.get(app) ?? 0;

  // A switch-off that failed after its copies went can leave a read mark behind; switched on again before any run
  // finished it, the next run would read only rows above the mark, so a mark with no copies is cleared first.
  async turnOn(app: SourceApp): Promise<void> {
    if (!(await this.switches.get(app)) && !(await this.kn.lib.listSourceIds(app)).length) {
      await this.kn.lib.db.run('DELETE FROM kn_meta WHERE key IN (?, ?)', [markKey(app), rescanKey(app)]);
    }
    await this.switches.set(app, true);
  }

  async turnOff(app: SourceApp): Promise<number> {
    this.epochs.set(app, this.epoch(app) + 1);
    await this.switches.set(app, false);
    return this.wipe(app);
  }

  private async wipe(app: SourceApp): Promise<number> {
    const db = this.kn.lib.db;
    // The marks go first: copies left by a failed delete are only read again, never skipped.
    await db.run('DELETE FROM kn_meta WHERE key IN (?, ?)', [markKey(app), rescanKey(app)]);
    const removed = await this.kn.lib.deleteAllFromSource(app);
    await pruneConcepts(db);
    return removed;
  }

  async run(app: SourceApp, o: { maxNew?: number } = {}): Promise<SyncReport> {
    const report: SyncReport = { status: 'disabled', added: 0, updated: 0, removed: 0 };
    const epoch = this.epoch(app);
    if (!(await this.switches.get(app))) return this.wipeLeftovers(app, report);
    const provider = this.providers[app];
    if (!provider) return { ...report, status: 'missing' };
    try {
      report.status = await provider.status();
      if (report.status !== 'ready') return report;
      // No await between live() and the write it guards, or turnOff's wipe could run before that write.
      const live = () => {
        if (this.epoch(app) !== epoch) throw new Stale();
      };
      const maxNew = Math.max(0, Math.floor(o.maxNew ?? 50));
      if ('snapshot' in provider) await this.fromSnapshot(app, provider, maxNew, live, report);
      else await this.fromPages(app, provider, maxNew, live, report);
    } catch (e) {
      if (e instanceof Stale) return { ...report, status: 'disabled' };
      return { ...report, status: 'failed', error: e instanceof Error ? e.message : String(e) };
    }
    return report;
  }

  // A switch reads Off but copies or the read marks are still here: an earlier turnOff saved the switch and then failed
  // to delete. A mark left alone would make the next switch-on skip every row below it.
  private async wipeLeftovers(app: SourceApp, report: SyncReport): Promise<SyncReport> {
    try {
      const marks = await this.kn.lib.db.first('SELECT 1 FROM kn_meta WHERE key IN (?, ?)', [markKey(app), rescanKey(app)]);
      if (!(await this.kn.lib.listSourceIds(app)).length && !marks) return report;
      return { ...report, removed: await this.wipe(app) };
    } catch (e) {
      return { ...report, status: 'failed', error: e instanceof Error ? e.message : String(e) };
    }
  }

  private async store(app: SourceApp, row: SourceRow, live: () => void, report: SyncReport): Promise<void> {
    const body = sourceBody(app, row);
    const title = sourceTitle(app, row);
    live();
    const put = await this.kn.lib.putSourceItem({ app, sourceId: row.id, sourceAt: row.at, title, body });
    if (put.created) report.added++;
    else if (put.changed) report.updated++;
    if (!put.changed && (await this.kn.job(put.item.id))) return;
    live();
    await this.kn.enqueueEmbedOnly(put.item.id, body);
  }

  private async meta(key: string): Promise<number | null> {
    const value = (await this.kn.lib.db.first('SELECT value FROM kn_meta WHERE key = ?', [key]))?.value;
    return value === undefined || value === null ? null : Number(value) || 0;
  }

  // Every read finishes before removeGone, so a failed page deletes nothing.
  private async fromPages(app: SourceApp, p: PagedSource, maxNew: number, live: () => void, report: SyncReport): Promise<void> {
    const db = this.kn.lib.db;
    const read = await this.readPages(app, p, markKey(app), (await this.meta(markKey(app))) ?? 0, Infinity, maxNew, live, report);
    const ids = await this.allLiveIds(p);
    let newest = 0;
    for (const id of ids) newest = Math.max(newest, id);
    let forward = read.mark;
    let rescan = await this.meta(rescanKey(app));
    if (newest < forward) {
      // Ruling R16: an empty list (Inflow switched off) or ids below the mark (deleted newest, or Inflow data reset).
      // The forward mark drops only to the newest live id, so new messages come next run; old rows are re-read behind it.
      forward = newest;
      rescan = newest ? 0 : null;
      live();
      if (newest) {
        await db.run(SET_META, [markKey(app), String(newest)]);
        await db.run(SET_META, [rescanKey(app), '0']);
      } else await db.run('DELETE FROM kn_meta WHERE key IN (?, ?)', [markKey(app), rescanKey(app)]);
    }
    if (rescan !== null) {
      const back = await this.readPages(app, p, rescanKey(app), rescan, forward, read.left, live, report);
      if (back.mark >= forward || back.left > 0) {
        live();
        await db.run('DELETE FROM kn_meta WHERE key = ?', [rescanKey(app)]);
      }
    }
    await this.removeGone(app, ids, live, report);
  }

  private async readPages(app: SourceApp, p: PagedSource, key: string, since: number, until: number, maxNew: number, live: () => void, report: SyncReport): Promise<{ mark: number; left: number }> {
    const db = this.kn.lib.db;
    let budget = maxNew;
    for (; budget > 0 && since < until; ) {
      const page = answer(await p.items(since, budget), 'items').slice(0, budget);
      const top = Math.max(since, ...page.map(idOf).filter((id): id is number => id !== null));
      if (top <= since) break;
      const rows = page.map(cleanRow).filter((r): r is SourceRow => r !== null && r.id > since && r.id <= until && !looksLikeOneTimeCode(r.text));
      for (const row of rows.sort((a, b) => a.id - b.id)) await this.store(app, row, live, report);
      live();
      await db.run(SET_META, [key, String(top)]);
      since = top;
      budget -= page.length;
    }
    return { mark: since, left: budget };
  }

  private async allLiveIds(p: PagedSource): Promise<Set<number>> {
    const kept = new Set<number>();
    let since = 0;
    for (let n = 0; n < MAX_ID_PAGES; n++) {
      const page = answer(await p.liveIds(since), 'ids');
      if (!page.length) return kept;
      if (!page.every(isId)) throw new Error('The app sent an id list Nexus could not read.');
      const top = Math.max(...page);
      if (top <= since) throw new Error('The app sent the same ids again.');
      for (const id of page) kept.add(id);
      since = top;
    }
    throw new Error('The app sent too many ids.');
  }

  private async fromSnapshot(app: SourceApp, p: SnapshotSource, maxNew: number, live: () => void, report: SyncReport): Promise<void> {
    const raw = answer(await p.snapshot(), 'snapshot');
    const kept = new Set(raw.map(idOf).filter((id): id is number => id !== null));
    const known = new Set((await this.kn.lib.listSourceIds(app)).map((k) => k.sourceId));
    const rows = new Map<number, SourceRow>();
    for (const row of raw.map(cleanRow)) if (row && !looksLikeOneTimeCode(row.text)) rows.set(row.id, row);
    let added = 0;
    for (const row of [...rows.values()].sort((a, b) => a.id - b.id)) {
      if (!known.has(row.id) && added++ >= maxNew) continue;
      await this.store(app, row, live, report);
    }
    await this.removeGone(app, kept, live, report);
  }

  private async removeGone(app: SourceApp, kept: Set<number>, live: () => void, report: SyncReport): Promise<void> {
    for (const { sourceId } of await this.kn.lib.listSourceIds(app)) {
      if (kept.has(sourceId)) continue;
      live();
      if (await this.kn.lib.deleteSourceItem(app, sourceId)) report.removed++;
    }
    if (report.removed) await pruneConcepts(this.kn.lib.db);
  }
}
