// Wave 27 (N1, N3, N4): small pure helpers behind the Stream, Library and item screens.
// Everything here only builds text on the phone. Nothing is sent until the owner taps Ask, Add to Inflow or Do with
// Deputy, through the paths those buttons already use.
import { AiError } from '@apps-hub/knowledge-core';
import type { ItemKind } from '@apps-hub/library-core';

import { addTodoExtras, clean, cut, proposeTaskExtras } from './action-links.ts';

const MAX_TITLE_IN_QUESTION = 60;
const MAX_EXAMPLES = 3;
const MAX_HANDED_WORDS = 500;

export interface ExampleSource {
  kind: ItemKind;
  title: string;
  /** Only items Nexus has finished reading can answer; kept-out items are never offered. */
  ready: boolean;
  keptOut: boolean;
}

const QUESTION: Partial<Record<ItemKind, (title: string) => string>> = {
  audio: (t) => `What did we decide in ${t}?`,
  pdf: (t) => `Summarise ${t}`,
  scan: (t) => `What does ${t} say?`,
  note: (t) => `What did I write about ${t}?`,
  image: (t) => `What is in ${t}?`,
  article: (t) => `Summarise ${t}`,
};

// Up to three questions built from the owner's own newest items (the Stream lists own items only, newest first):
// at most one per kind, so a day of voice notes does not fill every chip. A chip only fills the question box.
export function askExamples(items: readonly ExampleSource[]): string[] {
  const out: string[] = [];
  const kinds = new Set<ItemKind>();
  for (const item of items) {
    if (out.length >= MAX_EXAMPLES) break;
    if (!item.ready || item.keptOut || kinds.has(item.kind)) continue;
    const ask = QUESTION[item.kind];
    const title = cut(clean(item.title), MAX_TITLE_IN_QUESTION).replace(/[.?!:;,]+$/, '');
    if (!ask || !title) continue;
    kinds.add(item.kind);
    out.push(ask(`“${title}”`));
  }
  return out;
}

// N3: Library hands its search words to Ask Nexus in memory, not as a link parameter, so no other app can fill the
// question box through a deep link. The Stream takes them once, when it next comes into view.
let handed: string | null = null;

export function handAskWords(words: string): boolean {
  const value = cut(clean(words), MAX_HANDED_WORDS);
  handed = value || null;
  return handed !== null;
}

export function takeAskWords(): string | null {
  const value = handed;
  handed = null;
  return value;
}

// Wave 28: Capture and Ask share one text box, and the Stream stays mounted while the owner is in Library. Handed words
// and example chips fill the box only while it is blank, so an unsaved thought or a typed question is never thrown
// away. Returns the text to put in the box, or null to leave the box (and the mode) as it is.
export function fillIfBlank(current: string, words: string | null | undefined): string | null {
  if (!words || !words.trim()) return null;
  return current.trim() ? null : words;
}

type Mode = 'capture' | 'ask';
/** Words kept beside the box, with the mode they belong to. `jarvis`: a question from Jarvis; else what was in the box when the owner took other words. */
export interface Beside {
  words: string;
  mode: Mode;
  jarvis: boolean;
}
export interface Box {
  text: string;
  mode: Mode;
  beside: readonly Beside[];
}

/** A question from Jarvis goes into the box only while it is blank, else beside it, in place of one that still waits there. */
export function bringQuestion(box: Box, question: string): Box {
  const beside = box.beside.filter((b) => !b.jarvis && b.words.trim() !== question);
  if (box.text.trim() && box.text.trim() !== question) return { ...box, beside: [...beside, { words: question, mode: 'ask', jarvis: true }] };
  return { text: question, mode: 'ask', beside };
}

/** The owner takes words from beside the box. What was in the box waits there instead, so nothing typed is lost. */
export function takeBeside(box: Box, at: number): Box {
  const taken = box.beside[at];
  if (!taken) return box;
  const rest = box.beside.filter((b) => b !== taken && b.words !== box.text);
  return { text: taken.words, mode: taken.mode, beside: box.text.trim() ? [...rest, { words: box.text, mode: box.mode, jarvis: false }] : rest };
}

// Wave 28: run a button's action so that both a synchronous throw and a rejected promise reach onError.
// `Promise.resolve(run())` misses a synchronous throw, because run() throws before Promise.resolve is reached.
export function runCaught(run: () => unknown, onError: (err: unknown) => void): Promise<void> {
  return Promise.resolve()
    .then(run)
    .then(
      () => undefined,
      (err: unknown) => onError(err),
    );
}

/** A lost connection is often gone a second later, and the owner is waiting: Ask goes once more by itself. Any other error (a timeout is billed, a missing key needs the owner) is shown. */
export async function askOnceMore<T>(ask: () => Promise<T>): Promise<T> {
  try {
    return await ask();
  } catch (err) {
    if (err instanceof AiError && err.kind === 'dropped') return ask();
    throw err;
  }
}

// N4: an idea on the owner's own item offers the same two buttons as a Minutes action item. An item read from another
// app (Inflow, Clipboard, Deputy) never offers them, the same rule as its note text.
export function ideaLinks(idea: string, itemTitle: string, fromOtherApp: boolean) {
  if (fromOtherApp) return null;
  const inflow = addTodoExtras({ text: idea, minutesLabel: `An idea from ${clean(itemTitle) || 'a Nexus item'}` });
  const deputy = proposeTaskExtras({ text: idea });
  return inflow || deputy ? { inflow, deputy } : null;
}
