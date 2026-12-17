/**
 * Keeps an older read from overwriting a newer one (the same rule as TunnelWall's firewall read-order.ts).
 *
 * Each read takes the next id before it starts; when it lands, it may update the screen only if no read
 * started after it. Setup and health reads each app's row with a 3 s limit, so a read started before the
 * owner turned on a setting can land after the one started on coming back.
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
