import type { ServiceState } from 'deputy-agent';

export type SetupAction = 'accessibility' | 'appInfo' | 'notifications' | 'battery' | 'key' | 'contacts' | 'photos';

export interface SetupRow {
  id: 'accessibility' | 'restricted' | 'notifications' | 'battery' | 'autostart' | 'key' | 'contacts' | 'photos';
  title: string;
  detail: string;
  status: 'ok' | 'todo' | 'manual' | 'optional';
  action: SetupAction;
}

/** Switched on in Settings, but not bound: the phone stopped it. */
export const stopped = (s: ServiceState): boolean => s.accessibilityEnabled && !s.connected;

export function setupRows(s: ServiceState): SetupRow[] {
  const live = (ok: boolean) => (ok ? 'ok' : 'todo');
  return [
    {
      id: 'accessibility',
      title: stopped(s) ? 'Restart the Deputy accessibility service' : 'Turn on the Deputy accessibility service',
      detail: stopped(s)
        ? 'The service is switched on but the phone has stopped it, so Deputy cannot read or tap other apps. Open Accessibility, then Downloaded apps, then Deputy. Switch it off, then on again.'
        : 'Deputy reads and taps other apps through it. Open Accessibility, then Downloaded apps, then Deputy. On the warning that follows, tick the box and wait for OK.',
      status: live(s.accessibilityEnabled && s.connected),
      action: 'accessibility',
    },
    {
      id: 'restricted',
      title: 'Allow restricted settings',
      detail: 'If the accessibility switch is greyed out, open App info, tap the three-dot menu, then choose Allow restricted settings.',
      status: 'manual',
      action: 'appInfo',
    },
    {
      id: 'notifications',
      title: 'Allow notifications',
      detail: 'Deputy asks for your approval through notifications, so you can answer from any app.',
      status: live(s.notificationsAllowed),
      action: 'notifications',
    },
    {
      id: 'battery',
      title: 'Remove the battery limit',
      detail: 'Set battery use to No restrictions so the phone does not stop Deputy in the background.',
      status: live(s.batteryUnrestricted),
      action: 'battery',
    },
    {
      id: 'autostart',
      title: 'Turn on Autostart (Xiaomi phones)',
      detail: 'Open App info, then Autostart, and switch it on. The phone cannot tell Deputy whether it is on.',
      status: 'manual',
      action: 'appInfo',
    },
    {
      id: 'key',
      title: 'Add your API key',
      detail: 'Deputy sends each screen to the model with this key. Tap here, then paste the key below.',
      status: live(s.keySet),
      action: 'key',
    },
    {
      id: 'contacts',
      title: 'Allow contacts (optional)',
      detail: "Lets Deputy find a person's number and open their chat directly, which is much faster than searching in the app.",
      status: s.contactsAllowed ? 'ok' : 'optional',
      action: 'contacts',
    },
    {
      id: 'photos',
      title: 'Allow photos (optional)',
      detail:
        "Lets Deputy make a video from photos on the phone, such as ones it downloaded from Drive. Choose Allow all: with selected photos only, Deputy can't see new downloads. Photos stay on the phone.",
      status: s.photosAllowed ? 'ok' : 'optional',
      action: 'photos',
    },
  ];
}

export const setupComplete = (rows: SetupRow[]): boolean => rows.every((r) => r.status !== 'todo');

export const canRun = (s: ServiceState): boolean => s.accessibilityEnabled && s.connected && s.notificationsAllowed && s.keySet && !s.runActive;
