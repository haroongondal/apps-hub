import type { PageKind } from '@apps-hub/scan-core';
import type { OcrLanguage } from 'text-ocr';

import { isCardScan, scanBody } from '../nexus/scan-text.ts';

// Library search for scans, read by the phone itself. The text goes into the search index and a file beside the scan, never into
// the scan's page text: that is what Nexus sends to be indexed, and only the owner's tap on Read for Ask may fill it.

/** Less than this is no page of text: probably the wrong language. */
const LITTLE_TEXT = 20;

export interface PhoneTextDeps {
  /** In page order. `picture` names the page's picture and changes when it does; null when it is missing. `text` is what Read for Ask found. */
  pages(): Promise<{ pageId: string; kind: PageKind; ocrState: 'pending' | 'done' | 'failed'; picture: string | null; text: string }[]>;
  /** Text the phone has read, by picture. */
  saved(): Promise<Record<string, string>>;
  save(texts: Record<string, string>): Promise<void>;
  read(pageId: string): Promise<string>;
  setBody(text: string): Promise<void>;
  /** Asked before each page: false once the app is left or the scan is kept out of Nexus. */
  goOn(): Promise<boolean>;
}

type Pages = Awaited<ReturnType<PhoneTextDeps['pages']>>;

/** The scan's search text: what Read for Ask found on a page, else what the phone read there. */
export const searchText = (pages: Pages, saved: Record<string, string>): string =>
  scanBody(pages.map((p) => (p.ocrState === 'done' ? p.text : p.picture ? (saved[p.picture] ?? '') : '')));

/** Search text and saved texts for the pages the scan has now: a page may have been deleted, turned or read for Ask while another was being read. */
async function write(d: PhoneTextDeps, texts: Record<string, string>, pages: Pages): Promise<void> {
  const kept = Object.fromEntries(pages.flatMap((p) => (p.picture && texts[p.picture] !== undefined ? [[p.picture, texts[p.picture]]] : [])));
  // Search first, then the note that a page is read: stopped in between, the page is only read again.
  await d.setBody(searchText(pages, kept));
  await d.save(kept);
}

/** After a page was deleted: its text leaves search and the file beside the scan. */
export async function forgetGonePages(d: PhoneTextDeps): Promise<void> {
  await write(d, await d.saved(), await d.pages());
}

/** Forgets pages that are gone, then reads the ones nobody has read yet, one at a time. False when nothing changed. A scan of cards is not read. */
export async function readOnPhone(d: PhoneTextDeps): Promise<boolean> {
  const pages = await d.pages();
  const texts = { ...(await d.saved()) };
  const here = new Set(pages.map((p) => p.picture));
  const gone = Object.keys(texts).some((picture) => !here.has(picture));
  if (gone) await write(d, texts, pages);
  let changed = gone;
  const todo = isCardScan(pages) ? [] : pages.flatMap((p) => (p.ocrState !== 'done' && p.picture && texts[p.picture] === undefined ? [{ pageId: p.pageId, picture: p.picture }] : []));
  for (const { pageId, picture } of todo) {
    if (!(await d.goOn())) break;
    texts[picture] = await d.read(pageId);
    await write(d, texts, await d.pages());
    changed = true;
  }
  return changed;
}

export async function readPicture(read: (lang: OcrLanguage) => Promise<string>, lang: OcrLanguage): Promise<string> {
  const text = await read(lang);
  if (text.length >= LITTLE_TEXT) return text;
  const other = await read(lang === 'eng' ? 'urd+eng' : 'eng');
  return other.length > text.length ? other : text;
}
