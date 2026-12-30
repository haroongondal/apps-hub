// Wave 26 (ux-audit AI1 to AI3): where to get a key, which apps are asking, and which service does each job. Pure, so it is
// tested without React. Nothing here reads or returns a key: the hub's API has no call that does, and none may be added.
import type { AppInfo, CallInfo, JobKey, KeyInfo, ModelChoice } from 'ai-hub-core';
import { JOBS, SERVICE_LABEL, STRONGROOM, keyHealthText, lastUsedText } from './format.ts';

/** AI1: each provider's own key page, opened in the browser on a tap. The hub makes no request of its own for it. */
export const KEY_PAGES = [
  { service: 'gemini', label: 'Get a free Gemini key', url: 'https://aistudio.google.com/apikey' },
  { service: 'groq', label: 'Get a free Groq key', url: 'https://console.groq.com/keys' },
] as const;

/** The free-tier warning the apps show under Use AI. The hub can't tell a free key from a billed one, so every Gemini key carries it. */
export const GEMINI_FREE_WARNING =
  'With a free Gemini key, Google may use what your apps send to improve its products. Turning on billing for the key avoids that.';

/** A saved key's row: how it is doing and, for Gemini, what a free key costs. */
export function keySubtitle(key: Pick<KeyInfo, 'service' | 'health'>, now: number): string {
  const health = keyHealthText(key.health, now);
  return key.service === 'gemini' ? `${health}\n${GEMINI_FREE_WARNING}` : health;
}

const isStrongroom = (pkg: string) => pkg === STRONGROOM || pkg.startsWith(`${STRONGROOM}.`);

/** AI2: the apps asking to use AI, newest first. Strongroom (and its test builds) never shows: it is always refused. */
export function pendingApps(list: readonly AppInfo[]): AppInfo[] {
  return list.filter((a) => a.pending && !a.enabled && a.installed && !isStrongroom(a.packageName)).sort((a, b) => b.pendingAt - a.pendingAt || a.label.localeCompare(b.label));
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
    `Images: ${one('vision')}. Search: ${one('embed')}. Transcription: ${one('transcribe')}.`
  );
}

const DAY_MS = 86_400_000;

// A key failure is about the service, not the caller; any other is over once the same app's same job works.
function worksAgain(failed: CallInfo, later: CallInfo): boolean {
  if (later.error) return false;
  if (failed.error === 'auth') return later.service === failed.service;
  return later.packageName === failed.packageName && later.job === failed.job;
}

/** The newest failed request not since made good, for the top of the screen (the log is newest first). After a day it is only in Recent requests. */
export function newestFailure(calls: readonly CallInfo[], now: number): CallInfo | null {
  const call = calls.find((c, i) => c.error && !calls.slice(0, i).some((later) => worksAgain(c, later)));
  return call && now - call.time < DAY_MS ? call : null;
}

const FAILURE_HELP: Record<string, (service: string) => string> = {
  auth: (s) => `No ${s} key worked. Check your ${s} keys below.`,
  rate: (s) => `Every ${s} key was at its limit. Wait a minute, or add another key below.`,
  bad_request: (s) => `${s} turned the request down. Try again, with less text if it was long.`,
  too_large: (s) => `The request was too long for ${s}. Send less at a time.`,
  server: (s) => `${s} had a problem. Try again later.`,
  offline: (s) => `AI hub couldn't reach ${s}. Check the phone's connection and try again.`,
  dropped: (s) => `The connection to ${s} was lost before the answer came. Check the phone's connection and try again.`,
  timeout: (s) => `No answer came from ${s} in time. Check the phone's connection, then try again.`,
  internal: () => 'AI hub had a problem of its own. Try again.',
};

/** What failed, why and what to do, in plain words. The status code and reply shape stay in Recent requests. */
export function failureNotice(call: CallInfo, now: number): { title: string; body: string } {
  const service = SERVICE_LABEL[call.service] ?? call.service;
  const job = JOBS.find((j) => j.key === call.job)?.label.toLowerCase() ?? 'a request';
  // Before too_large existed, a 413 was logged as bad_request.
  const help = FAILURE_HELP[call.code === 413 ? 'too_large' : call.error ?? ''] ?? FAILURE_HELP.internal;
  return {
    title: `${call.label}: ${job} failed ${lastUsedText(call.time, now).replace('Used ', '')}`,
    body: help(service),
  };
}
