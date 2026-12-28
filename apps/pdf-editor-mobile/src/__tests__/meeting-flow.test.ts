import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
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
    stopRecorder: async () => {
      recorder = false;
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

function recordingPhone() {
  const log: string[] = [];
  const phone = { folder: false, recorder: false, items: 0, deleteFails: false };
  let session: string | null = null;
  let hold: Promise<void> | null = null;
  const flow = meetingFlow<string>({
    readSession: async () => (phone.folder ? session : null),
    writeSession: (text) => {
      session = text;
    },
    audioBytes: () => (phone.folder ? 500 : 0),
    discard: () => {
      if (phone.deleteFails) throw new Error("failed to delete 'file:///data/user/0/x'");
      log.push(phone.recorder ? 'deleted under the recorder' : 'deleted');
      phone.folder = false;
    },
    prepare: () => {
      phone.folder = true;
    },
    recording: () => phone.recorder,
    startRecorder: async () => {
      await hold;
      phone.recorder = true;
    },
    stopRecorder: async () => {
      log.push('stopped');
      phone.recorder = false;
    },
    allowed: async () => true,
    itemSaved: async () => false,
    addMeeting: async () => {
      await hold;
      phone.items++;
      return 'item';
    },
    newId: () => 'm000000000000001',
    now: () => 1,
  });
  return { flow, phone, log, wait: (p: Promise<void> | null) => (hold = p) };
}

test('Delete recording stops the recorder first, then removes the file, and makes no item', async () => {
  const { flow, phone, log } = recordingPhone();
  await flow.start();
  log.length = 0;
  assert.equal(await flow.current(), 'recording');
  await flow.remove();
  assert.deepEqual(log, ['stopped', 'deleted']);
  assert.deepEqual([phone.folder, phone.recorder, phone.items], [false, false, 0]);
  assert.equal(await flow.current(), 'none', 'nothing is offered to save afterwards');
});

test('a delete that fails says the recording is still there, saves nothing and offers it again', async () => {
  const { flow, phone } = recordingPhone();
  await flow.start();
  phone.deleteFails = true;
  await assert.rejects(flow.remove(), (e: Error) => /still on this phone/.test(e.message) && /try/i.test(e.message) && !/file:|failed to/.test(e.message));
  assert.equal(phone.items, 0);
  assert.equal(await flow.current(), 'unsaved', 'Save and Delete are offered');
  phone.deleteFails = false;
  await flow.remove();
  assert.equal(await flow.current(), 'none');
});

test('Delete recording waits its turn: not while the recorder starts, not while the meeting is being saved', async () => {
  const { flow, phone, wait } = recordingPhone();
  let go = () => {};
  wait(new Promise((r) => (go = r)));
  const starting = flow.start();
  await new Promise((r) => setImmediate(r));
  await assert.rejects(flow.remove(), /still starting/);
  go();
  await starting;
  assert.ok(phone.recorder, 'the recording that was starting goes on');

  wait(new Promise((r) => (go = r)));
  phone.recorder = false;
  const saving = flow.save();
  await assert.rejects(flow.remove(), /being saved/);
  go();
  await saving;
  assert.equal(phone.items, 1);
});

test('a new meeting waits for the last one to be saved, so the save never touches the new recording', async () => {
  const { flow, phone, wait } = recordingPhone();
  await flow.start();
  phone.recorder = false;
  let go = () => {};
  wait(new Promise((r) => (go = r)));
  const saving = flow.save();
  const starting = flow.start();
  await new Promise((r) => setImmediate(r));
  assert.equal(phone.recorder, false, 'not recording yet');
  await assert.rejects(flow.save(), /starting/);
  go();
  await saving;
  await starting;
  assert.deepEqual([phone.items, phone.recorder], [1, true]);
});

// A phone whose session reads and recorder start can be held, to put a check of the state in the middle of a new recording.
function heldPhone(first: { session: string | null; saved: boolean }) {
  const phone = { session: first.session, folder: first.session !== null, audio: 0, recorder: false, discards: 0 };
  const held: { read: Promise<void> | null; recorder: Promise<void> | null; saved: Promise<void> | null } = { read: null, recorder: null, saved: null };
  const take = async (what: keyof typeof held) => {
    const wait = held[what];
    held[what] = null; // only the first caller waits
    await wait;
  };
  const flow = meetingFlow<string>({
    readSession: async () => {
      await take('read');
      return phone.folder ? phone.session : null;
    },
    writeSession: (text) => {
      phone.session = text;
    },
    audioBytes: () => (phone.folder ? phone.audio : 0),
    discard: () => {
      phone.discards++;
      phone.folder = false;
      phone.audio = 0;
    },
    prepare: () => {
      phone.folder = true;
    },
    recording: () => phone.recorder,
    startRecorder: async () => {
      await take('recorder');
      phone.recorder = true;
    },
    stopRecorder: async () => {
      phone.recorder = false;
    },
    allowed: async () => true,
    itemSaved: async () => {
      await take('saved');
      return first.saved;
    },
    addMeeting: async () => 'item',
    newId: () => 'm000000000000002',
    now: () => 2,
  });
  const hold = (what: keyof typeof held) => {
    let go = () => {};
    held[what] = new Promise((r) => (go = r));
    return go;
  };
  return { flow, phone, hold };
}
const settle = () => new Promise((r) => setImmediate(r));

test('a state check that began with the last, saved meeting never clears a meeting recorded meanwhile', async () => {
  const { flow, phone, hold } = heldPhone({ session: JSON.stringify({ v: 1, startedAt: 1, itemId: 'm000000000000001' }), saved: true });
  const go = hold('saved');
  const check = flow.current(); // the Stream tab, reading about the saved one
  await settle();
  await flow.start(); // clears the saved one and records
  phone.audio = 900;
  phone.recorder = false; // a call took the microphone and Android stopped it
  const before = phone.discards;
  go();
  assert.equal(await check, 'unsaved', 'the new meeting is offered');
  assert.deepEqual([phone.discards, phone.audio], [before, 900]);
});

test('a state check that lands while the recorder is starting leaves its folder alone', async () => {
  const { flow, phone, hold } = heldPhone({ session: null, saved: false });
  const read = hold('read');
  const check = flow.current();
  const recorder = hold('recorder');
  const starting = flow.start();
  await settle();
  const before = phone.discards;
  read(); // reads the new session: no sound yet and the recorder not on, as an empty leftover would look
  assert.equal(await check, 'recording');
  assert.equal(phone.discards, before);
  recorder();
  await starting;
  assert.deepEqual([phone.folder, phone.recorder], [true, true]);
});

test('the Meeting page offers Delete recording while recording, asks first, and says when it failed', () => {
  const page = readFileSync(path.join(import.meta.dirname, '../../app/meeting.tsx'), 'utf8');
  const recording = page.slice(page.indexOf("{state === 'recording' ?"), page.indexOf("{state === 'none' ?"));
  assert.match(recording, /label="Delete recording"[^>]*onPress=\{remove\}/);
  assert.match(page, /const remove = \(\) =>\s*confirmAction\(/);
  assert.match(page, /Alert\.alert\('Could not delete the recording'/);
  assert.match(readFileSync(path.join(import.meta.dirname, '../nexus/unsaved-meeting.tsx'), 'utf8'), /Alert\.alert\('Could not delete the recording'/);
});
