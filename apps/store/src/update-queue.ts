import { SIGNING_CERT_SHA256, androidPackageFor, type StoreApp } from '@apps-hub/store-manifest';
import type { InstallStatusName } from 'store-installer';
import { installFailure } from './present.ts';

/** Update all: one app at a time, in a fixed order, stopping at the first failure or cancel. Pure, so node tests cover it. */

export const STORE_ID = 'store';

/** Installed first, in this order. Everything else follows in the list's own order; the Store is always last. */
const FIRST = ['ai-hub', 'deputy'];

export interface QueueItem {
  id: string;
  name: string;
  packageName: string;
}

export function minimumForUpdateAll(): number {
  return 2;
}

export function canUpdateAll(pending: readonly unknown[]): boolean {
  return pending.length >= minimumForUpdateAll();
}

/**
 * What Update all installs: rows marked Update that Install would start, keyed by the package compiled in for the id.
 * An id this Store does not know, or a release listed with another signing key, is left to its own row (which says why),
 * so it cannot stop the queue before the apps after it, the Store last.
 */
export function updatePlan(apps: readonly StoreApp[], statuses: readonly { kind: string }[]): QueueItem[] {
  return apps.flatMap((app, i) => {
    const pkg = androidPackageFor(app.id);
    if (statuses[i]?.kind !== 'update' || !pkg || app.android?.signingCertSha256 !== SIGNING_CERT_SHA256) return [];
    return [{ id: app.id, name: app.name, packageName: pkg }];
  });
}

export function orderQueue<T extends { id: string }>(pending: readonly T[]): T[] {
  const rank = (id: string) => (id === STORE_ID ? 2 : FIRST.includes(id) ? 0 : 1);
  return pending
    .map((item, index) => ({ item, index }))
    .sort((a, b) => rank(a.item.id) - rank(b.item.id) || (rank(a.item.id) === 0 ? FIRST.indexOf(a.item.id) - FIRST.indexOf(b.item.id) : a.index - b.index))
    .map((x) => x.item);
}

export interface QueueState {
  /** Waiting to start, in order. */
  waiting: QueueItem[];
  /** The one being installed now. */
  current: QueueItem | null;
  /** Names finished, in order. */
  done: string[];
  /** Set when the queue stopped early; the rest were left alone. */
  stopped: { name: string; message: string } | null;
}

export interface Step {
  state: QueueState;
  /** The app to hand to the installer now, or null. */
  start: QueueItem | null;
  /** A plain message for the owner when the queue stopped. */
  message: string | null;
  finished: boolean;
}

export function startQueue(pending: readonly QueueItem[]): Step {
  const [first, ...rest] = orderQueue(pending);
  if (!first) return { state: { waiting: [], current: null, done: [], stopped: null }, start: null, message: null, finished: true };
  return { state: { waiting: rest, current: first, done: [], stopped: null }, start: first, message: null, finished: false };
}

export function isProgress(status: InstallStatusName): boolean {
  return status === 'PENDING_USER_ACTION' || status === 'INSTALLING' || status === 'DOWNLOADED';
}

export interface StatusEvent {
  packageName: string | null;
  status: InstallStatusName;
  message: string | null;
}

/**
 * Feed each install status event. Progress stages change nothing. Of another app's events only a SUCCESS for a waiting one
 * counts: the owner updated it from its own button, so the queue drops it rather than installing it a second time.
 */
export function onStatus(state: QueueState, e: StatusEvent): Step {
  const idle: Step = { state, start: null, message: null, finished: state.current === null };
  const cur = state.current;
  if (!cur || isProgress(e.status)) return idle;
  if (e.packageName !== cur.packageName) {
    const own = e.status === 'SUCCESS' ? state.waiting.find((w) => w.packageName === e.packageName) : undefined;
    if (!own) return idle;
    return { ...idle, state: { ...state, waiting: state.waiting.filter((w) => w !== own), done: [...state.done, own.name] } };
  }

  if (e.status === 'SUCCESS') {
    const done = [...state.done, cur.name];
    const [next, ...rest] = state.waiting;
    if (!next) return { state: { waiting: [], current: null, done, stopped: null }, start: null, message: null, finished: true };
    return { state: { waiting: rest, current: next, done, stopped: null }, start: next, message: null, finished: false };
  }

  const cancelled = e.status === 'FAILURE_ABORTED';
  const why = installFailure(e.status, e.message) ?? 'Android stopped the install.';
  const left = state.waiting.length;
  const tail = left === 0 ? '' : ` ${left === 1 ? '1 other update was' : `${left} other updates were`} not started.`;
  const message = cancelled
    ? `Update all stopped: you cancelled ${cur.name}.${tail} ${why}`
    : `Update all stopped: ${cur.name} did not update.${tail} ${why}`;
  return {
    state: { waiting: [], current: null, done: state.done, stopped: { name: cur.name, message } },
    start: null,
    message,
    finished: true,
  };
}

/**
 * Start the current app again, for a queue paused on it: its download finished while Store was in the background
 * (DOWNLOADED), so nothing was installed and nothing will happen until the owner taps. The verified file is kept, so
 * this goes straight to the install.
 */
export function resumeQueue(state: QueueState): Step {
  return { state, start: state.current, message: null, finished: state.current === null };
}

/** Stop the queue without a failure, for example when the owner leaves or a start was refused. */
export function abortQueue(state: QueueState, name: string, message: string): Step {
  const text = `Update all stopped: ${name} could not start. ${message}`;
  return { state: { waiting: [], current: null, done: state.done, stopped: { name, message: text } }, start: null, message: text, finished: true };
}

export const UPDATE_ALL_NOTE = 'Updates install one at a time. On Xiaomi phones each app still asks for a tap. Store updates last and ends the list.';
