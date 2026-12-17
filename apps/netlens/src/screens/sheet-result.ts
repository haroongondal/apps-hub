/**
 * A result the device sheet shows is tagged with the address it was measured for. The sheet can move to another
 * device while a measurement runs (close it, open the next), so a result shows only on the device it belongs to.
 * Pure TypeScript, so node tests cover it.
 */
export function forDevice<T extends { ip: string }>(result: T | null, shownIp: string | null): T | null {
  return result !== null && shownIp !== null && result.ip === shownIp ? result : null;
}
