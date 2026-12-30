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

// Wave 28: the Stream stays mounted while the owner is in Library. Handed words and example chips fill the box only while
// it is blank, so a typed question is never thrown away. Returns the text to put in the box, or null to leave it as it is.
export function fillIfBlank(current: string, words: string | null | undefined): string | null {
  if (!words || !words.trim()) return null;
  return current.trim() ? null : words;
}

export type Mode = 'capture' | 'ask';
/** Questions kept beside the box. `jarvis`: a question from Jarvis; else what was in the box when the owner took another one. */
export interface Beside {
  words: string;
  jarvis: boolean;
}
/** What is typed in Stream: a note and a question have a draft each, so neither ends up in the other. */
export interface Box extends Record<Mode, string> {
  mode: Mode;
  beside: readonly Beside[];
}

/** A question from Jarvis goes into the box only while no question is typed there, else beside it, in place of one that still waits there. */
export function bringQuestion(box: Box, question: string): Box {
  const beside = box.beside.filter((b) => !b.jarvis && b.words.trim() !== question);
  if (box.ask.trim() && box.ask.trim() !== question) return { ...box, mode: 'ask', beside: [...beside, { words: question, jarvis: true }] };
  return { ...box, ask: question, mode: 'ask', beside };
}

/** The owner takes a question from beside the box. The one that was in the box waits there instead, so nothing typed is lost. */
export function takeBeside(box: Box, at: number): Box {
  const taken = box.beside[at];
  if (!taken) return box;
  const rest = box.beside.filter((b) => b !== taken && b.words !== box.ask);
  return { ...box, ask: taken.words, mode: 'ask', beside: box.ask.trim() ? [...rest, { words: box.ask, jarvis: false }] : rest };
}

/** Where Capture was scrolled to. Ask shares its list and has a place of its own, so this one is kept while Ask shows. */
export class StreamPlace {
  private y = 0;
  private away = false;
  scrolled(y: number): void {
    if (!this.away) this.y = y;
  }
  leave(): void {
    this.away = true;
  }
  /** Where the list has to go for Capture, or null when it is there. */
  back(): number | null {
    return this.away ? this.y : null;
  }
  /** Capture is in its place again, or the owner has scrolled it somewhere else. */
  settle(): void {
    this.away = false;
  }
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
