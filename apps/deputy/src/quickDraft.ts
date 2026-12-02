import type { QuickDraft, ServiceState } from 'deputy-agent';
import { canRun } from './setup.ts';

/** On the sheet a pinned shortcut opens when its saved task is gone (the shortcut itself is switched off with the same words). */
export const TASK_DELETED = 'This task was deleted';

export interface QuickDraftCopy {
  title: string;
  label: string;
  hint: string;
}

/** Copy for the sheet the tile and pinned shortcuts open. Each says nothing starts before Start, because the sheet is only a draft. */
export function quickDraftCopy(d: QuickDraft): QuickDraftCopy {
  switch (d.kind) {
    case 'new':
      return { title: 'New task', label: 'What should Deputy do?', hint: 'Say it or type it. Nothing starts until you tap Start.' };
    case 'task':
      return {
        title: d.name,
        label: 'What should Deputy do?',
        hint: 'From your saved task. Changes here are for this run only. Nothing starts until you tap Start.',
      };
    case 'deleted':
      return {
        title: TASK_DELETED,
        label: '',
        hint: 'Its shortcut is switched off. Touch and hold it on your home screen to remove it.',
      };
  }
}

/** Start needs a finished setup, no task running and some text; a deleted task has nothing to start. */
export function canStartQuick(state: ServiceState, d: QuickDraft, text: string): boolean {
  return d.kind !== 'deleted' && canRun(state) && text.trim() !== '';
}

/** The task text the sheet starts with: empty for the tile, the saved text for a shortcut. */
export function initialText(d: QuickDraft): string {
  return d.kind === 'task' ? d.task : '';
}
