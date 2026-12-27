import { PlaceReminders } from 'place-reminders';
import { Platform } from 'react-native';

import { openLibrary } from '../library/open-library';

import { withoutAlerts, type PlacePort } from './alerts';

const phone: PlacePort = {
  active: async () => (await openLibrary()).activeReminders(),
  setAlerts: async (list) => {
    if (Platform.OS !== 'android') return;
    await PlaceReminders.setReminders(JSON.stringify(list));
  },
};

/** Makes the phone's proximity alerts match the library's reminders. Call after any change to them. */
export async function syncPlaceReminders(): Promise<void> {
  await phone.setAlerts(await phone.active());
}

export const deleteItem = (itemId: string): Promise<void> => withoutAlerts(phone, (r) => r.itemId === itemId, async () => (await openLibrary()).deleteItem(itemId));

export const removePlaceReminder = (id: string): Promise<void> => withoutAlerts(phone, (r) => r.id === id, async () => (await openLibrary()).removeReminder(id));
