import { sanitizeName } from './device-names.ts';
import type { ServiceEvent } from './model.ts';
import type { NetLensNativeBinding } from './native-binding.ts';

/** Android rejects a second startServiceDiscovery with this text (NetlensCoreModule.kt); the code is shared with the TCP scan, so match the text. */
export function isDiscoveryRunningError(error: unknown): boolean {
  const message = (error as { message?: unknown } | null)?.message;
  return /service discovery is already running/i.test(typeof message === 'string' ? message : String(error));
}

/**
 * Runs one service discovery and returns the events that arrived. If another discovery is already running
 * (the scan's), it is not a failure: wait until that one completes or `durationMs` passes, then start one more and
 * collect from it (its replies went out before we listened). Any other
 * failure stops waiting and returns what arrived. `cancel()` removes the listeners and timers and ends the wait.
 */
export function collectServiceEvents(
  binding: Pick<NetLensNativeBinding, 'addListener' | 'startServiceDiscovery'>,
  durationMs: number,
  guardMs: number,
): { events: Promise<ServiceEvent[]>; cancel(): void } {
  const events: ServiceEvent[] = [];
  const wakers = new Set<() => void>();
  let cancelled = false;
  let resolveComplete!: () => void;
  const complete = new Promise<void>((resolve) => {
    resolveComplete = resolve;
  });
  const handles = [
    binding.addListener('onServiceDiscovered', (event) => {
      events.push(event);
    }),
    binding.addListener('onServiceScanComplete', () => resolveComplete()),
  ];
  // Resolves at `ms`, when `until` settles, or on cancel; its timer is always cleared.
  const wait = (ms: number, until?: Promise<unknown>): Promise<void> =>
    new Promise((resolve) => {
      if (cancelled) return resolve();
      const wake = (): void => {
        clearTimeout(timer);
        wakers.delete(wake);
        resolve();
      };
      const timer = setTimeout(wake, ms);
      wakers.add(wake);
      until?.then(wake, wake);
    });
  const cancel = (): void => {
    cancelled = true;
    for (const wake of [...wakers]) wake();
    for (const handle of handles) handle.remove();
  };
  const run = async (): Promise<ServiceEvent[]> => {
    const failures: unknown[] = [];
    const start = (): Promise<void> =>
      wait(guardMs, binding.startServiceDiscovery(durationMs).catch((error: unknown) => void failures.push(error)));
    await start();
    if (failures.length > 0 && isDiscoveryRunningError(failures[0])) {
      // That run's replies went out before we listened, so ask again once it ends. A second failure just ends here.
      await wait(durationMs, complete);
      if (!cancelled) await start();
    }
    cancel();
    return events;
  };
  return { events: run(), cancel };
}

export const MAX_SERVICE_TYPES = 20;
export const SERVICE_TYPE_MAX = 40;

/**
 * Adds one mDNS meta-query type ("_googlecast") to the list shown on the scan screen. The text comes from any
 * device on the LAN, so it is cleaned like a name, cut to 40 characters, and the list stops at 20 types.
 */
export function addServiceType(types: Set<string>, raw: unknown): void {
  if (typeof raw !== 'string' || types.size >= MAX_SERVICE_TYPES) return;
  const clean = sanitizeName(raw);
  const type = clean === null ? null : sanitizeName(Array.from(clean).slice(0, SERVICE_TYPE_MAX).join(''));
  if (type !== null) types.add(type);
}
