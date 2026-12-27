export interface PlacePort {
  active(): Promise<{ id: string; itemId: string }[]>;
  setAlerts(list: { id: string; itemId: string }[]): Promise<void>;
}

/**
 * Removes something that may have place reminders. The phone's alerts go first and the rows after: stopped halfway, a reminder is
 * missing until the next start, but one never rings for something that is gone. Without any, location has no part in it.
 */
export async function withoutAlerts(phone: PlacePort, gone: (r: { id: string; itemId: string }) => boolean, remove: () => Promise<void>): Promise<void> {
  const active = await phone.active();
  const left = active.filter((r) => !gone(r));
  if (left.length === active.length) return remove();
  try {
    await phone.setAlerts(left);
  } catch (err) {
    // Without the location permission nothing new can be added, but the alerts that had to go are gone (see place-reminders).
    if ((err as { code?: unknown } | null)?.code !== 'permission_denied') {
      throw new Error('Its place reminder could not be turned off, so nothing was removed. Try again.', { cause: err });
    }
  }
  try {
    await remove();
  } catch (err) {
    await phone.setAlerts(active).catch(() => {}); // still there, so its reminders are too; the next start tries again
    throw err;
  }
}
