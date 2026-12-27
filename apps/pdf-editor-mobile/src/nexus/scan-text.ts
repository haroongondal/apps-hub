import { AiError, type Segment } from '@apps-hub/knowledge-core';
import type { PageKind } from '@apps-hub/scan-core';

import type { ImageFile } from './hub-ai.ts';
import type { HubProblem, HubState } from './hub-state.ts';

// "Read for Ask" on a scan (Library search is the phone's own work, scan/phone-text.ts): only on the owner's tap, one page picture at a time to Gemini through AI hub, never on its own.

/** Fixed: no text from the owner, the scan or another app goes into it. */
export const SCAN_TEXT_PROMPT =
  'Copy out all the text in this image exactly as it is written, in its original language and script. Do not translate, correct, describe, summarise or add anything. Keep the line breaks. Reply with the text only. If there is no text, reply with nothing.';

export const SCAN_CARD_LINE = 'This scan holds cards, such as ID cards. Nexus does not send card pictures to be read.';
export const SCAN_KEPT_OUT_LINE = 'Kept out of Nexus. Add it back to let Ask read it.';
export const SCAN_READ_FAILED = "Nexus couldn't read the pages. Check your connection, then tap Read for Ask again.";

/** A scan made in card mode (an ID card, or front and back on one sheet) is never sent to be read. */
export const isCardScan = (pages: readonly { kind: PageKind }[]): boolean => pages.some((p) => p.kind !== 'page');

/** The model may wrap the text in a code fence or send Windows line ends; nothing else is changed. */
export function cleanPageText(reply: string): string {
  let text = reply.replace(/\r\n?/g, '\n').trim();
  const fenced = /^```[^\n]*\n([\s\S]*?)\n?```$/.exec(text);
  if (fenced) text = fenced[1].trim();
  return text;
}

/** Nexus's segments for a scan: one per page with text, cited by page like a PDF. */
export function scanSegments(texts: readonly string[]): Segment[] {
  return texts.flatMap((text, i) => (text.trim() === '' ? [] : [{ text, locator: { page: i + 1 } }]));
}

/** The Library's search text for a scan, laid out like a PDF's: the pages with text, in order. */
export function scanBody(texts: readonly string[]): string {
  return texts.filter((t) => t.trim() !== '').join('\n\n');
}

export interface ScanTextPage {
  pageId: string;
  kind: PageKind;
  ocrState: 'pending' | 'done' | 'failed';
}

/** Pages not read yet, so a second tap after adding pages, or after a stop, reads only those. */
export const pagesToRead = <P extends ScanTextPage>(pages: readonly P[]): P[] => pages.filter((p) => p.ocrState !== 'done');

/** Asked once per scan: before its first page is read. */
export const needsConsent = (pages: readonly ScanTextPage[]): boolean => !pages.some((p) => p.ocrState === 'done');

export interface ScanTextDeps {
  keptOut(): Promise<boolean>;
  hubState(): Promise<HubState>;
  pages(): Promise<ScanTextPage[]>;
  /** The page picture, or null when it is missing from the phone. */
  file(pageId: string): ImageFile | null;
  /** `ai.readImage(file, SCAN_TEXT_PROMPT)`. */
  read(file: ImageFile): Promise<string>;
  savePage(pageId: string, text: string): Promise<void>;
  texts(): Promise<string[]>;
  setBody(text: string): Promise<void>;
  /** Queues the scan in Nexus the way a PDF's new text is queued; a kept-out scan is not queued. */
  enqueue(): Promise<void>;
}

export type ScanTextResult =
  | { kind: 'kept-out' }
  | { kind: 'card' }
  | { kind: 'no-pages' }
  | { kind: 'hub'; state: HubProblem; read: number }
  | { kind: 'waiting'; read: number }
  | { kind: 'failed'; line: string; read: number }
  | { kind: 'done'; read: number };

/**
 * Reads each page not read yet, saves its text at once (a stop resumes from the next page), then writes the
 * Library's search text and queues the scan. A kept-out or card scan sends nothing; Keep out is checked before every page.
 */
export async function makeScanSearchable(d: ScanTextDeps): Promise<ScanTextResult> {
  if (await d.keptOut()) return { kind: 'kept-out' };
  const pages = await d.pages();
  if (pages.length === 0) return { kind: 'no-pages' };
  if (isCardScan(pages)) return { kind: 'card' };
  const state = await d.hubState();
  if (state !== 'ready') return { kind: 'hub', state, read: 0 };

  let read = 0;
  let stop: ScanTextResult | null = null;
  for (const page of pagesToRead(pages)) {
    if (await d.keptOut()) return { kind: 'kept-out' };
    const file = d.file(page.pageId);
    if (!file) {
      stop = { kind: 'failed', line: 'A page picture is missing from this phone.', read };
      break;
    }
    try {
      const text = cleanPageText(await d.read(file));
      if (await d.keptOut()) return { kind: 'kept-out' }; // kept out while the page was out: its text is not kept
      await d.savePage(page.pageId, text);
      read++;
    } catch (err) {
      stop = await failure(err, d, read);
      break;
    }
  }
  if (read > 0) {
    await d.setBody(scanBody(await d.texts()));
    await d.enqueue();
  }
  return stop ?? { kind: 'done', read };
}

async function failure(err: unknown, d: ScanTextDeps, read: number): Promise<ScanTextResult> {
  if (err instanceof AiError && err.kind === 'auth') {
    const state = await d.hubState().catch((): HubState => 'ready');
    if (state !== 'ready') return { kind: 'hub', state, read };
  }
  if (err instanceof AiError && err.kind === 'unanswered') return { kind: 'waiting', read };
  if (err instanceof AiError && (err.kind === 'bad_request' || err.kind === 'too_long')) return { kind: 'failed', line: err.message, read };
  return { kind: 'failed', line: SCAN_READ_FAILED, read };
}

/** What the scan screen says after a run. */
export function scanTextLine(r: Extract<ScanTextResult, { kind: 'done' | 'failed' }>, total: number): string {
  if (r.kind === 'failed') return r.read > 0 ? `${r.line} Read ${r.read} of the pages; tap Read for Ask to read the rest.` : r.line;
  if (r.read === 0) return 'Ask can already read every page.';
  return `Read ${r.read} ${r.read === 1 ? 'page' : 'pages'} of ${total}. Nexus is adding the scan to Ask.`;
}
