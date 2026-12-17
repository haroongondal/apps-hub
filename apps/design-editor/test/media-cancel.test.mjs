// The Mac media runner (media.js) cancelled at every moment of a job, with Electron, FFmpeg and the file moves faked (stubs/).
// A cancel during the final copy into the owner's folder must leave no file there and the job cancelled, and a cancel between
// two size attempts must not start another attempt. Then a seeded state machine: random jobs (size in two passes, size in one,
// volume), each cancelled or not at a random moment (queued, during a pass, between passes, between attempts, during the move
// or the cross-volume copy). After all jobs settle: a cancelled job is 'cancelled', put no file (nor .part) in the folder and
// started no FFmpeg after the cancel; every other job is 'done' with exactly one file; and the queue always moves on.
import { register } from 'node:module';
import test, { after } from 'node:test';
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
// Every output the jobs wrote (0.4 to 0.9 GB a run) and the fake userData folder go when the file ends (temp-cleanup.test.mjs).
after(() => {
  fs.rmSync(root, { recursive: true, force: true });
  fs.rmSync(fake.userData, { recursive: true, force: true });
});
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
// The job a child belongs to: its output (attempt-N) and its two-pass log both sit in the job's own temp folder.
const JOB_DIR = /[\\/]design-editor-media[\\/]([0-9a-f-]{36})[\\/]/;
const jobOf = args => args.map(a => JOB_DIR.exec(a)?.[1]).find(Boolean) ?? null;
const reset = () => {
  fakeProcess.onSpawn = fakeProcess.onMeasure = null;
  fakeFs.rename = fakeFs.copyFile = fakeFs.stat = fakeFs.mkdir = null;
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

// Mutation pass (Wave 22): the copy must stop at its .part. Removing the file afterwards is not enough, because for a moment
// the real name would be in the folder, where Finder, a sync client or another app can already pick it up.
test('a job cancelled during the cross-volume copy never gives the file its real name', async () => {
  const dir = fs.mkdtempSync(path.join(root, 'name-'));
  const [input] = await pick('media-pick', video);
  const folder = await pick('media-pick-folder', dir);
  let id = null;
  const named = [];
  fakeFs.rename = async (from, to, real) => {
    if (to.startsWith(dir) && !from.startsWith(dir)) throw exdev();
    if (to.startsWith(dir)) named.push(path.basename(to));
    return real(from, to);
  };
  fakeFs.copyFile = async (from, to, real) => {
    await fake.invoke('media-cancel', id);
    return real(from, to);
  };
  try {
    [id] = await fake.invoke('media-enqueue', [{ folderId: folder.id, spec: { tool: 'volume', inputId: input.id, mode: 'gain', gainDb: 3 } }]);
    const [job] = await settled([id]);
    assert.equal(job.state, 'cancelled');
    assert.deepEqual(named, [], 'the cancelled copy took its real name');
    assert.deepEqual(files(dir), []);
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

// Review of Wave 22: the loudness measure of a Normalize job is a whole-file decode. A cancel during it must stop it, or it
// runs on to the end of the file and the next job waits behind it.
test('a Normalize job cancelled while its loudness is measured stops the measure, and the next job runs', async () => {
  const dir = fs.mkdtempSync(path.join(root, 'measure-'));
  const [input] = await pick('media-pick', video);
  const folder = await pick('media-pick-folder', dir);
  let id = null;
  let stopped = false;
  // The measure never ends by itself (a long file); only FFmpeg's 'q' or a kill ends it.
  fakeProcess.onMeasure = () => { queueMicrotask(() => fake.invoke('media-cancel', id)); };
  const before = fakeProcess.measured.length;
  try {
    const ids = await fake.invoke('media-enqueue', [
      { folderId: folder.id, spec: { tool: 'volume', inputId: input.id, mode: 'normalize', gainDb: 0 } },
      { folderId: folder.id, spec: { tool: 'volume', inputId: input.id, mode: 'gain', gainDb: 3 } },
    ]);
    [id] = ids;
    const [first, second] = await settled(ids);
    stopped = fakeProcess.measured.length === before + 1;
    assert.equal(first.state, 'cancelled');
    assert.equal(second.state, 'done', 'the next job never ran: the cancelled measure was still running');
    assert.ok(stopped, 'one measure was started');
    assert.equal(files(dir).length, 1);
  } finally {
    reset();
  }
});

test('a Normalize job cancelled before its measure starts never starts it', async () => {
  const dir = fs.mkdtempSync(path.join(root, 'premeasure-'));
  const [input] = await pick('media-pick', video);
  const folder = await pick('media-pick-folder', dir);
  let id = null;
  // The cancel lands while the job's temp folder is made, after it started and before the measure.
  fakeFs.mkdir = async (p, opts, real) => {
    if (path.basename(path.dirname(p)) === 'design-editor-media') {
      id = path.basename(p);
      await fake.invoke('media-cancel', id);
    }
    return real(p, opts);
  };
  const before = fakeProcess.measured.length;
  try {
    const [queued] = await fake.invoke('media-enqueue', [{ folderId: folder.id, spec: { tool: 'volume', inputId: input.id, mode: 'normalize', gainDb: 0 } }]);
    const [job] = await settled([queued]);
    assert.equal(id, queued, 'the cancel landed while the job made its folder');
    assert.equal(job.state, 'cancelled');
    assert.equal(fakeProcess.measured.length, before, 'a measure started after the cancel');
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
    setImmediate(() => finish(0, 22 * MB));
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
    else setImmediate(() => finish(0, 15 * MB));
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

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const MOMENTS = ['none', 'none', 'queued', 'pass', 'between-passes', 'between-attempts', 'move', 'copy'];

async function play(seed) {
  const rnd = mulberry32(seed);
  const int = n => Math.floor(rnd() * n);
  const dir = fs.mkdtempSync(path.join(root, `sm-${seed}-`));
  const [input] = await pick('media-pick', video);
  const folder = await pick('media-pick-folder', dir);
  const crossVolume = int(2) === 0;
  const specs = Array.from({ length: 1 + int(3) }, () => [
    { tool: 'size', inputId: input.id, targetBytes: 20 * MB, encoder: 'x264' },
    { tool: 'size', inputId: input.id, targetBytes: 20 * MB, encoder: 'hw-hevc' },
    { tool: 'volume', inputId: input.id, mode: 'gain', gainDb: 2 },
  ][int(3)]);
  const plan = specs.map(spec => ({ spec, moment: MOMENTS[int(MOMENTS.length)], tooBig: int(4) }));
  const ids = [];
  const byId = new Map();
  const cancelAt = new Map();      // job id -> spawn count when the cancel landed
  const spawnsOf = new Map();      // job id -> spawns so far
  const cancel = id => {
    if (cancelAt.has(id)) return;
    cancelAt.set(id, spawnsOf.get(id) ?? 0);
    void fake.invoke('media-cancel', id);
  };
  const want = id => byId.get(id);
  fakeProcess.onSpawn = (args, finish) => {
    const id = jobOf(args);
    const p = want(id);
    const n = (spawnsOf.get(id) ?? 0) + 1;
    spawnsOf.set(id, n);
    if (p && cancelAt.has(id) && n > cancelAt.get(id)) p.lateSpawn = true;
    const out = args.at(-1);
    const attempt = Number(/attempt-(\d)/.exec(out)?.[1] ?? 0);
    // Near what the plan asked for (the runner learns its size correction from attempt one, so the fake must not drift it).
    const rate = flag => Number(args[args.indexOf(flag) + 1]) || 0;
    const planned = Math.round((rate('-b:v') + rate('-b:a')) * 60 / 8) || 15 * MB;
    const bytes = p && p.spec.tool === 'size' && attempt > 0 && attempt <= p.tooBig ? Math.max(Math.round(planned * 1.1), 21 * MB) : Math.round(planned * 0.95);
    if (p?.moment === 'pass' && !cancelAt.has(id)) {
      // The owner cancels while FFmpeg runs: the child ends only through the runner's 'q'.
      setImmediate(() => cancel(id));
      return;
    }
    setImmediate(() => {
      finish(0, bytes);
      if (p?.moment === 'between-passes' && out === '/dev/null') cancel(id);
    });
  };
  fakeFs.stat = async (file, real) => {
    const id = /([0-9a-f-]{36})[\\/]attempt-/.exec(file)?.[1];
    if (id && want(id)?.moment === 'between-attempts') cancel(id);
    return real(file);
  };
  fakeFs.rename = async (from, to, real) => {
    const id = /([0-9a-f-]{36})[\\/]attempt-/.exec(from)?.[1];
    if (id && to.startsWith(dir) && want(id)?.moment === 'move') cancel(id);
    if (crossVolume && to.startsWith(dir) && !from.startsWith(dir)) throw exdev();
    return real(from, to);
  };
  fakeFs.copyFile = async (from, to, real) => {
    const id = /([0-9a-f-]{36})[\\/]attempt-/.exec(from)?.[1];
    if (id && want(id)?.moment === 'copy') cancel(id);
    return real(from, to);
  };
  try {
    const made = await fake.invoke('media-enqueue', plan.map(p => ({ folderId: folder.id, spec: p.spec })));
    made.forEach((id, i) => { ids.push(id); byId.set(id, plan[i]); });
    for (const id of ids) if (want(id).moment === 'queued') cancel(id);
    const jobs = await settled(ids);
    const trace = `seed ${seed} (${crossVolume ? 'across volumes' : 'same volume'}): ${plan.map(p => `${p.spec.tool}/${p.spec.encoder ?? ''} ${p.moment} big×${p.tooBig}`).join(', ')}`;
    const outputs = files(dir);
    for (const job of jobs) {
      const p = want(job.id);
      const cancelled = cancelAt.has(job.id);
      // A moment the job never reached (a move on the same volume never copies) means no cancel was sent.
      if (cancelled) {
        assert.equal(job.state, 'cancelled', `${trace}: ${job.id.slice(0, 8)} ${p.moment} ended ${job.state}`);
        assert.ok(!p.lateSpawn, `${trace}: FFmpeg started for ${p.moment} after the cancel`);
      } else if (p.spec.tool === 'size' && p.tooBig >= 3) {
        assert.equal(job.state, 'failed', `${trace}: three attempts too big ended ${job.state}`);
      } else {
        assert.equal(job.state, 'done', `${trace}: ${job.state} ${job.error ?? ''}`);
        assert.equal(job.outputs.length, 1);
        assert.ok(outputs.includes(path.basename(job.outputs[0].ref)), `${trace}: the file is not in the folder`);
      }
    }
    const done = jobs.filter(j => j.state === 'done').length;
    assert.equal(outputs.length, done, `${trace}: files ${outputs.join(', ')} for ${done} done jobs`);
    assert.ok(!outputs.some(n => n.endsWith('.part')), `${trace}: a .part was left`);
    return jobs.map(j => j.state);
  } finally {
    reset();
  }
}

test('the media runner: 150 seeded queues cancelled at random moments', async () => {
  const seen = { cancelled: 0, done: 0, failed: 0 };
  for (let seed = 1; seed <= 150; seed++) for (const state of await play(seed)) seen[state]++;
  assert.ok(seen.cancelled > 50 && seen.done > 50 && seen.failed > 5, JSON.stringify(seen));
});
