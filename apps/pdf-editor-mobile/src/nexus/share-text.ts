import { locatorLabel, plainAnswer, type Answer, type Minutes, type Segment } from '@apps-hub/knowledge-core';

import { NAME_NUDGE } from './about-you.ts';
import { clockTime, missingLine } from './labels.ts';

// Plain text for Share and Copy. Built only when the owner taps one of them; nothing here is sent anywhere by itself.

const times = (cites: { startSec: number }[]) => cites.map((c) => clockTime(c.startSec)).join(', ');
const detail = (parts: (string | null | undefined)[]) => {
  const s = parts.filter((p) => p && p.trim()).join(' · ');
  return s ? ` (${s})` : '';
};

export function minutesText(title: string, m: Minutes): string {
  const out = [`Minutes of ${title}`, '', 'Summary', m.summary.trim()];
  if (m.decisions.length) out.push('', 'Decisions', ...m.decisions.map((d) => `- ${d.text.trim()}${detail([times(d.cites)])}`));
  if (m.actions.length) out.push('', 'Action items', ...m.actions.map((a) => `- ${a.text.trim()}${detail([a.owner, a.due, times(a.cites)])}`));
  if (m.missing?.length) out.push('', `Not in these minutes: ${missingLine(m.missing)}`);
  return out.join('\n');
}

export function transcriptText(title: string, segments: Segment[]): string {
  const lines = segments
    .filter((s) => s.text.trim())
    .map((s) => (s.locator && 'startSec' in s.locator ? `[${clockTime(s.locator.startSec)}] ${s.text.trim()}` : s.text.trim()));
  return [`Transcript of ${title}`, '', ...lines].join('\n');
}

/** The question, the answer without Nexus's own name nudge, and the titles of the sources it cited. */
export function answerText(question: string, answer: Answer): string {
  const text = plainAnswer(answer.text.split(NAME_NUDGE).join('')).trim();
  const out = [question.trim(), '', text];
  if (answer.citations.length) {
    out.push('', 'Sources', ...answer.citations.map((c) => `[${c.n}] ${c.origin ?? c.title}${c.locator ? `, ${locatorLabel(c.locator)}` : ''}`));
  }
  return out.join('\n');
}
