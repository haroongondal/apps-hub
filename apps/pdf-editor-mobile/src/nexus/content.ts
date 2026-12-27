import { planSource, transcribeInChunks, type ContentPort, type Segment, type TranscribeSource } from '@apps-hub/knowledge-core';
import type { Item } from '@apps-hub/library-core';
import { ScanStore } from '@apps-hub/scan-core';
import { AudioChunks } from 'audio-chunks';
import { File, Paths } from 'expo-file-system';

import { openLibrary } from '../library/open-library';
import { itemFile } from '../library/paths';

import { ai } from './ai';
import { madeHere } from './labels';
import { pieceStore } from './piece-store';
import { scanSegments } from './scan-text';
import { hubLanguage, pieceKey, readLanguage, type LanguageChoice, type LanguageFile } from './transcribe-language';
import { AUDIO_EXTS, AUDIO_TYPES, type AudioExt } from './share-intake';

const MAX_UPLOAD = 25 * 1024 * 1024; // the transcription API's file limit
const upload = (file: File, ext: AudioExt, choice: LanguageChoice) => {
  const language = hubLanguage(choice);
  return ai.transcribe({ uri: file.uri, name: `audio.${ext}`, type: AUDIO_TYPES[ext], ...(language ? { language } : {}) });
};

/** The language the owner picked on the recording's screen, in `library/<id>/language.txt`; no file is Auto. */
export function languageFile(itemId: string): LanguageFile {
  const file = () => itemFile(itemId, 'language.txt');
  return {
    read: async () => (file().exists ? file().text() : null),
    write: async (text) => file().write(text),
    remove: async () => {
      if (file().exists) file().delete();
    },
  };
}

/** Recordings made in Nexus are audio.m4a; shared ones keep their format (audio.ogg, audio.mp3, ...). */
export function audioFile(itemId: string): { file: File; ext: AudioExt } {
  for (const ext of AUDIO_EXTS) {
    const file = itemFile(itemId, `audio.${ext}`);
    if (file.exists) return { file, ext };
  }
  return { file: itemFile(itemId, 'audio.m4a'), ext: 'm4a' };
}

const WRITTEN = 'written.txt';

/** Keeps when an item was written or recorded (for a recording, its end), since "tomorrow" in it counts from then; null says nobody knows. */
export const setWritten = (itemId: string, at: number | null): void => itemFile(itemId, WRITTEN).write(String(at ?? ''));

/** Null when it is not known: shared, imported without a date, edited on another day, or made before this was kept. */
export function writtenAt(item: Pick<Item, 'id' | 'kind' | 'title' | 'createdAt'>): number | null {
  const file = itemFile(item.id, WRITTEN);
  if (file.exists) return Number(file.textSync()) || null;
  return item.kind === 'audio' && madeHere(item.title) ? item.createdAt : null;
}

interface Piece {
  file: File;
  temp: boolean; // a cut we made, to delete after the upload
}

/**
 * Transcribes a recording made of one file or several (a meeting's rolling segment files), each with its start in
 * the whole recording. Files are cut under the limit with no re-encoding and sent one piece at a time; the
 * transcript keeps the whole recording's times. Finished pieces are saved (see `pieceStore`), so a retry or a
 * restart sends only what is missing; `content.saved` removes them once the transcript is stored, `content.withdrawn` when the item is kept out.
 */
export async function transcribeFiles(
  itemId: string,
  files: { file: File; offsetMs: number }[],
  check?: () => Promise<void>, // throws once the item is kept out of Nexus, so no further piece is cut or sent
  language: LanguageChoice = 'auto',
): Promise<Segment[]> {
  const cutter = AudioChunks;
  if (!cutter) throw new Error('This recording is over 25 MB, too long to transcribe on this phone.');
  const source: TranscribeSource = await Promise.all(
    files.map(async ({ file, offsetMs }) => ({
      key: pieceKey(`${file.uri}|${file.size}|${file.modificationTime}`, language), // a replaced or edited file, or another language, is a new recording
      bytes: file.size,
      durationMs: await cutter.durationMs(file.uri),
      offsetMs,
    })),
  );
  return transcribeInChunks<Piece>({
    windows: planSource(source, MAX_UPLOAD),
    store: pieceStore(itemId),
    check,
    cut: async (w, i) => {
      const { file } = files[w.file ?? 0];
      if (w.startMs === 0 && w.endMs >= source[w.file ?? 0].durationMs && file.size <= MAX_UPLOAD) return { file, temp: false };
      const piece = new File(Paths.cache, `transcribe-${itemId}-${i}.m4a`);
      if (piece.exists) piece.delete(); // left over from a run the system killed
      const bytes = await cutter.cut(file.uri, w.startMs, w.endMs, piece.uri);
      if (bytes <= MAX_UPLOAD) return { file: piece, temp: true };
      piece.delete();
      throw new Error('That piece came out over 25 MB.');
    },
    transcribe: (piece) => upload(piece.file, 'm4a', language),
    release: (piece) => {
      if (piece.temp && piece.file.exists) piece.file.delete();
    },
  });
}

// Scan text is read with pure TS on the Library's connection, so the pdf-scan native module (Android only) is never loaded for it.
let scans: Promise<ScanStore> | null = null;
function scanStore(): Promise<ScanStore> {
  if (!scans) {
    scans = openLibrary().then((lib) => ScanStore.open(lib.db));
    scans.catch(() => {
      scans = null;
    });
  }
  return scans;
}

export const content: ContentPort = {
  async segments(item, check): Promise<Segment[]> {
    if (item.kind === 'note') {
      const file = itemFile(item.id, 'note.md');
      return [{ text: file.exists ? await file.text() : '', locator: null }];
    }
    if (item.kind === 'audio') {
      const { file, ext } = audioFile(item.id);
      if (!file.exists) throw new Error('The recording is missing from this device.');
      const language = await readLanguage(languageFile(item.id));
      if (file.size <= MAX_UPLOAD) {
        await check?.(); // kept out while the language was read: the recording must not go
        return upload(file, ext, language);
      }
      if (ext !== 'm4a') throw new Error('This recording is over 25 MB and only M4A recordings can be cut into pieces.');
      return transcribeFiles(item.id, [{ file, offsetMs: 0 }], check, language);
    }
    if (item.kind === 'image') {
      const file = itemFile(item.id, 'image.jpg');
      if (!file.exists) throw new Error('The image is missing from this device.');
      return [{ text: await ai.readImage(file), locator: null }];
    }
    // A scan has text only after the owner tapped Read for Ask; it is cited by page, like a PDF.
    if (item.kind === 'scan') return scanSegments(await (await scanStore()).pageTexts(item.id));
    if (item.kind === 'pdf') {
      const pages = itemFile(item.id, 'pages.json');
      if (pages.exists) return (JSON.parse(await pages.text()) as string[]).map((text, i) => ({ text, locator: { page: i + 1 } }));
    }
    return [{ text: await (await openLibrary()).getBody(item.id), locator: null }];
  },
  async saved(item) {
    if (item.kind === 'audio') await pieceStore(item.id).clear();
  },
  async withdrawn(itemId) {
    await pieceStore(itemId).clear();
  },
};
