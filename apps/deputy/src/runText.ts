import type { RunEvent, RunStatus } from 'deputy-agent';

type Step = Extract<RunEvent, { type: 'step' }>;

/** A run's cost as the owner reads it: "under 1 cent" or "$0.04", never four decimals. */
export function costText(usd: number): string {
  if (!Number.isFinite(usd) || usd <= 0) return 'nothing';
  if (usd < 0.01) return 'under 1 cent';
  return `$${usd.toFixed(2)}`;
}

/** The same, starting a sentence or a readout. */
export const costLabel = (usd: number): string => {
  const t = costText(usd);
  return t.charAt(0).toUpperCase() + t.slice(1);
};

/** What a step did and what came of it. Timings are not here: they live behind Details. */
export const stepLine = (s: Pick<Step, 'app' | 'result'>): string => `${s.app}: ${s.result}`;

/** The Details line for a step: how long Deputy thought and acted. Empty for older runs that kept no timings. */
export function stepDetails(s: Pick<Step, 'modelMs' | 'actMs'>): string {
  if (!(s.modelMs > 0)) return '';
  const secs = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
  return `Thinking ${secs(s.modelMs)}, doing ${secs(s.actMs)}`;
}

/** A past run's one-line summary for History: when, how many steps and what it cost. */
export function runSubtitle(r: { startedAt: number; steps: number; costUsd: number }, when: string): string {
  return `${when}, ${r.steps} ${r.steps === 1 ? 'step' : 'steps'}, ${costText(r.costUsd)}`;
}

export type EndingAction = 'retry' | 'edit' | 'limits';

/**
 * What the owner can do next under a run's ending. Every action only fills the task field or starts the same text through
 * the Run button's own `startRun`, so the confirmation gate is unchanged:
 * - `retry` ("Try again") only for a run this panel started from its own Task field, so the text and the (absent) app
 *   limit are exactly the same; a run from a draft, a saved task or a schedule could carry an app limit or shared text
 *   the field does not;
 * - `edit` ("Change the task") puts the task text back in the field; the owner taps Run;
 * - `limits` ("Raise the limit") opens Settings at Limits, for a run that hit one.
 * A done task needs nothing; a task the owner stopped or said no to gets only Change the task.
 */
export function endingActions(status: RunStatus, ownStart: boolean): EndingAction[] {
  if (status === 'done') return [];
  if (status === 'stopped' || status === 'declined') return ['edit'];
  const out: EndingAction[] = ownStart ? ['retry', 'edit'] : ['edit'];
  if (status === 'capped') out.push('limits');
  return out;
}

export const ENDING_LABELS: Record<EndingAction, string> = {
  retry: 'Try again',
  edit: 'Change the task',
  limits: 'Raise the limit',
};

/**
 * The newest draft: the highest createdAt (a tie goes to the later one). The native list is oldest first
 * (OwnerStore.saveDraft appends), so the first entry is the oldest and must never be called the newest.
 */
export function newestDraft<T extends { createdAt: number }>(drafts: ReadonlyArray<T>): T | null {
  let best: T | null = null;
  for (const d of drafts) if (best === null || d.createdAt >= best.createdAt) best = d;
  return best;
}

/** The notice above the task field while drafts wait below the fold. Titles only, as the Drafts list shows them. */
export function draftsWaiting(drafts: ReadonlyArray<{ title: string; subtitle: string; createdAt: number }>): { title: string; body: string } | null {
  const first = newestDraft(drafts);
  if (first === null) return null;
  const title = drafts.length === 1 ? '1 draft waiting' : `${drafts.length} drafts waiting`;
  const lead = drafts.length === 1 ? first.title : `The newest: ${first.title}`;
  const tail = drafts.length === 1 ? 'Open it to read it and tap Start.' : 'Open it, or find the others under Drafts.';
  return { title, body: `${lead}. ${first.subtitle}. ${tail}` };
}

/**
 * How the price fields show (P5). A known model with its published prices shows them read-only; a custom address or
 * model, or prices the owner already changed, keep the fields editable.
 */
export type PricesMode = 'published' | 'own';
export const pricesMode = (known: boolean, customPrices: boolean): PricesMode => (known && !customPrices ? 'published' : 'own');

/** The Advanced row's subtitle, so the folded prices still say what Deputy counts with. */
export function pricesSummary(mode: PricesMode, modelName: string | null): string {
  return mode === 'published' && modelName ? `${modelName}'s published prices` : 'Your own prices';
}
