/**
 * Keeps an older read from overwriting a newer one (the same rule as TunnelWall's firewall/read-order.ts).
 *
 * A screen that reloads more than once (on open, after a save, on coming back) can have several reads in flight; each takes
 * the next id before it starts and may update the screen only if no read started after it. Leaving the screen takes an id too, so nothing in flight lands after it.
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
