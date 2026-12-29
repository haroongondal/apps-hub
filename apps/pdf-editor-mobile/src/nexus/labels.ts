import { AiError, locatorLabel, type Job, type Memory, type Minutes, type MinutesAction, type MinutesPoint, type Source } from '@apps-hub/knowledge-core';
import type { ItemKind } from '@apps-hub/library-core';
import type { Tone } from '@apps-hub/ui';

import { withoutBox } from './checklist.ts';
import { HUB_COPY, OFFLINE_LINE, WAITING_LINE, type HubState } from './hub-state.ts';

const MAX_TITLE = 80;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function noteTitle(text: string): string {
  const line = text.split('\n').find((l) => l.trim() !== '')?.trim() ?? '';
  const chars = Array.from(withoutBox(line).replace(/^#+\s*/, '').replace(/[\x00-\x1f\x7f-\x9f]/g, ''));
  if (chars.length === 0) return 'Untitled note';
  return chars.length > MAX_TITLE ? `${chars.slice(0, MAX_TITLE - 1).join('').trimEnd()}…` : chars.join('');
}

const CAPTURED = { audio: 'Voice note', image: 'Photo', meeting: 'Meeting' };

export function captureTitle(kind: keyof typeof CAPTURED, at: Date): string {
  const time = `${at.getDate()} ${MONTHS[at.getMonth()]} ${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
  return `${CAPTURED[kind]}, ${time}`;
}

/** A recording that still carries the name captureTitle gave it, so Nexus made it, at the time the item was saved. */
export const madeHere = (title: string): boolean => /^(?:Voice note|Meeting), \d{1,2} [A-Z][a-z]{2} \d\d:\d\d$/.test(title);

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

const WORKING: Record<Exclude<Job['stage'], 'done'>, (kind: ItemKind) => string> = {
  text: (kind) => (kind === 'audio' ? 'Transcribing' : kind === 'image' ? 'Reading the image' : 'Reading'),
  embed: () => 'Indexing',
  graph: () => 'Finding ideas',
};

// Messages written for the queue end with a promise that Nexus tries again; where nothing will, say it differently.
const RETRY_PROMISE = /\s*Nexus tries again( in a moment| later)?\.?$/;

export function jobLabel(
  job: Job | null,
  kind: ItemKind,
  ai: HubState,
  found: { ideas: number; links: number },
  keptOut = false,
  offline = false,
): { label: string; tone: Tone } {
  if (keptOut) return { label: 'Not in Nexus', tone: 'neutral' };
  if (!job) return { label: 'Not processed yet', tone: 'neutral' };
  if (job.status === 'done') {
    const label = [found.ideas && plural(found.ideas, 'idea'), found.links && plural(found.links, 'link')].filter(Boolean).join(', ') || 'Ready';
    return job.error ? { label: `${label}. ${job.error}`, tone: 'warn' } : { label, tone: 'ok' };
  }
  if (job.status === 'failed') {
    const why = job.error === WAITING_LINE ? 'AI hub never answered. Check AI hub and your connection, then try again' : (job.error ?? 'unknown error').replace(RETRY_PROMISE, '');
    return { label: `Couldn't process it: ${why}`, tone: 'danger' };
  }
  if (ai !== 'ready') return { label: HUB_COPY[ai].title, tone: 'warn' };
  if (job.status === 'queued' && job.error && (offline || job.error !== OFFLINE_LINE)) return { label: job.error, tone: 'warn' };
  return { label: `${WORKING[job.stage as Exclude<Job['stage'], 'done'>](kind)}…`, tone: 'accent' };
}

/** Failed, or finished with a stretch of a long recording left out. */
export const canRetry = (job: Job | null): boolean => job?.status === 'failed' || (job?.status === 'done' && job.error !== null);

const two = (n: number) => String(n).padStart(2, '0');

export function clockTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`;
}

export function minutesDetail(p: MinutesPoint & Partial<Pick<MinutesAction, 'owner' | 'due'>>): string {
  return [p.owner, p.due, p.cites.map((c) => clockTime(c.startSec)).join(', ')].filter(Boolean).join(' · ');
}

export const missingLine = (gaps: NonNullable<Minutes['missing']>): string => gaps.map((g) => `${clockTime(g.startSec)} to ${clockTime(g.endSec)}`).join(' and ');

export const seekTo = (p: MinutesPoint): number => p.cites[0].startSec;

// The queue's own messages promise a later retry; minutes, Ask and the CV maker run only on a tap, so they say what to do instead.
export function actionError(err: unknown): string {
  if (err instanceof AiError && err.kind === 'rate') return 'AI hub is busy. Wait a minute, then try again.';
  if (err instanceof AiError && err.kind === 'offline') return 'AI hub did not answer because this phone has no connection. Connect, then try again.';
  if (err instanceof AiError && err.kind === 'unanswered') return 'AI hub did not answer. Check your connection, then try again.';
  if (err instanceof AiError && err.kind === 'timeout') return `${err.message} Wait a moment, then try again.`;
  const message = err instanceof Error ? err.message : String(err);
  return RETRY_PROMISE.test(message) ? `${message.replace(RETRY_PROMISE, '')} Wait a moment, then try again.` : message;
}

/** An item read from another app is named by where it came from ("From Inflow message, 3 Nov"), not by its title. */
export const citationLabel = (c: Source & { n: number }) => `${c.n} · ${c.origin ?? c.title}${c.locator ? `, ${locatorLabel(c.locator)}` : ''}`;

// A source item's saved text opens with its own label line ("From Inflow message, 3 Nov, from Bank", blank line); the screen shows the label separately.
export const sourceText = (saved: string): string => saved.replace(/^From [^\n]*\n\n/, '');

/** The line under a memory: where it came from, and whether it waits for a question about health. */
export function memoryDetail(m: Pick<Memory, 'own' | 'health' | 'source'>): string | undefined {
  const from = m.source && `from ${m.source.title}${m.source.locator ? `, ${locatorLabel(m.source.locator)}` : ''}`;
  const parts = [from && (m.own ? `Changed by you, ${from}` : `F${from.slice(1)}`), m.health && 'Health'].filter(Boolean);
  return parts.length ? parts.join(' · ') : undefined;
}
