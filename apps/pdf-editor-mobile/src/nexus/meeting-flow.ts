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
  /** Asks for the microphone (and notifications); false when the owner said no. */
  allowed(): Promise<boolean>;
  itemSaved(id: string): Promise<boolean>;
  /** Files first, row second (capture.ts): `saved` runs only after the row exists. */
  addMeeting(id: string, startedAt: Date, saved: () => void): Promise<Item>;
  newId(): string;
  now(): number;
}

/** The meeting's states and steps (meeting.ts). Nothing is saved without the owner, and one recording makes at most one item. */
export function meetingFlow<Item>(p: MeetingPorts<Item>) {
  let starting = false; // until the recorder runs, a session with no sound is not a leftover to clean up
  let begun = false; // a start is on its way: a second one (a double tap) must not clear the folder the first is recording into
  let saving: Promise<Item> | null = null;

  const readSession = async (): Promise<MeetingSession | null> => {
    const text = await p.readSession();
    return text === null ? null : parseSession(text);
  };

  async function current(): Promise<MeetingState> {
    if (starting) return 'recording';
    const session = await readSession();
    const itemSaved = session?.itemId ? await p.itemSaved(session.itemId) : false;
    const state = meetingState({ recording: p.recording(), session, audioBytes: p.audioBytes(), itemSaved });
    if (state !== 'saved' && state !== 'empty') return state;
    p.discard();
    return 'none';
  }

  async function start(): Promise<void> {
    if (begun) throw new Error('The meeting is already starting.');
    begun = true;
    try {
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
    const item = await p.addMeeting(id, new Date(session.startedAt), () => {});
    // Only the folder that still holds this meeting: a meeting started since (from another screen) keeps its own.
    // A failed read leaves the folder; the next check finds the item saved and clears it then.
    if ((await readSession().catch(() => null))?.itemId === id) p.discard();
    return item;
  }

  return {
    current,
    start,
    save(): Promise<Item> {
      saving ??= save().finally(() => {
        saving = null;
      });
      return saving;
    },
    discard: () => p.discard(),
  };
}
