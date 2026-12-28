import assert from 'node:assert/strict';
import { test } from 'node:test';

import { meetingFlow, type MeetingPorts } from '../nexus/meeting-flow.ts';
import type { MeetingState } from '../nexus/meeting-session.ts';

// Seeded state-machine test of a meeting: start, sound, a call taking the mic, stop (which saves), the "Save the meeting
// you were recording?" offer with Save and Delete, Delete while recording, a kill of the app at any await (mid-start, mid-save), and the home tab
// checking the state at the same time. After every step: nothing is saved without the owner, one recording makes at most
// one item, and sound the owner did not delete is never lost. A session read may also fail just after a row was saved: the
// save that made the row must still resolve (the next check clears the folder).

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

class Killed extends Error {}
class ReadFailed extends Error {}

interface Item { id: string; epoch: number; bytes: number }

function world(seed: number) {
  const rnd = mulberry32(seed);
  const int = (n: number) => Math.floor(rnd() * n);
  const trace: string[] = [];
  const fail = (what: string): never => assert.fail(`seed ${seed}: ${what}\n  ${trace.slice(-15).join('\n  ')}`);

  let gen = 0; // the app's process; a kill starts a new one, and the old one's awaits never come back
  let session: string | null = null;
  let folder = false;
  let audio = 0;
  let audioEpoch: number | null = null; // which recording the file holds
  let recorder = false;
  let epoch = 0;
  let ids = 0;
  const recorded = new Map<number, number>(); // bytes each recording made
  const deleted = new Set<number>(); // recordings the owner deleted
  const items = new Map<string, Item>();
  let saveTaps = 0;
  let rowJustSaved: string | null = null; // the next session read naming this item may fail

  const pause = async (g: number) => {
    const n = int(3);
    for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r));
    if (g !== gen) throw new Killed('killed');
  };

  const discard = () => {
    folder = false;
    session = null;
    audio = 0;
    audioEpoch = null;
  };

  const ports = (g: number): MeetingPorts<Item> => ({
    readSession: async () => {
      await pause(g);
      if (rowJustSaved !== null && folder && session?.includes(rowJustSaved)) {
        rowJustSaved = null;
        if (int(2) === 0) {
          trace.push('session read fails');
          throw new ReadFailed('The session file could not be read.');
        }
      }
      return folder ? session : null;
    },
    writeSession: (text) => {
      if (g !== gen) throw new Killed('killed');
      if (!folder) throw new Error('The meeting folder is gone.');
      session = text;
    },
    audioBytes: () => (folder ? audio : 0),
    discard: () => {
      if (g !== gen) throw new Killed('killed');
      trace.push(`discard (recording ${audioEpoch})`);
      discard();
    },
    prepare: () => {
      folder = true;
    },
    recording: () => recorder,
    startRecorder: async () => {
      await pause(g);
      if (recorder) throw new Error('A meeting is already recording.'); // as AudioChunksModule.startMeeting
      if (int(10) === 0) throw new Error('The microphone is busy.');
      recorder = true;
      epoch++;
      audioEpoch = epoch;
      audio = 0;
      recorded.set(epoch, 0);
      trace.push(`recorder on (recording ${epoch})`);
    },
    stopRecorder: async () => {
      await pause(g);
      recorder = false;
      trace.push('recorder off');
      await pause(g);
    },
    allowed: async () => int(12) !== 0,
    itemSaved: async (id) => {
      await pause(g);
      return items.has(id);
    },
    addMeeting: async (id, _startedAt) => {
      await pause(g);
      if (!folder || audio === 0) throw new Error('There is no recording to save.');
      const copy = { id, epoch: audioEpoch!, bytes: audio };
      await pause(g); // the cut
      if (items.has(id)) throw new Error(`Item ${id} already exists.`);
      items.set(id, copy); // the row
      trace.push(`row ${id} for recording ${copy.epoch}`);
      rowJustSaved = id;
      await pause(g); // after the commit
      return copy;
    },
    newId: () => `m${(++ids).toString(36).padStart(15, '0')}`,
    now: () => 1_000_000 + ids,
  });

  let flow = meetingFlow(ports(gen));
  let pending: Promise<unknown>[] = [];
  let lastState: MeetingState | null = null;

  const run = (name: string, p: () => Promise<unknown>, wait: boolean) => {
    trace.push(name);
    const done = p().catch((err: unknown) => {
      if (name.includes('save') && err instanceof ReadFailed) fail(`a save whose row exists failed: ${err.message}`);
      if (!(err instanceof Killed) && !(err instanceof Error)) throw err;
    });
    if (wait) return done;
    pending.push(done);
    return Promise.resolve();
  };

  const check = () => {
    const epochs = [...items.values()].map((i) => i.epoch);
    if (new Set(epochs).size !== epochs.length) fail(`one recording made two items: ${JSON.stringify([...items.values()])}`);
    if (items.size > saveTaps) fail(`${items.size} items from ${saveTaps} save taps`);
    for (const [e, bytes] of recorded) {
      if (bytes === 0 || deleted.has(e)) continue;
      const kept = [...items.values()].some((i) => i.epoch === e && i.bytes >= bytes) || (folder && audioEpoch === e && audio >= bytes);
      if (!kept) fail(`recording ${e} (${bytes} bytes) was lost; folder=${folder} holds ${audioEpoch}`);
    }
  };

  const ownerDeletes = async (name: string) => {
    const gone = audioEpoch;
    const before = items.size;
    if (gone !== null) deleted.add(gone);
    lastState = null;
    trace.push(name);
    await flow.remove();
    if (recorder || folder || items.size !== before) fail(`after "${name}": recorder ${recorder}, folder ${folder}, ${items.size - before} new items`);
  };

  const step = async () => {
    const wait = int(3) !== 0;
    switch (int(12)) {
      case 0:
      case 1:
        if (recorder && folder) {
          audio += 1 + int(1000);
          recorded.set(audioEpoch!, audio);
        }
        break;
      case 2: // the home tab or the meeting screen opening
        await run('current', async () => {
          lastState = await flow.current();
          trace.push(`state ${lastState}`);
          if (lastState === 'unsaved' && (recorder || audio === 0)) fail('offered a meeting that is still recording or has no sound');
        }, wait);
        break;
      case 3:
        await run('start', () => flow.start(), wait);
        break;
      case 4: // Stop on the meeting screen: stop, then save (the owner's Stop is the save)
        if (recorder) {
          recorder = false;
          saveTaps++;
          await run('stop and save', () => flow.save(), wait);
        }
        break;
      case 5: // stopped without the owner: a call, the system, the notification's Stop
        recorder = false;
        break;
      case 6: // Save on the offer
        if (lastState === 'unsaved' && !recorder) {
          saveTaps++;
          await run('save', () => flow.save(), wait);
        }
        break;
      case 7: // Delete on the offer, after the confirmation
        if (lastState === 'unsaved' && !recorder && pending.length === 0) {
          await ownerDeletes('delete');
        }
        break;
      case 11: // Delete recording on the meeting screen, after the confirmation
        if (lastState === 'recording' && recorder && pending.length === 0) await ownerDeletes('delete recording');
        break;
      case 8: // killed: the recorder stops with what it wrote, the app starts again
        if (int(2) === 0) {
          trace.push('kill');
          gen++;
          recorder = false;
          flow = meetingFlow(ports(gen));
          lastState = null;
        }
        break;
      default:
        await Promise.all(pending);
        pending = [];
        check();
    }
  };

  return {
    async play(steps: number) {
      for (let i = 0; i < steps; i++) {
        await step();
        check();
      }
      await Promise.all(pending);
      check();
    },
  };
}

test('a meeting is never lost, never saved twice and never saved without the owner', async () => {
  for (let seed = 1; seed <= 400; seed++) await world(seed).play(120);
});
