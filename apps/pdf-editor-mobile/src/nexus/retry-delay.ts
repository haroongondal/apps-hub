const STEPS_MS = [30_000, 60_000, 120_000, 300_000];

/** How long to wait before trying again after the nth pause in a row (1 is the first); never longer than five minutes. */
export function retryDelay(pauses: number): number {
  return STEPS_MS[Math.min(Math.max(pauses, 1), STEPS_MS.length) - 1]!;
}
