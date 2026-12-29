export type NotchStatus = 'on' | 'off' | 'stopped';

/** Off: not switched on in Accessibility settings. Stopped: switched on there, but the phone has not started it. */
export function notchStatus(running: boolean, enabled: boolean = running): NotchStatus {
  if (running) return 'on';
  return enabled ? 'stopped' : 'off';
}

export function accessLine(allowed: boolean): string {
  return allowed
    ? 'Notch can show now playing and calls.'
    : 'Notification access is off. Turn it on to show now playing and calls.';
}

/** Home says this once the Notch was on and its switch is off. Halo cannot know who turned it off, so it does not guess. */
export const WENT_OFF = {
  title: 'The Notch was turned off',
  body: 'It was on before. To turn it back on, tap Turn on, open Downloaded apps, tap Notch and turn on its switch.',
};

export const STATUS_ROW: Record<NotchStatus, { title: string; subtitle: string }> = {
  on: { title: 'On', subtitle: 'The pill sits around your camera.' },
  off: { title: 'Off', subtitle: 'Switch Notch on in Accessibility settings to show the pill.' },
  stopped: { title: 'On, but stopped', subtitle: 'The phone stopped Notch. Turn off and on again in Accessibility settings, and allow Autostart.' },
};
