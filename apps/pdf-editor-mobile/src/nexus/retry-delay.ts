/** While the phone has no connection: how often to look whether it is back. Nothing is sent before it is. */
export const OFFLINE_CHECK_MS = 15_000;

const STEPS_MS = [30_000, 60_000, 120_000, 300_000];

/** How long to wait before trying again after the nth pause in a row (1 is the first); never longer than five minutes. */
export function retryDelay(pauses: number): number {
  return STEPS_MS[Math.min(Math.max(pauses, 1), STEPS_MS.length) - 1]!;
}

export interface RetryPorts {
  retry(): void;
  /** The phone itself has no connection. */
  offline(): boolean;
  /** Nexus is in front. */
  active(): boolean;
}

/** One timer after a pause: longer each time, or while the phone has no connection a short look that sends nothing. */
export function retryTimer({ retry, offline, active }: RetryPorts) {
  let pauses = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const later = (): void => {
    if (timer) return;
    const lost = offline();
    timer = setTimeout(
      () => {
        timer = null;
        if (!active()) return;
        if (lost && offline()) return later();
        retry();
      },
      lost ? OFFLINE_CHECK_MS : retryDelay(++pauses),
    );
  };
  return {
    later,
    /** A job ran: the next wait starts over. */
    worked: (): void => {
      pauses = 0;
    },
  };
}
