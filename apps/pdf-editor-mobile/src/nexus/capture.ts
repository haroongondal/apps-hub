import type { Item, SqlPort } from '@apps-hub/library-core';
import { AudioChunks } from 'audio-chunks';
import { File } from 'expo-file-system';
import { PdfScan } from 'pdf-scan';

import { dirSize } from '../library/files';
import { newId } from '../library/ids';
import { openLibrary } from '../library/open-library';
import { itemDir, itemFile } from '../library/paths';

import { setWritten, writtenAt } from './content';
import { dueAfterEdit, sameDay } from './due';
import { captureTitle, noteTitle } from './labels';
import type { AudioExt } from './share-intake';
import { refreshTodayShare } from './today-share';
import { enqueue, openKnowledge } from './worker';

// Files first, row second: a crash in between leaves a directory the start-up sweep removes.
async function addItem(
  kind: Item['kind'],
  title: string,
  write: (id: string) => void | Promise<void>,
  body?: string,
  saved?: () => void,
  id = newId(),
  also?: (tx: SqlPort, id: string) => Promise<unknown>,
): Promise<Item> {
  const lib = await openLibrary();
  const dir = itemDir(id);
  dir.create({ intermediates: true });
  let item: Item;
  try {
    await write(id);
    item = await lib.createItem({ id, kind, title, sizeBytes: dirSize(id), body }, also);
  } catch (error) {
    dir.delete();
    throw error;
  }
  saved?.();
  enqueue(id).catch((err) => console.warn('Could not queue it for AI', err));
  return item;
}

/**
 * `by`: 'me' only for a note typed here, 'shared' for a text another app sent, whose "I" is somebody else. Saved in the same write as the
 * note; left out (an import), or when Nexus could not open, nobody knows, and it asks before it learns anything from the note.
 * `written`: the day the words are from, when that is known.
 */
export async function addNote(text: string, by: 'me' | 'shared' | null, written: number | null = null): Promise<Item> {
  const kn = by && (await openKnowledge().catch((err) => void console.warn('Who wrote the note is not kept', err)));
  return addItem(
    'note',
    noteTitle(text),
    (id) => {
      itemFile(id, 'note.md').write(text);
      if (written !== null) setWritten(id, written);
    },
    text,
    undefined,
    undefined,
    kn && by ? (tx, id) => kn.setNoteAuthor(id, by, tx) : undefined,
  );
}

/** A thought typed just now: a deadline in it ("by Friday") becomes its due date. Shared and imported text is older than today, so it never does. */
export async function captureNote(text: string): Promise<Item> {
  const item = await addNote(text, 'me', Date.now());
  await followDeadline(item.id, '', text, true);
  return item;
}

async function followDeadline(itemId: string, before: string, after: string, dayKnown: boolean): Promise<void> {
  try {
    const lib = await openLibrary();
    const due = dueAfterEdit(before, after, { due: await lib.getDue(itemId), byWords: await lib.dueByWords(itemId), now: Date.now(), dayKnown });
    if (due === undefined) return;
    await lib.setDue(itemId, due, true);
    await refreshTodayShare();
  } catch (err) {
    console.warn('Could not set the due date', err); // the note itself is saved
  }
}

export const addRecording = (uri: string) =>
  addItem(
    'audio',
    captureTitle('audio', new Date()),
    (id) => {
      new File(uri).copy(itemFile(id, 'audio.m4a'));
      setWritten(id, Date.now());
    },
    undefined,
    () => new File(uri).delete(), // the recorder's file is the only copy until the row exists
  );

const WHOLE_MS = 7 * 24 * 3_600_000; // past any meeting's end, so the cut copies all of it without asking ADTS for its length

/** The meeting's ADTS recording becomes a normal voice note's `audio.m4a` (same samples, MPEG-4 box), so playing, seeking and transcribing work unchanged. */
export const addMeeting = (recordingUri: string, id: string, startedAt: Date) =>
  addItem(
    'audio',
    captureTitle('meeting', startedAt),
    async (itemId) => {
      if (!AudioChunks) throw new Error('Meeting recording works on Android only.');
      const file = itemFile(itemId, 'audio.m4a');
      await AudioChunks.cut(recordingUri, 0, WHOLE_MS, file.uri);
      setWritten(itemId, startedAt.getTime() + (await AudioChunks.durationMs(file.uri).catch(() => 0))); // it may be saved days after it was recorded
    },
    undefined,
    undefined,
    id,
  );

export const addPhoto = (uri: string) =>
  addItem('image', captureTitle('image', new Date()), (id) => new File(uri).copy(itemFile(id, 'image.jpg')));

export const addSharedAudio = (src: File, ext: AudioExt, title: string) =>
  addItem('audio', title, (id) => {
    src.move(itemFile(id, `audio.${ext}`));
    setWritten(id, null);
  });

// Decoded and written again as an upright JPEG, so every image item's image.jpg is a JPEG whatever was shared.
export const addSharedPhoto = (src: File, title: string) =>
  addItem('image', title, async (id) => {
    await PdfScan.importImage(src.uri, itemFile(id, 'image.jpg').uri);
  });

export async function saveNote(item: Item, text: string): Promise<void> {
  // Nothing is waited for before the write, or a box ticked meanwhile would be written over (saveTick).
  const file = itemFile(item.id, 'note.md');
  const before = file.exists ? file.textSync() : '';
  file.write(text);
  const lib = await openLibrary();
  await lib.setBody(item.id, text);
  await lib.updateItem(item.id, { title: noteTitle(text), sizeBytes: dirSize(item.id) });
  const written = writtenAt(item);
  const today = written !== null && sameDay(written, Date.now());
  if (written !== null && !today) setWritten(item.id, null); // words of two days in one note: "tomorrow" could count from either
  await followDeadline(item.id, before, text, today);
}

/** A box ticked or cleared: the text alone changes, so the note keeps its title, its place in the list and its due date. */
export async function saveTick(itemId: string, text: string): Promise<void> {
  itemFile(itemId, 'note.md').write(text);
  await (await openLibrary()).setBody(itemId, text);
}
