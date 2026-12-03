import type { PagedSource, SnapshotSource, SourceProvider, SourceStatus } from '@apps-hub/knowledge-core';
import type { SourceApp } from '@apps-hub/library-core';
import type { DebitRow, LinkAction, LinkExtras, LinkResult, LinkStatus, NexusLinksModule, OpenableApp, ReaderId, ReadResult, ReadStatus } from 'nexus-links';

export type { DebitRow, LinkAction, LinkExtras, LinkResult, LinkStatus };

export type Native = Pick<NexusLinksModule, 'readShare' | 'startLink'> & Partial<Pick<NexusLinksModule, 'openApp'>> | null;

const READ_STATUSES: readonly string[] = ['ok', 'missing', 'refused', 'failed'];
const LINK_STATUSES: readonly string[] = ['done', 'cancelled', 'failed', 'unavailable', 'refused'];
const CODE = /^[a-z0-9_]{1,40}$/;
const FAILED: ReadResult = { status: 'failed', rows: [] };

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const isSafe = (x: unknown): x is number => Number.isSafeInteger(x);

export async function readShare(native: Native, id: ReaderId, sinceId?: number): Promise<ReadResult> {
  if (!native) return { status: 'missing', rows: [] };
  try {
    const r: unknown = sinceId === undefined ? await native.readShare(id) : await native.readShare(id, sinceId);
    if (!isObject(r) || typeof r.status !== 'string' || !READ_STATUSES.includes(r.status)) return FAILED;
    if (r.status !== 'ok') return { status: r.status as ReadStatus, rows: [] };
    return Array.isArray(r.rows) ? { status: 'ok', rows: r.rows.filter(isObject) } : FAILED;
  } catch {
    return FAILED;
  }
}

// A failed read still says 'ready', so the sync runs, gets null from the reader and reports a failure instead of "Off in <app>".
export const sourceStatus = (s: ReadStatus): SourceStatus => (s === 'missing' ? 'missing' : s === 'refused' ? 'off' : 'ready');

export function inflowSource(native: Native): PagedSource {
  return {
    status: async () => sourceStatus((await readShare(native, 'inflow.ask_ids', 0)).status),
    async items(sinceId, limit) {
      const r = await readShare(native, 'inflow.ask_items', sinceId);
      if (r.status !== 'ok') return null;
      return r.rows.slice(0, Math.max(0, limit)).map((row) => ({ id: row.id, text: row.text, at: row.at, from: typeof row.sender === 'string' ? row.sender : null }));
    },
    async liveIds(sinceId) {
      const r = await readShare(native, 'inflow.ask_ids', sinceId);
      return r.status === 'ok' ? r.rows.map((row) => row.id) : null;
    },
  };
}

function snapshotSource(native: Native, id: ReaderId, toRow: (row: Record<string, unknown>) => unknown): SnapshotSource {
  return {
    status: async () => sourceStatus((await readShare(native, id)).status),
    async snapshot() {
      const r = await readShare(native, id);
      return r.status === 'ok' ? r.rows.map(toRow) : null;
    },
  };
}

const RUN_ENDS: Record<string, string> = {
  done: 'Deputy finished it.',
  failed: 'Deputy could not finish it.',
  stopped: 'It was stopped before the end.',
  declined: 'You said no to a step, so it ended.',
  capped: 'It reached its spending limit.',
  interrupted: 'It was interrupted.',
};

export function runText(task: unknown, state: unknown): string | null {
  if (typeof task !== 'string') return null;
  return `${task}\n${typeof state === 'string' && Object.hasOwn(RUN_ENDS, state) ? RUN_ENDS[state] : 'It ended.'}`;
}

export const deputySource = (native: Native): SnapshotSource =>
  snapshotSource(native, 'deputy.runs', (row) => ({ id: row.id, text: runText(row.task, row.state), at: row.finished_at, from: null }));

export const MAX_PIN_PAGES = 10;

// Ruling R10: Clipboard serves pins oldest first in pages, so the snapshot is every page up to an empty one. A failed page,
// a page that does not move past the last id, or no empty page within MAX_PIN_PAGES reads is unreachable (null): nothing is deleted.
export async function pinnedSnapshot(native: Native): Promise<Record<string, unknown>[] | null> {
  const all: Record<string, unknown>[] = [];
  let since = 0;
  for (let page = 0; page < MAX_PIN_PAGES; page++) {
    const r = await readShare(native, 'clipboard.pinned', since);
    if (r.status !== 'ok') return null;
    if (!r.rows.length) return all;
    const top = Math.max(...r.rows.map((row) => (isSafe(row.id) ? row.id : 0)));
    if (top <= since) return null;
    all.push(...r.rows);
    since = top;
  }
  return null;
}

export function clipboardSource(native: Native): SnapshotSource {
  return {
    status: async () => sourceStatus((await readShare(native, 'clipboard.pinned', 0)).status),
    async snapshot() {
      const rows = await pinnedSnapshot(native);
      return rows && rows.map((row) => ({ id: row.id, text: row.text, at: row.pinned_at, from: row.from_app }));
    },
  };
}

export const sourceProviders = (native: Native): Record<SourceApp, SourceProvider> => ({
  inflow: inflowSource(native),
  deputy: deputySource(native),
  clipboard: clipboardSource(native),
});

// Date's own limit: a later time has no day to show.
const MAX_DATE_MS = 8.64e15;
const MAX_NAME = 80;
const NOT_SHOWN = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]+/gu;

export function isDebit(row: Record<string, unknown>): row is Record<string, unknown> & DebitRow {
  return isSafe(row.id) && row.id > 0 && isSafe(row.amount_minor) && isSafe(row.at) && row.at >= 0 && row.at <= MAX_DATE_MS && typeof row.merchant === 'string' && typeof row.account === 'string';
}

/** Inflow's shop and account names are shown on the receipt screen: one line, no control, direction or lone-surrogate characters, at most 80 units. */
export function shownName(text: string): string {
  const flat = text.replace(NOT_SHOWN, ' ').replace(/\s+/g, ' ').trim();
  const head = flat.slice(0, MAX_NAME);
  return (/[\ud800-\udbff]$/.test(head) ? head.slice(0, -1) : head).trim();
}

export interface DebitsRead {
  status: SourceStatus | 'failed';
  rows: DebitRow[];
}

export async function readDebits(native: Native, sinceId = 0): Promise<DebitsRead> {
  const r = await readShare(native, 'inflow.debits', sinceId);
  if (r.status === 'failed') return { status: 'failed', rows: [] };
  return {
    status: sourceStatus(r.status),
    rows: r.rows.filter(isDebit).map(({ id, amount_minor, at, merchant, account }) => ({ id, amount_minor, at, merchant: shownName(merchant), account: shownName(account) })),
  };
}

// Kotlin refuses a null for a typed extra (bad_extras), so extras left undefined or null are dropped before the bridge.
export async function startLink<A extends LinkAction>(native: Native, action: A, extras: LinkExtras[A]): Promise<LinkResult> {
  if (!native) return { status: 'unavailable' };
  const clean = Object.fromEntries(Object.entries(extras).filter(([, v]) => v !== undefined && v !== null)) as LinkExtras[A];
  try {
    const r: unknown = await native.startLink(action, clean);
    if (!isObject(r) || typeof r.status !== 'string' || !LINK_STATUSES.includes(r.status)) return { status: 'failed' };
    const status = r.status as LinkStatus;
    return typeof r.code === 'string' && CODE.test(r.code) ? { status, code: r.code } : { status };
  } catch {
    return { status: 'failed' };
  }
}

/** Opens the Store or AI hub; `unavailable` when this phone cannot (no native side, not installed, not signed like Nexus). */
export async function openApp(native: Native, app: OpenableApp): Promise<LinkResult> {
  if (!native?.openApp) return { status: 'unavailable' };
  try {
    const r: unknown = await native.openApp(app);
    return isObject(r) && typeof r.status === 'string' && LINK_STATUSES.includes(r.status) ? { status: r.status as LinkStatus } : { status: 'failed' };
  } catch {
    return { status: 'failed' };
  }
}
