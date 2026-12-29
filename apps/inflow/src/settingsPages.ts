// I7 (Wave 27): Inflow's Settings as four rows, each opening one page. Pure, so the order and the words are tested.
import type { SetupRow } from './setup.ts';

export type SettingsPage = 'setup' | 'ai' | 'links' | 'data';

export const SETTINGS_PAGES: ReadonlyArray<{ key: SettingsPage; title: string }> = [
  { key: 'setup', title: 'Setup' },
  { key: 'ai', title: 'AI and Autopilot' },
  { key: 'links', title: 'Your other apps' },
  { key: 'data', title: 'Saved data' },
];

const SUBTITLES: Record<Exclude<SettingsPage, 'setup'>, string> = {
  ai: 'Use AI, Autopilot, health in Ask AI, and what is kept from AI',
  links: 'Morning briefing in Halo, the daily summary, the home screen widget, Nexus and Jarvis',
  data: 'Apps Inflow saves from, renamed senders, and saved media',
};

/** Setup says how many steps are left, so a missing permission shows on the first page. */
export function settingsPageSubtitle(page: SettingsPage, setup: readonly SetupRow[]): string {
  if (page !== 'setup') return SUBTITLES[page];
  const todo = setup.filter((r) => r.status === 'todo').length;
  if (todo === 0) return 'Permissions, your name and Gmail';
  return todo === 1 ? '1 step to do. Permissions, your name and Gmail' : `${todo} steps to do. Permissions, your name and Gmail`;
}
