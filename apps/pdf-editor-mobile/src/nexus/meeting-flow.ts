import { meetingState, parseSession, sessionText, type MeetingSession, type MeetingState } from './meeting-session.ts';

/** What the meeting flow needs from the phone; meeting.ts gives the real ones, tests give fakes. */
export interface MeetingPorts<Item> {
  /** session.json beside the recording: its text, or null when there is none. */
  readSession(): Promise<string | null>;
  writeSession(text: string): void;
  /** Size of recording.aac, 0 when there is none. */
  audioBytes(): number;
  /** Removes the meeting folder (session and recording). */
  discard(): void;
  /** Makes the meeting folder. */
  prepare(): void;
  recording(): boolean;
  startRecorder(): Promise<void>;
  /** Stops the recorder and its service with the notification; does nothing when none is running. */
  stopRecorder(): Promise<void>;
  /** Asks for the microphone (and notifications); false when the owner said no. */
  allowed(): Promise<boolean>;
  itemSaved(id: string): Promise<boolean>;
  /** Files first, row second (capture.ts). */
  addMeeting(id: string, startedAt: Date): Promise<Item>;
  newId(): string;
  now(): number;
}

/** The meeting's states and steps (meeting.ts). Nothing is saved without the owner, and one recording makes at most one item. */
export function meetingFlow<Item>(p: MeetingPorts<Item>) {
  let starting = false; // until the recorder runs, a session with no sound is not a leftover to clean up
  let begun = false; // a start is on its way: a second one (a double tap) must not clear the folder the first is recording into
  let saving: Promise<Item> | null = null;

  const parse = (text: string | null) => (text === null ? null : parseSession(text));
  const readSession = async (): Promise<MeetingSession | null> => parse(await p.readSession());

  async function current(): Promise<MeetingState> {
    if (starting) return 'recording';
    const text = await p.readSession();
    const session = parse(text);
    const itemSaved = session?.itemId ? await p.itemSaved(session.itemId) : false;
    // Read again as the last wait: a meeting started or saved meanwhile changes what is here, and must not be cleared as the old one.
    if ((await p.readSession()) !== text) return current();
    if (starting) return 'recording';
    const state = meetingState({ recording: p.recording(), session, audioBytes: p.audioBytes(), itemSaved });
    if (state !== 'saved' && state !== 'empty') return state;
    p.discard();
    return 'none';
  }

  async function start(): Promise<void> {
    if (begun) throw new Error('The meeting is already starting.');
    begun = true;
    try {
      await saving?.catch(() => undefined); // a save still at work would put its session, and its copy, on the new recording
      if ((await current()) !== 'none') throw new Error('Save or delete the last meeting first.');
      if (!(await p.allowed())) throw new Error('Allow the microphone for Nexus in Android settings to record meetings.');
      starting = true;
      try {
        p.discard();
        p.prepare();
        p.writeSession(sessionText({ startedAt: p.now(), itemId: null }));
        await p.startRecorder();
      } catch (err) {
        p.discard();
        throw err;
      } finally {
        starting = false;
      }
    } finally {
      begun = false;
    }
  }

  async function save(): Promise<Item> {
    const session = { startedAt: p.now(), itemId: null, ...(await readSession()) };
    if (!session.itemId) {
      session.itemId = p.newId();
      p.writeSession(sessionText(session)); // before the row exists, so a kill mid-save cannot make a second copy
    }
    const id = session.itemId;
    const item = await p.addMeeting(id, new Date(session.startedAt));
    // Only the folder that still holds this meeting: a meeting started since (from another screen) keeps its own.
    // A failed read leaves the folder; the next check finds the item saved and clears it then.
    if ((await readSession().catch(() => null))?.itemId === id) p.discard();
    return item;
  }

  /** The owner's Delete: the recorder stops first, so nothing is written after the file is gone. Nothing is saved, whatever fails. */
  async function remove(): Promise<void> {
    if (begun) throw new Error('The meeting is still starting. Try again in a moment.');
    if (saving) throw new Error('The meeting is being saved. Delete it from the Library.');
    try {
      await p.stopRecorder();
      p.discard();
    } catch {
      throw new Error('The recording is still on this phone. It was not saved or sent. Try Delete again.');
    }
  }

  return {
    current,
    start,
    remove,
    async save(): Promise<Item> {
      if (begun) throw new Error('A new meeting is starting. Save the last one again in a moment.');
      saving ??= save().finally(() => {
        saving = null;
      });
      return saving;
    },
  };
}
