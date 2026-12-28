import type { Status } from 'strongroom-vault';

type Reminder = Status['fixReminder'];

// The last line is for someone who counts on the reminder: Android forgets it then, until Strongroom next runs.
export function reminderFooter(state: Reminder): string {
  const always = 'It never says which logins, never comes at night, and stops when nothing is left to change.';
  return state === 'off' ? always : `${always} If the phone restarts or Strongroom is force stopped, open it once to keep the reminder coming.`;
}

/** Why no reminder comes, or null. refused: the permission was just asked for and not given. */
export function reminderProblem(state: Reminder, refused: boolean): string | null {
  if (state === 'blocked') return "No reminder can come, because Strongroom isn't allowed to show notifications. Allow them in App info.";
  if (state === 'off' && refused) return "The reminder is still off, because Strongroom isn't allowed to show notifications. Allow them in App info, then turn it on again.";
  return null;
}

// These hold nothing half done, except a login showing a notice, which shows once. On any other screen the tapped list waits until the person is back on one of them.
const FREE = ['tabs', 'entry', 'check', 'fix'];

/** Whether a tapped reminder opens its list now. take forgets the tap, so it is asked last. */
export const opensList = (unlocked: boolean, settingUp: boolean, route: { name: string; notice?: string | null }, take: () => boolean): boolean =>
  unlocked && !settingUp && FREE.includes(route.name) && !route.notice && take();
