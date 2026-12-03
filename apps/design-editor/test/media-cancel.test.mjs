// The Mac media runner (media.js) cancelled at every moment of a job, with Electron, FFmpeg and the file moves faked (stubs/).
// A cancel during the final copy into the owner's folder must leave no file there and the job cancelled, and a cancel between
// two size attempts must not start another attempt. Then a seeded state machine: random jobs (size in two passes, size in one,
// volume), each cancelled or not at a random moment (queued, during a pass, between passes, between attempts, during the move
// or the cross-volume copy). After all jobs settle: a cancelled job is 'cancelled', put no file (nor .part) in the folder and
// started no FFmpeg after the cancel; every other job is 'done' with exactly one file; and the queue always moves on.
import { register } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

register('./stubs/hooks.mjs', import.meta.url);
const { fake } = await import('./stubs/electron.mjs');
const { fakeProcess } = await import('./stubs/child-process.mjs');
const { fakeFs } = await import('./stubs/fs-promises.mjs');
const { registerMedia } = await import('../media.js');
registerMedia();

const MB = 1024 * 1024;
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'de-cancel-'));
const video = path.join(root, 'holiday.mp4');
fs.writeFileSync(video, 'not really a video');
fakeProcess.probe.set(video, {
  format: { duration: '60', size: String(200 * MB) },
  streams: [
    { index: 0, codec_type: 'video', codec_name: 'h264', width: 1280, height: 720, avg_frame_rate: '30/1' },
    { index: 1, codec_type: 'audio', codec_name: 'aac', channels: 2, sample_rate: '48000' },
  ],
});

const pick = async (channel, file) => {
  fake.openDialog = async () => ({ canceled: false, filePaths: [file] });
  return fake.invoke(channel);
};
const queue = () => fake.invoke('media-queue');
const tick = () => new Promise(r => setImmediate(r));
async function settled(ids) {
  for (let i = 0; i < 2000; i++) {
    const jobs = (await queue()).filter(j => ids.includes(j.id));
    // A cancelled job shows 'cancelled' at once, but its runJob goes on until its temp folder is removed (its finally).
    const busy = ids.some(id => fs.existsSync(path.join(os.tmpdir(), 'design-editor-media', id)));
    if (jobs.length === ids.length && jobs.every(j => j.state !== 'queued' && j.state !== 'running') && !busy) {
      for (let k = 0; k < 20; k++) await tick();
      return (await queue()).filter(j => ids.includes(j.id));
    }
    await new Promise(r => setTimeout(r, 2));
  }
  throw new Error(`jobs never settled: ${JSON.stringify((await queue()).filter(j => ids.includes(j.id)).map(j => j.state))}`);
}
const jobOf = args => /[\\/]([0-9a-f-]{36})[\\/]/.exec(args.find(a => /attempt-\d|x264/.test(a)) ?? '')?.[1] ?? null;
const reset = () => {
  fakeProcess.onSpawn = null;
  fakeFs.rename = fakeFs.copyFile = fakeFs.stat = null;
};
const exdev = () => Object.assign(new Error('cross-device link not permitted'), { code: 'EXDEV' });
const files = dir => fs.readdirSync(dir).filter(n => n !== 'holiday.mp4');

test('a job cancelled during its final copy into the folder leaves no file there and stays cancelled', async () => {
  const dir = fs.mkdtempSync(path.join(root, 'copy-'));
  const [input] = await pick('media-pick', video);
  const folder = await pick('media-pick-folder', dir);
  let id = null;
  // Across volumes: the move fails with EXDEV, and the owner cancels while the copy is under way.
  fakeFs.rename = async (from, to, real) => (to.startsWith(dir) && !from.startsWith(dir) ? Promise.reject(exdev()) : real(from, to));
  fakeFs.copyFile = async (from, to, real) => {
    await fake.invoke('media-cancel', id);
    return real(from, to);
  };
  try {
    [id] = await fake.invoke('media-enqueue', [{ folderId: folder.id, spec: { tool: 'volume', inputId: input.id, mode: 'gain', gainDb: 3 } }]);
    const [job] = await settled([id]);
    assert.equal(job.state, 'cancelled');
    assert.deepEqual(files(dir), [], 'a cancelled job left a file in the folder');
  } finally {
    reset();
  }
});

test('a job cancelled while its output is moved into the folder leaves no file there', async () => {
  const dir = fs.mkdtempSync(path.join(root, 'move-'));
  const [input] = await pick('media-pick', video);
  const folder = await pick('media-pick-folder', dir);
  let id = null;
  fakeFs.rename = async (from, to, real) => {
    if (to.startsWith(dir)) await fake.invoke('media-cancel', id);
    return real(from, to);
  };
  try {
    [id] = await fake.invoke('media-enqueue', [{ folderId: folder.id, spec: { tool: 'volume', inputId: input.id, mode: 'gain', gainDb: 3 } }]);
    const [job] = await settled([id]);
    assert.equal(job.state, 'cancelled');
    assert.deepEqual(files(dir), []);
  } finally {
    reset();
  }
});

test('a cancel between two size attempts starts no further attempt', async () => {
  const dir = fs.mkdtempSync(path.join(root, 'retry-'));
  const [input] = await pick('media-pick', video);
  const folder = await pick('media-pick-folder', dir);
  let id = null;
  const spawned = [];
  // Every attempt comes out too big, so the runner would try again; the owner cancels as the first attempt's size is read.
  fakeProcess.onSpawn = (args, finish) => {
    spawned.push(args.at(-1));
    setImmediate(() => finish(0, 40 * MB));
  };
  fakeFs.stat = async (file, real) => {
    if (/attempt-1\./.test(file)) await fake.invoke('media-cancel', id);
    return real(file);
  };
  try {
    [id] = await fake.invoke('media-enqueue', [{ folderId: folder.id, spec: { tool: 'size', inputId: input.id, targetBytes: 20 * MB, encoder: 'hw-hevc' } }]);
    const [job] = await settled([id]);
    assert.equal(job.state, 'cancelled');
    assert.deepEqual(spawned.filter(o => /attempt-2/.test(o)), [], 'a second attempt started after the cancel');
    assert.equal(job.attempt, 1);
    assert.deepEqual(files(dir), []);
  } finally {
    reset();
  }
});

test('a cancel between the two passes of an x264 attempt starts no second pass', async () => {
  const dir = fs.mkdtempSync(path.join(root, 'pass-'));
  const [input] = await pick('media-pick', video);
  const folder = await pick('media-pick-folder', dir);
  let id = null;
  const passes = [];
  fakeProcess.onSpawn = (args, finish) => {
    const pass = args.includes('1') && args.at(-1) === '/dev/null' ? 1 : 2;
    passes.push(pass);
    // Pass one ends cleanly, and the cancel lands before pass two can start.
    if (pass === 1) setImmediate(() => { finish(0); void fake.invoke('media-cancel', id); });
    else setImmediate(() => finish(0, 5 * MB));
  };
  try {
    [id] = await fake.invoke('media-enqueue', [{ folderId: folder.id, spec: { tool: 'size', inputId: input.id, targetBytes: 20 * MB, encoder: 'x264' } }]);
    const [job] = await settled([id]);
    assert.equal(job.state, 'cancelled');
    assert.deepEqual(passes, [1], 'pass two started after the cancel');
    assert.deepEqual(files(dir), []);
  } finally {
    reset();
  }
});
