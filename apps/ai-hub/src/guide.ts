// Wave 26 (ux-audit AI1 to AI3): where to get a key, which apps are asking, and which service does each job. Pure, so it is
// tested without React. Nothing here reads or returns a key: the hub's API has no call that does, and none may be added.
import type { AppInfo, JobKey, ModelChoice } from 'ai-hub-core';
import { SERVICE_LABEL, STRONGROOM } from './format.ts';

/** AI1: each provider's own key page, opened in the browser on a tap. The hub makes no request of its own for it. */
export const KEY_PAGES = [
  { service: 'gemini', label: 'Get a free Gemini key', url: 'https://aistudio.google.com/apikey' },
  { service: 'groq', label: 'Get a free Groq key', url: 'https://console.groq.com/keys' },
] as const;

/** The free-tier warning the apps show under Use AI, kept next to the Gemini key link. */
export const GEMINI_FREE_WARNING =
  'With a free Gemini key, Google may use what your apps send to improve its products. Turning on billing for the key avoids that.';

const isStrongroom = (pkg: string) => pkg === STRONGROOM || pkg.startsWith(`${STRONGROOM}.`);

/** AI2: the apps asking to use AI, newest first. Strongroom (and its test builds) never shows: it is always refused. */
export function pendingApps(list: readonly AppInfo[]): AppInfo[] {
  return list.filter((a) => a.pending && !a.enabled && !isStrongroom(a.packageName)).sort((a, b) => b.pendingAt - a.pendingAt || a.label.localeCompare(b.label));
}

/** At most this many "<App> wants to use AI" notices at the top; the rest are in Apps below. */
export const PENDING_SHOWN = 3;

export function pendingText(app: Pick<AppInfo, 'label'>): string {
  return `${app.label} wants to use AI. Allow it to send its AI requests through your keys.`;
}

export function morePendingText(n: number): string {
  return n === 1 ? '1 more app is asking. See Apps below.' : `${n} more apps are asking. See Apps below.`;
}

/** AI3: one line that says which service does each job, from the saved choices. */
export function modelsSummary(choices: Record<JobKey, ModelChoice>): string {
  const chat = choices.chat.service;
  const other = chat === 'groq' ? 'gemini' : 'groq';
  const one = (job: JobKey) => SERVICE_LABEL[choices[job].service];
  return (
    `Chat: ${SERVICE_LABEL[chat]} (${SERVICE_LABEL[other]} when ${SERVICE_LABEL[chat]} is busy or has no key). ` +
    `Images: ${one('vision')}. Embeddings: ${one('embed')}. Transcription: ${one('transcribe')}.`
  );
}
