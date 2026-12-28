import type { Item } from '@apps-hub/library-core';
import { AudioChunks, type MeetingStatus } from 'audio-chunks';
import { AudioModule } from 'expo-audio';
import { Directory, File, Paths } from 'expo-file-system';
import { PermissionsAndroid } from 'react-native';

import { newId } from '../library/ids';
import { openLibrary } from '../library/open-library';

import { addMeeting } from './capture';
import { meetingFlow } from './meeting-flow';
import type { MeetingState } from './meeting-session';

// One meeting at a time, outside library/ so the start-up sweep never touches it; documents, not cache, so Android keeps it.
const dir = () => new Directory(Paths.document, 'meeting');
const sessionFile = () => new File(dir(), 'session.json');
const recording = () => new File(dir(), 'recording.aac');

export const meetingSupported = AudioChunks !== null;

const flow = meetingFlow<Item>({
  readSession: async () => (sessionFile().exists ? await sessionFile().text() : null),
  writeSession: (text) => sessionFile().write(text),
  audioBytes: () => (recording().exists ? recording().size : 0),
  discard: () => discardMeeting(),
  prepare: () => dir().create({ intermediates: true }),
  recording: () => AudioChunks?.meetingStatus().recording ?? false,
  startRecorder: async () => {
    if (!AudioChunks) throw new Error('Meeting recording works on Android only.');
    await AudioChunks.startMeeting(recording().uri);
  },
  stopRecorder: async () => {
    await AudioChunks?.stopMeeting();
  },
  allowed: async () => {
    if (!(await AudioModule.requestRecordingPermissionsAsync()).granted) return false;
    await PermissionsAndroid.request('android.permission.POST_NOTIFICATIONS');
    return true;
  },
  itemSaved: async (id) => (await (await openLibrary()).allIds()).has(id),
  addMeeting: (id, startedAt) => addMeeting(recording().uri, id, startedAt),
  newId,
  now: Date.now,
});

export const meetingStatus = (): MeetingStatus | null => AudioChunks?.meetingStatus() ?? null;

function discardMeeting(): void {
  if (dir().exists) dir().delete();
}

export async function currentMeeting(): Promise<MeetingState> {
  if (!AudioChunks) return 'none';
  return flow.current();
}

export async function startMeeting(): Promise<void> {
  if (!AudioChunks) throw new Error('Meeting recording works on Android only.');
  return flow.start();
}

export async function stopMeeting(): Promise<MeetingStatus> {
  if (!AudioChunks) throw new Error('Meeting recording works on Android only.');
  return AudioChunks.stopMeeting();
}

export function saveMeeting(): Promise<Item> {
  return flow.save();
}

export const deleteMeeting = (): Promise<void> => flow.remove();
