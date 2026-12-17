/**
 * Keeps an older list read from overwriting a newer one (the same rule as TunnelWall's firewall read-order.ts).
 *
 * Each read takes the next id before it starts; when it lands, it may update the screen only if no read
 * started after it. A read started after the owner turned an app on, removed a key or cleared the log is
 * newer than a read the app's return to the front started a moment before.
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
