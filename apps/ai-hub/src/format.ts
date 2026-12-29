import type { AppInfo, CallInfo, JobKey, KeyHealth, ServiceKey, UsageCounts, UsagePeriod } from 'ai-hub-core';

export const STRONGROOM = 'com.haroon.strongroom';
export const BLOCKED_TEXT = 'Blocked: passwords never leave Strongroom.';
export const PENDING_TEXT = 'Asked to use AI. Allow?';
export const GONE_TEXT = 'No longer on this phone.';
export const KEYS_UNREADABLE = "Your saved keys couldn't be opened";

export const SERVICE_LABEL: Record<ServiceKey, string> = { groq: 'Groq', gemini: 'Gemini' };

export const JOBS: ReadonlyArray<{ key: JobKey; label: string }> = [
  { key: 'chat', label: 'Chat' },
  { key: 'vision', label: 'Images' },
  { key: 'embed', label: 'Search' },
  { key: 'transcribe', label: 'Transcription' },
];

export function servicesFor(job: JobKey): ServiceKey[] {
  if (job === 'chat') return ['groq', 'gemini'];
  return job === 'transcribe' ? ['groq'] : ['gemini'];
}

export function formatCount(n: number): string {
  if (n < 1000) return String(n);
  // Rounded to one decimal place before the unit is picked, so 999,950 reads 1M, not 1000k.
  const k = Math.round(n / 100) / 10;
  const [value, unit] = k < 1000 ? [k, 'k'] : [Math.round(n / 100_000) / 10, 'M'];
  return `${value.toFixed(1).replace(/\.0$/, '')}${unit}`;
}

export function lastUsedText(ms: number, now: number): string {
  if (ms <= 0) return 'Never used';
  const minutes = Math.floor((now - ms) / 60_000);
  if (minutes < 1) return 'Used just now';
  if (minutes < 60) return `Used ${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `Used ${hours} h ago`;
  const days = Math.floor(hours / 24);
  return `Used ${days} ${days === 1 ? 'day' : 'days'} ago`;
}

export function usageText(app: Pick<AppInfo, 'calls' | 'inputTokens' | 'outputTokens'>): string {
  if (app.calls === 0) return 'No calls yet';
  const calls = `${formatCount(app.calls)} ${app.calls === 1 ? 'call' : 'calls'}`;
  return `${calls}, ${formatCount(app.inputTokens)} tokens in, ${formatCount(app.outputTokens)} out`;
}

const FAILURE_TEXT: Record<string, string> = {
  auth: 'key refused',
  rate: 'rate limit',
  bad_request: 'request rejected',
  too_large: 'request too long',
  server: 'service error',
  offline: 'no connection',
  dropped: 'connection lost',
  timeout: 'timed out',
  internal: 'AI hub error',
};

export function requestText(call: Pick<CallInfo, 'job' | 'service' | 'time' | 'error' | 'code' | 'fellBack' | 'detail'>, now: number): string {
  const job = JOBS.find((j) => j.key === call.job)?.label ?? 'Request';
  const service = SERVICE_LABEL[call.service] ?? call.service;
  if (!call.error) return `${job} with ${service}. ${lastUsedText(call.time, now)}`;
  const ago = lastUsedText(call.time, now).replace('Used ', '');
  const why = FAILURE_TEXT[call.error] ?? 'unexpected error';
  const status = call.code ? ` (HTTP ${call.code})` : '';
  return `${job} with ${service} failed ${ago}: ${why}${status}${call.fellBack ? ', other service tried too' : ''}${call.detail ? `, ${call.detail}` : ''}`;
}

const RECENT_SHOWN = 5;

/** Recent requests: the five newest, the row that opens or closes the rest, and the rest while open. */
export function recentRows<T>(list: readonly T[], showAll: boolean): { first: T[]; rest: T[]; toggle: { title: string; subtitle?: string } | null } {
  const hidden = list.length - RECENT_SHOWN;
  const first = list.slice(0, RECENT_SHOWN);
  if (hidden <= 0) return { first, rest: [], toggle: null };
  if (showAll) return { first, rest: list.slice(RECENT_SHOWN), toggle: { title: 'Show fewer' } };
  return { first, rest: [], toggle: { title: `See all ${list.length}`, subtitle: `${hidden} more not shown` } };
}

// Expo wraps a native failure as "Call to function ... rejected.\n→ Caused by: <message>".
// Native errors arrive as "java.lang.IllegalArgumentException: <message>"; people should only see the message.
const JVM_CLASS = /^\s*(?:[a-z_][\w$]*\.)+[A-Z][\w$]*(?:Exception|Error):\s*/;

export function plainError(e: unknown): string {
  const text = e instanceof Error ? e.message : String(e);
  const cause = (text.split('Caused by: ').pop() ?? text).replace(JVM_CLASS, '');
  return cause.trim() || 'Something went wrong. Try again.';
}

export const keysUnreadable = (message: string): boolean => message.startsWith(KEYS_UNREADABLE);

export function clockText(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** One short line for a key row. `now` is passed in so it can be tested. */
export function keyHealthText(health: KeyHealth | undefined, now: number): string {
  switch (health?.state) {
    case 'ok':
      return `Working. ${lastUsedText(health.at ?? 0, now).replace('Used', 'Checked')}`;
    case 'limited':
      return health.until && health.until > now ? `Limited until ${clockText(health.until)}` : 'Limited';
    case 'limit_passed':
      return 'Was limited. The wait is over, not tried since';
    case 'refused':
      return `Refused${health.code ? ` (HTTP ${health.code})` : ''}. Check this key`;
    default:
      return 'Not checked yet';
  }
}

const EMPTY: UsageCounts = { calls: 0, inputTokens: 0, outputTokens: 0, images: 0, texts: 0, audioSeconds: 0 };

function plural(n: number, one: string, many: string): string {
  return `${formatCount(n)} ${n === 1 ? one : many}`;
}

function minutesText(seconds: number): string {
  return seconds < 60 ? `${seconds} s` : `${Math.round(seconds / 60)} min`;
}

/** What one job used, in the words that suit it: tokens for chat, pictures, texts or audio for the rest. */
export function jobCountsText(job: JobKey, c: UsageCounts): string {
  const calls = plural(c.calls, 'call', 'calls');
  const parts = [calls];
  if (job === 'chat' || job === 'vision') parts.push(`${formatCount(c.inputTokens)} in, ${formatCount(c.outputTokens)} out`);
  if (c.images > 0) parts.push(plural(c.images, 'image', 'images'));
  if (job === 'embed' && c.texts > 0) parts.push(plural(c.texts, 'text', 'texts'));
  if (job === 'transcribe' && c.audioSeconds > 0) parts.push(`${minutesText(c.audioSeconds)} of audio`);
  return parts.join(', ');
}

/** "Chat 3 calls, 1.2k in, 400 out. Search 2 calls, 40 texts." for one period, or "No calls". */
export function periodText(period: UsagePeriod | undefined): string {
  const byJob = period?.byJob ?? {};
  const lines = JOBS.filter((j) => (byJob[j.key]?.calls ?? 0) > 0).map((j) => `${j.label} ${jobCountsText(j.key, byJob[j.key] ?? EMPTY)}`);
  return lines.length === 0 ? 'No calls' : lines.join('. ');
}

/** An app's row on the main screen: how much it asks, in plain words. */
export function appLine(app: Pick<AppInfo, 'calls' | 'lastUsed' | 'today' | 'last30'>, now: number): string {
  if (app.calls === 0) return 'No requests yet.';
  return `${plural(app.today.calls, 'request', 'requests')} today, ${formatCount(app.last30.calls)} in the last 30 days. ${lastUsedText(app.lastUsed, now)}.`;
}

/** The same app under Advanced: its totals and what each job used. */
export function tokensText(app: Pick<AppInfo, 'calls' | 'inputTokens' | 'outputTokens' | 'today' | 'last30'>): string {
  return `${usageText(app)}.\nToday: ${periodText(app.today)}.\nLast 30 days: ${periodText(app.last30)}.`;
}
