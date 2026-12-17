// Deferred delete with Undo. Pure TypeScript: the timer functions are injected so tests use fake timers.
// The delete runs only when the window closes, a newer delete replaces it, or the screen flushes it on leaving.
// Undo cancels it and nothing runs. A delete that throws puts the item back (it is no longer pending) and is reported
// through onError, never retried. Mirrors the hand-rolled pattern in apps/clipboard/App.tsx.

export const DEFAULT_UNDO_MS = 5000;

export interface DeferredDeleteOptions<T> {
  /** The real delete. Called at most once per scheduled item. */
  run: (item: T) => void;
  /** Called whenever the pending item changes (set to the item, or null), so a screen can hide it and show the bar. */
  onChange?: (pending: T | null) => void;
  /**
   * Called when `run` throws. The item is no longer pending (onChange(null) has run), so the screen shows it again, and
   * nothing retries it. Without onError the error is thrown to whoever closed the window.
   */
  onError?: (item: T, error: unknown) => void;
  ms?: number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

export interface DeferredDelete<T> {
  /** Hides `item` for `ms`, then runs the delete. A delete already waiting runs first. */
  schedule: (item: T) => void;
  /** Cancels the waiting delete; returns the item, or null when nothing was waiting. */
  undo: () => T | null;
  /** Runs the waiting delete now (leaving the screen, or another action). */
  flush: () => void;
  /** Drops the waiting delete without running it (a bulk action that supersedes it). */
  discard: () => void;
  pending: () => T | null;
}

export function createDeferredDelete<T>(options: DeferredDeleteOptions<T>): DeferredDelete<T> {
  const ms = options.ms ?? DEFAULT_UNDO_MS;
  const setT = options.setTimer ?? ((fn: () => void, t: number) => setTimeout(fn, t));
  const clearT = options.clearTimer ?? ((h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>));
  let item: T | null = null;
  let has = false;
  let handle: unknown = null;

  const stop = () => {
    if (handle !== null) clearT(handle);
    handle = null;
  };
  const take = (): { value: T } | null => {
    if (!has) return null;
    const value = item as T;
    item = null;
    has = false;
    stop();
    options.onChange?.(null);
    return { value };
  };
  const flush = () => {
    const taken = take();
    if (!taken) return;
    try {
      options.run(taken.value);
    } catch (e) {
      if (!options.onError) throw e;
      options.onError(taken.value, e);
    }
  };
  return {
    schedule(next) {
      // A failed older delete must not cost the newer one its window.
      try {
        flush();
      } finally {
        item = next;
        has = true;
        options.onChange?.(next);
        handle = setT(flush, ms);
      }
    },
    undo() {
      return take()?.value ?? null;
    },
    flush,
    discard() {
      take();
    },
    pending: () => (has ? (item as T) : null),
  };
}
