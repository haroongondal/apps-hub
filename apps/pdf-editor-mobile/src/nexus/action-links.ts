import type { LinkExtras, LinkResult } from 'nexus-links';

type AddTodo = LinkExtras['com.haroon.inflow.action.ADD_TODO'];
type AddTodos = LinkExtras['com.haroon.inflow.action.ADD_TODOS'];
type ProposeTask = LinkExtras['com.haroon.deputy.action.PROPOSE_TASK'];

const MAX_TITLE = 200;
const MAX_NOTE = 500;
const MAX_CONTEXT = 2000;
const MAX_LABEL = 100;
const MAX_PART = 60;

// Written by Nexus, never built from item text: what the item says reaches Deputy only as the quoted context.
export const DEPUTY_TASK = 'Do this for me. The details are in the quoted text.';

export const clean = (text: string): string => text.replace(/[\x00-\x1f\x7f-\x9f]+/g, ' ').replace(/\s+/g, ' ').trim();

// Cuts to `max` UTF-16 units, never inside an emoji, at a word when one falls in the second half; no ellipsis.
export function cut(text: string, max: number): string {
  if (text.length <= max) return text;
  const end = /[\ud800-\udbff]/.test(text[max - 1]) ? max - 1 : max;
  const head = text.slice(0, end);
  const space = head.lastIndexOf(' ');
  return (text[end] === ' ' || space <= max / 2 ? head : head.slice(0, space)).trimEnd();
}

const part = (text: string | null | undefined, max: number): string => cut(clean(text ?? ''), max);

const isDue = (at: number | null | undefined): at is number => typeof at === 'number' && Number.isSafeInteger(at) && at >= 0;

export interface AddTodoInput {
  text: string;
  minutesLabel?: string;
  owner?: string | null;
  spokenDue?: string | null;
  dueAt?: number | null;
}

export function addTodoExtras(input: AddTodoInput): AddTodo | null {
  const full = clean(input.text);
  if (!full) return null;
  const title = cut(full, MAX_TITLE);
  const owner = part(input.owner, MAX_PART);
  const due = part(input.spokenDue, MAX_PART);
  const head = [part(input.minutesLabel, MAX_LABEL), [owner && `Owner: ${owner}.`, due && `Due: ${due}.`].filter(Boolean).join(' ')].filter(Boolean);
  const room = MAX_NOTE - head.join('\n').length - 1;
  const lines = title === full ? head : [...head, cut(full, room)];
  const extras: AddTodo = { title, source: 'Nexus' };
  if (lines.length) extras.note = lines.join('\n');
  if (isDue(input.dueAt)) extras.dueAt = input.dueAt;
  return extras;
}

/** What one ADD_TODOS takes. */
export const MAX_TODOS = 20;
const SPEAKER = /^(?:i|me|myself|we|us)$/i;

/** "Add all": the first twenty tasks. A list has no notes, so who does a task goes in front of it. */
export function addTodosExtras(items: readonly AddTodoInput[]): AddTodos | null {
  const todos = items
    .map((i) => {
      const [text, owner] = [clean(i.text), part(i.owner, MAX_PART)];
      const named = !owner || SPEAKER.test(owner) || text.toLowerCase().includes(owner.toLowerCase());
      return { title: text && cut(named ? text : `${owner}: ${text}`, MAX_TITLE), dueAt: isDue(i.dueAt) ? String(i.dueAt) : '' };
    })
    .filter((t) => t.title)
    .slice(0, MAX_TODOS);
  if (!todos.length) return null;
  const extras: AddTodos = { titles: todos.map((t) => t.title), source: 'Nexus' };
  if (todos.some((t) => t.dueAt)) extras.dueAts = todos.map((t) => t.dueAt);
  return extras;
}

export function proposeTaskExtras({ text }: { text: string }): ProposeTask | null {
  const full = clean(text);
  return full ? { task: DEPUTY_TASK, context: cut(full, MAX_CONTEXT) } : null;
}

const NEEDS_UPDATE = 'needs_update'; // Links.missing in nexus-links

export type LinkTarget = 'Inflow' | 'Deputy';

export function outcomeText(result: LinkResult, target: LinkTarget): string {
  const inflow = target === 'Inflow';
  switch (result.status) {
    case 'done':
      return inflow ? 'Added to Inflow.' : 'Sent to Deputy. Check it there before it runs.';
    case 'cancelled':
      return inflow ? "You didn't add it." : "You didn't send it.";
    case 'unavailable':
      return result.code === NEEDS_UPDATE ? `${target} needs an update from the Store for this.` : `${target} isn't installed.`;
    default:
      if (result.code === 'busy') return 'Wait a moment and tap again.';
      return inflow ? "Inflow didn't accept it." : "Deputy didn't accept it. Nothing was sent.";
  }
}

/** What stands where Add all was, once Inflow has said Added: the answer never tells how many the owner kept ticked. */
export const addedLine = (tasks: number): string =>
  tasks > MAX_TODOS
    ? `The first ${MAX_TODOS} tasks were sent to Inflow. Add the others with their own buttons.`
    : 'These tasks were added to Inflow. To add one again, use its own button.';

/** An Inflow that does not know the action yet still takes the tasks one by one. */
export function addAllOutcome(result: LinkResult, tasks: number): string {
  if (result.status === 'done') return `Added to Inflow.${tasks > MAX_TODOS ? ` Only the first ${MAX_TODOS} were sent; add the others one by one.` : ''}`;
  if (result.status === 'cancelled') return "You didn't add them.";
  if (result.status === 'unavailable') return result.code === NEEDS_UPDATE ? 'Inflow needs an update from the Store before it can take them all at once. Until then, add them one by one.' : "Inflow isn't installed.";
  return result.code === 'busy' ? 'Wait a moment and tap again.' : "Inflow didn't accept them.";
}
