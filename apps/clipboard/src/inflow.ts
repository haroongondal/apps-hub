export interface InflowTodo {
  title: string;
  note: string;
  source: string;
}

export type InflowOutcome = 'added' | 'cancelled' | 'not_installed' | 'refused' | 'busy';

export function ibanTodo(formattedIban: string): InflowTodo {
  return { title: `Pay account ${formattedIban}`, note: 'From Clipboard', source: 'Clipboard' };
}

const TITLE_MAX = 200;

/**
 * "Add to Inflow" for any plain text clip: the title is the first 200 characters, the note says where it came from, and there is no due date.
 * Passwords, one-time codes and clips an app marked sensitive hold no text here (kind secret or code), and images and files have none, so they get nothing.
 * A saved text gets nothing either: it goes to no other app.
 * Inflow's own screen still asks before anything is added.
 */
export function clipTodo(clip: { kind: string; text: string | null; label: string | null }): InflowTodo | null {
  if (clip.kind !== 'text' || !clip.text || clip.label) return null;
  let title = clip.text.replace(/\0/g, '').trim().slice(0, TITLE_MAX);
  const last = title.charCodeAt(title.length - 1);
  if (last >= 0xd800 && last <= 0xdbff) title = title.slice(0, -1); // never leave half of an emoji
  title = title.trim();
  return title ? { title, note: 'From Clipboard', source: 'Clipboard' } : null;
}

const OUTCOMES: readonly InflowOutcome[] = ['added', 'cancelled', 'not_installed', 'refused', 'busy'];

export function parseInflowOutcome(raw: unknown): InflowOutcome {
  return OUTCOMES.find((o) => o === raw) ?? 'refused';
}

export function inflowOutcomeMessage(outcome: InflowOutcome): { text: string; tone: 'ok' | 'warn' } | null {
  switch (outcome) {
    case 'added':
      return { text: 'Added to your to-dos in Inflow.', tone: 'ok' };
    case 'cancelled':
      return { text: 'Nothing was added to Inflow.', tone: 'ok' };
    case 'busy':
      return null;
    case 'not_installed':
      return { text: 'Inflow isn’t installed, or it needs an update. Get it from the Store, then try again.', tone: 'warn' };
    case 'refused':
      return { text: 'Inflow didn’t take the to-do. Update Clipboard and Inflow from the Store, then try again.', tone: 'warn' };
  }
}
