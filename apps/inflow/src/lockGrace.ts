// While Health Connect's permission screen is open the app goes to the background; that one trip must not lock the app. A forgotten flag expires, so it can never keep the app unlocked.
export const PROMPT_GRACE_MS = 2 * 60 * 1000;

let startedAt: number | null = null;
let skippedAt: number | null = null;

// The time Inflow left (skippedAt) is not touched: a prompt that begins while Inflow is in the background must not restart the
// time away, or Inflow would come back unlocked however long it was gone.
export function beginPermissionPrompt(now: number): void {
  startedAt = now;
}

export function endPermissionPrompt(): void {
  startedAt = null;
}

export function permissionPromptOpen(now: number): boolean {
  return startedAt !== null && now >= startedAt && now - startedAt < PROMPT_GRACE_MS;
}

export type LockDecision = 'lock' | 'keep' | 'none';

// A skipped background has to be judged when the app comes back: leaving the picker by Home or screen-off sends no second background event.
export function appStateDecision(state: string, now: number): LockDecision {
  if (state === 'background') return backgroundDecision(now);
  if (state === 'active') return activeDecision(now);
  return 'none';
}

function backgroundDecision(now: number): LockDecision {
  if (!permissionPromptOpen(now)) {
    skippedAt = null;
    return 'lock';
  }
  skippedAt ??= now;
  return 'keep';
}

function activeDecision(now: number): LockDecision {
  if (skippedAt === null) return 'none';
  const waited = now - skippedAt;
  skippedAt = null;
  return waited >= 0 && waited < PROMPT_GRACE_MS ? 'keep' : 'lock';
}

// A system permission dialog pauses Inflow (AppState goes to the background), so every request runs inside the grace;
// without it the dialog locks the app and the screen that asked is gone when the owner comes back.
export async function duringPermissionPrompt<T>(ask: () => Promise<T>, now: number = Date.now()): Promise<T> {
  beginPermissionPrompt(now);
  try {
    return await ask();
  } finally {
    endPermissionPrompt();
  }
}
