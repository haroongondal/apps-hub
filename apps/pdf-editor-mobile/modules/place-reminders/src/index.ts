import { requireOptionalNativeModule } from 'expo';

export type ReminderTrigger = 'arrive' | 'leave';

/** What the native side registers: one proximity alert per entry. */
export interface NativeReminder {
  id: string;
  itemId: string;
  title: string;
  lat: number;
  lng: number;
  radiusM: number;
  trigger: ReminderTrigger;
}

export interface CurrentPlace {
  lat: number;
  lng: number;
  accuracyM: number;
}

// Errors reject with a CodedException: permission_denied, location_off, no_fix, alert_failed.
export interface PlaceRemindersModule {
  /**
   * Replaces every registered alert with `json` (a NativeReminder[]) and saves it for reboots. Alerts that are not in it are gone
   * even when this rejects with permission_denied, which only means that a new one could not be added.
   */
  setReminders(json: string): Promise<void>;
  /** One fix from the last known location if it is recent, otherwise a new one (up to 20 s). */
  currentPlace(): Promise<CurrentPlace>;
}

export const PlaceReminders: PlaceRemindersModule =
  requireOptionalNativeModule<PlaceRemindersModule>('PlaceReminders') ??
  androidOnly<PlaceRemindersModule>('Place reminders are on Android only.');

// Not linked on iOS ("platforms": ["android"]): every call rejects there instead of the import stopping the app at start.
function androidOnly<T extends object>(message: string): T {
  return new Proxy({} as T, {
    get: (_target, key) => (typeof key !== 'string' || key === 'then' ? undefined : () => Promise.reject(new Error(message))),
  });
}
