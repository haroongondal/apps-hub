export const PAUSE_CHOICES = [
  { key: '10m', label: '10 minutes' },
  { key: '1h', label: '1 hour' },
  { key: 'until-resumed', label: 'Until I turn it on' },
] as const;

/** Matches CapturePolicy.paused on the Kotlin side: paused while the end time is still ahead. */
export function isPaused(pausedUntil: number, now: number): boolean {
  return pausedUntil > now;
}

/** The text of the "Saving is paused" notice, with when it ends. */
export function pausedText(pausedUntil: number, now: number): string {
  if (!isPaused(pausedUntil, now)) return '';
  if (pausedUntil >= Number.MAX_SAFE_INTEGER) return 'Nothing you copy is saved until you resume. The bubble still pastes the clips you already have.';
  const mins = Math.max(1, Math.ceil((pausedUntil - now) / 60000));
  const left = mins >= 60 ? `${Math.round(mins / 60)} ${Math.round(mins / 60) === 1 ? 'hour' : 'hours'}` : `${mins} ${mins === 1 ? 'minute' : 'minutes'}`;
  return `Nothing you copy is saved for about ${left} more. The bubble still pastes the clips you already have.`;
}

/** Selected apps first, then A to Z; a search keeps apps whose name or package holds the text. */
export function pickerRows<T extends { pkg: string; label: string }>(apps: T[], never: string[], query: string): T[] {
  const q = query.trim().toLowerCase();
  const chosen = new Set(never);
  return apps
    .filter((a) => !q || a.label.toLowerCase().includes(q) || a.pkg.toLowerCase().includes(q))
    .sort((a, b) => Number(chosen.has(b.pkg)) - Number(chosen.has(a.pkg)) || a.label.localeCompare(b.label));
}
