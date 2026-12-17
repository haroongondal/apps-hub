import assert from 'node:assert/strict';
import { test } from 'node:test';

import { meetingFlow } from '../nexus/meeting-flow.ts';

test('a double tap on Start records once and never clears the folder the first tap is recording into', async () => {
  let folder = 0;
  let recorder = false;
  const flow = meetingFlow<string>({
    readSession: async () => null,
    writeSession: () => {},
    audioBytes: () => 0,
    discard: () => {
      if (recorder) folder = 0; // the file the recorder writes into is deleted
    },
    prepare: () => {
      folder = 1;
    },
    recording: () => recorder,
    startRecorder: async () => {
      await new Promise((r) => setImmediate(r));
      if (recorder) throw new Error('A meeting is already recording.');
      recorder = true;
    },
    allowed: async () => {
      await new Promise((r) => setImmediate(r)); // the permission prompt
      return true;
    },
    itemSaved: async () => false,
    addMeeting: async () => 'item',
    newId: () => 'm000000000000001',
    now: () => 1,
  });
  const [a, b] = await Promise.allSettled([flow.start(), flow.start()]);
  assert.equal(a.status, 'fulfilled');
  assert.equal(b.status, 'rejected');
  assert.ok(recorder);
  assert.equal(folder, 1, 'the first recording keeps its folder');
});

