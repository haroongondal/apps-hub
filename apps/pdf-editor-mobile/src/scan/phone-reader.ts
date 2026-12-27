import type { Library } from '@apps-hub/library-core';
import { AppState, Platform } from 'react-native';
import TextOcr, { allText } from 'text-ocr';

import { openLibrary } from '../library/open-library';
import { itemFile } from '../library/paths';
import { forgetTries, givenUpPdfs, noteTry } from '../nexus/pdf-tries';
import { openKnowledge } from '../nexus/worker';

import { loadOcrLanguage } from './ocr-language';
import { forgetGonePages, readOnPhone, readPicture, searchText, type PhoneTextDeps } from './phone-text';
import { getScanService } from './service';

const PAGE = 200;
const pictureOf = (id: string, pageId: string) => itemFile(id, `pages/${pageId}.jpg`);
const textFile = (id: string) => itemFile(id, 'phone-text.json');

async function pagesOf(id: string): ReturnType<PhoneTextDeps['pages']> {
  const service = await getScanService();
  const texts = await service.pageTexts(id);
  return (await service.pages(id)).map((p, i) => {
    const file = pictureOf(id, p.pageId);
    return { pageId: p.pageId, kind: p.kind, ocrState: p.ocrState, picture: file.exists ? `${p.pageId}:${file.size}:${file.modificationTime}` : null, text: texts[i] ?? '' };
  });
}

async function savedTexts(id: string): Promise<Record<string, string>> {
  const file = textFile(id);
  if (!file.exists) return {};
  try {
    return JSON.parse(await file.text()) as Record<string, string>;
  } catch {
    return {}; // half written when the app was closed: the pages are read again
  }
}

/** The search text of a scan with what the phone read on the pages that Read for Ask has not. */
export const scanSearchText = async (id: string): Promise<string> => searchText(await pagesOf(id), await savedTexts(id));

const inFront = () => AppState.currentState === 'active';
const failed = new Set<string>(); // in this launch; after three launches a scan is left alone (pdf-tries)

const portFor = (lib: Library, id: string, goOn: PhoneTextDeps['goOn']): PhoneTextDeps => ({
  pages: () => pagesOf(id),
  saved: () => savedTexts(id),
  save: async (texts) => textFile(id).write(JSON.stringify(texts)),
  read: (pageId) => readPicture(async (lang) => allText((await TextOcr.recognizeFile(pictureOf(id, pageId).uri, lang)).lines), loadOcrLanguage()),
  setBody: (text) => lib.setBody(id, text),
  goOn,
});

async function readScans(): Promise<void> {
  const lib = await openLibrary();
  const givenUp = await givenUpPdfs(lib.db, await lib.allIds());
  for (let offset = 0; ; offset += PAGE) {
    const scans = await lib.list({ everywhere: true, kind: 'scan', ownOnly: true, offset, limit: PAGE });
    for (const { id } of scans) {
      const goOn = async () => inFront() && !failed.has(id) && !givenUp.has(id) && !(await (await openKnowledge()).isExcluded(id));
      try {
        if (await readOnPhone(portFor(lib, id, goOn))) await forgetTries(lib.db, id);
      } catch (err) {
        failed.add(id);
        await noteTry(lib.db, id);
        console.warn('The phone could not read a scan', err);
      }
    }
    if (scans.length < PAGE || !inFront()) return;
  }
}

/** A page was deleted: Library search forgets it now. */
export const forgetPage = async (id: string): Promise<void> => forgetGonePages(portFor(await openLibrary(), id, async () => false));

let running = false;
let again = false;

/** Reads what is new. One run at a time; a call during a run adds one more after it. */
export async function readNewScans(): Promise<void> {
  if (Platform.OS !== 'android') return;
  if (running) {
    again = true;
    return;
  }
  running = true;
  try {
    do {
      again = false;
      await readScans();
    } while (again && inFront());
  } catch (err) {
    console.warn('The phone could not look for new scans', err);
  } finally {
    running = false;
  }
}

/** On start, on coming back to Nexus, and after a scan is saved. */
export function startScanReader(): () => void {
  void readNewScans();
  const sub = AppState.addEventListener('change', (state) => {
    if (state === 'active') void readNewScans();
  });
  return () => sub.remove();
}
