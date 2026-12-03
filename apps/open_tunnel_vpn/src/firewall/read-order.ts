/**
 * Keeps an older read from overwriting a newer one. Pure TypeScript, Hermes-safe.
 *
 * Each read takes the next id before it starts; when it lands, it may update the screen only if no read
 * started after it.
 */

/** Takes the next id: ids only go up, so none is reused. */
export function nextRequestId(latest: { current: number }): number {
  latest.current += 1;
  return latest.current;
}

/** True only for the result of the newest request. */
export function acceptResult(latestId: number, resultId: number): boolean {
  return Number.isInteger(resultId) && resultId === latestId;
}
