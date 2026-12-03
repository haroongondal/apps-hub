import { app, BrowserWindow, dialog, ipcMain, powerSaveBlocker, protocol, shell } from 'electron';
import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import fs from 'node:fs/promises';
import { Readable } from 'node:stream';
import { promisify } from 'node:util';
import zlib from 'node:zlib';
import path from 'node:path';
import {
  DESTINATIONS, ffmpegArgs, ffprobeArgs, fromFfprobe, keyframeArgs, loudnormMeasureArgs, nextGifAttempt, nextRunnable, nextSizeAttempt, optimizeImage, outputName,
  parseKeyframe, parseLoudnorm, parseProgress, planAudio, planClip, planConvert, planFrame, planGif, planImage, planQuality, planReverse, planSize, planStabilize, planVolume, reduce, thumbArgs, validateSpec,
} from './vendor/media-core/index.ts';
import { webPreferences } from './windows.js';

// Electron cannot run a binary inside app.asar; the packager unpacks vendor/ffmpeg beside it.
const BIN = path.join(import.meta.dirname, 'vendor/ffmpeg').replace('app.asar', 'app.asar.unpacked');
const FFMPEG = path.join(BIN, 'ffmpeg');
const FFPROBE = path.join(BIN, 'ffprobe');
const INPUT_EXTENSIONS = ['mp4', 'm4v', 'mov', 'mkv', 'webm', 'mp3', 'm4a', 'aac', 'ogg', 'opus', 'wav', 'flac', 'ac3', 'eac3', 'mka'];
const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg'];
const deflateAsync = promisify(zlib.deflate);
// Level 9 with both strategies, keeping the smaller: filtered data often packs better with Z_FILTERED. Async, so the main process stays free.
const ZLIB = {
  inflate: (b, max) => zlib.inflateSync(b, { maxOutputLength: max }),
  deflate: async b => (await Promise.all([zlib.constants.Z_DEFAULT_STRATEGY, zlib.constants.Z_FILTERED]
    .map(strategy => deflateAsync(b, { level: 9, memLevel: 9, strategy })))).reduce((a, c) => (c.length < a.length ? c : a)),
};
const LABELS = { size: 'compressed', quality: 'compressed', clip: 'clip', convert: 'converted', frame: 'frame', volume: 'volume', reverse: 'reversed', stabilize: 'stabilized', image: 'lossless' };
const STATS_PATH = () => path.join(app.getPath('userData'), 'media-stats.json');

// The renderer only ever sends ids; the paths stay here (PRD AC-11).
const inputs = new Map();   // input id -> { path, info }
const folders = new Map();  // folder id -> path
const meta = new Map();     // job id -> { input, folder, inputName, label }
const children = new Map(); // job id -> ffmpeg child
const cancelled = new Set();
let queue = [];
let pumping = null;
let mediaWin = null;
let stats = null;
let quitting = false;

export function openMediaWindow() {
  if (mediaWin) {
    mediaWin.focus();
    return;
  }
  mediaWin = new BrowserWindow({
    width: 1120, height: 780, minWidth: 900, minHeight: 600, title: 'Media tools',
    webPreferences: webPreferences(),
  });
  mediaWin.webContents.on('will-navigate', e => e.preventDefault());
  mediaWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mediaWin.on('closed', () => { mediaWin = null; });
  mediaWin.loadFile('media.html');
}

// The player's scheme. Its privileges must be set before the app is ready, so registerMedia runs at startup.
const MEDIA_SCHEME = 'mediain';

// Serves a picked input by its id, with byte ranges so the player can seek. An unknown id gets a 404.
function serveInput(req) {
  const input = inputs.get(new URL(req.url).hostname);
  if (!input) return new Response('Not found', { status: 404 });
  const size = statSync(input.path).size;
  const [, from, to] = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') ?? '') ?? [];
  const ranged = from !== undefined || to !== undefined;
  const start = from ? Number(from) : to ? Math.max(0, size - Number(to)) : 0;
  const end = from && to ? Math.min(Number(to), size - 1) : size - 1;
  if (start > end) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}` } });
  const headers = { 'content-type': 'video/mp4', 'accept-ranges': 'bytes', 'content-length': String(end - start + 1) };
  if (ranged) headers['content-range'] = `bytes ${start}-${end}/${size}`;
  return new Response(Readable.toWeb(createReadStream(input.path, { start, end })), { status: ranged ? 206 : 200, headers });
}

export function registerMedia() {
  protocol.registerSchemesAsPrivileged([{ scheme: MEDIA_SCHEME, privileges: { standard: true, secure: true, stream: true } }]);
  app.whenReady().then(() => protocol.handle(MEDIA_SCHEME, serveInput));
  ipcMain.handle('media-status', () => ({ ready: existsSync(FFMPEG) && existsSync(FFPROBE), destinations: DESTINATIONS }));
  ipcMain.handle('media-pick', async () => {
    const r = await showOpen({ properties: ['openFile', 'multiSelections'], filters: [{ name: 'Video, audio and images', extensions: [...INPUT_EXTENSIONS, ...IMAGE_EXTENSIONS] }] });
    if (r.canceled) return [];
    const picked = [];
    for (const file of r.filePaths) {
      const info = IMAGE_EXTENSIONS.includes(path.extname(file).slice(1).toLowerCase())
        ? { id: randomUUID(), name: path.basename(file), bytes: statSync(file).size, durationS: 0, container: 'image', tracks: [] }
        : fromFfprobe(JSON.parse(await execText(FFPROBE, ffprobeArgs(file), file)), randomUUID(), path.basename(file));
      inputs.set(info.id, { path: file, info });
      picked.push(info);
    }
    return picked;
  });
  ipcMain.handle('media-pick-folder', async () => {
    const r = await showOpen({ properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled || !r.filePaths[0]) return null;
    const id = randomUUID();
    folders.set(id, r.filePaths[0]);
    return { id, name: path.basename(r.filePaths[0]) };
  });
  ipcMain.handle('media-plan', (_, spec) => planFor(spec));
  ipcMain.handle('media-enqueue', (_, items) => enqueue(items));
  ipcMain.handle('media-cancel', (_, id) => (id === 'all' ? cancelAll() : cancelJob(String(id))));
  ipcMain.handle('media-keyframe', async (_, { inputId, timeS }) => keyframeAt(requireInput(inputId).path, timeS));
  ipcMain.handle('media-thumbs', async (_, { inputId, timesS }) => {
    const input = requireInput(inputId);
    const frames = [];
    for (const t of timesS.slice(0, 20)) {
      const jpeg = await execBuffer(FFMPEG, thumbArgs(input.path, t), input.path);
      frames.push(`data:image/jpeg;base64,${jpeg.toString('base64')}`);
    }
    return frames;
  });
  ipcMain.handle('media-queue', () => queue);
  ipcMain.handle('media-reveal', (_, jobId) => shell.showItemInFolder(outputOf(jobId)));
  ipcMain.handle('media-open', (_, jobId) => shell.openPath(outputOf(jobId)));
  ipcMain.on('media-open-window', () => openMediaWindow());

  app.on('before-quit', e => {
    if (quitting || !queue.some(j => j.state === 'queued' || j.state === 'running')) return;
    e.preventDefault();
    const choice = showMessageSync({
      type: 'warning', message: 'A media job is running. Quit and stop it?', buttons: ['Quit', 'Keep running'], defaultId: 1, cancelId: 1,
    });
    if (choice !== 0) return;
    quitting = true;
    cancelAll();
    Promise.resolve(pumping).finally(() => app.quit());
  });
}

async function planFor(spec) {
  const input = inputs.get(spec?.inputId);
  if (!input) return { ok: false, reason: 'invalid', detail: 'The file changed since you picked it. Pick it again.' };
  const errors = validateSpec(spec, input.info, 'mac');
  if (errors.length) return { ok: false, reason: 'invalid', detail: errors.join(' ') };
  switch (spec.tool) {
    case 'size': return planSize(input.info, spec.targetBytes, spec.encoder, { correction: correctionFor(spec.encoder), maxFps: 30 });
    case 'quality': return planQuality(input.info, spec.preset);
    case 'clip': return planClip(input.info, spec.startS, spec.endS, await keyframeAt(input.path, spec.startS), spec.mode);
    case 'audio': return planAudio(input.info.tracks.find(t => t.index === spec.trackIndex));
    case 'gif': return planGif(input.info, spec);
    case 'convert': return planConvert(input.info, spec.target, { videoCodec: spec.videoCodec, muted: spec.muted === true });
    case 'frame': return planFrame(input.info, spec.timeS, spec.format);
    case 'volume': return planVolume(input.info, spec.mode, spec.gainDb);
    case 'reverse': return planReverse(input.info, spec.sound);
    case 'stabilize': return planStabilize(input.info, spec.level);
    case 'image': return planImage(input.info);
    default: return { ok: false, reason: 'invalid', detail: "This job type isn't supported yet." };
  }
}

async function enqueue(items) {
  if (!Array.isArray(items) || !items.length || items.length > 500) throw new Error('Pick a file and a tool first.');
  const planned = [];
  for (const item of items) {
    const folder = folders.get(item?.folderId);
    if (!folder) throw new Error('Pick an output folder first.');
    const plan = await planFor(item.spec);
    if (!plan.ok) throw new Error(refusalText(plan));
    planned.push({ input: inputs.get(item.spec.inputId), plan: plan.plan, folder });
  }
  const jobs = planned.map(({ input, plan, folder }) => {
    const job = { id: randomUUID(), inputId: input.info.id, inputName: input.info.name, plan, state: 'queued', progress: 0, attempt: 1, outputs: [] };
    meta.set(job.id, { input: input.path, folder, inputName: input.info.name, label: labelFor(plan, input.info) });
    return job;
  });
  dispatch({ type: 'enqueue', jobs });
  if (!pumping) pumping = pump().finally(() => { pumping = null; });
  return jobs.map(j => j.id);
}

async function pump() {
  const blocker = powerSaveBlocker.start('prevent-app-suspension');
  try {
    for (let job = nextRunnable(queue); job; job = nextRunnable(queue)) await runJob(job);
  } finally {
    powerSaveBlocker.stop(blocker);
  }
}

async function runJob(job) {
  const m = meta.get(job.id);
  const input = inputs.get(job.inputId);
  dispatch({ type: 'start', id: job.id, at: Date.now() });
  const tmp = path.join(app.getPath('temp'), 'design-editor-media', job.id);
  try {
    await fs.mkdir(tmp, { recursive: true });
    let plan = job.plan;
    if (plan.tool === 'volume' && plan.mode === 'normalize') plan = { ...plan, measured: await measureLoudness(job.id, input.path) };
    for (let attempt = 1; ; attempt++) {
      const out = path.join(tmp, `attempt-${attempt}.${extOf(plan)}`);
      await encode(job.id, plan, input, out, tmp);
      const bytes = (await fs.stat(out)).size;
      if (plan.tool === 'size' && plan.attempt === 1) await recordRatio(plan, bytes);
      const next = checkOutput(plan, bytes);
      if (!next.ok) throw new Error(refusalText(next));
      // A cancel that landed after FFmpeg ended (between attempts, or before the move) stops here: no retry, no file.
      if (cancelled.has(job.id)) throw new Error('Cancelled');
      if (next.plan === plan) {
        const output = await publish(job, out, m);
        // A cancel that landed while the file was moved in: the owner asked for no file, so the one just made goes.
        if (cancelled.has(job.id)) {
          await fs.rm(output.ref, { force: true });
          throw new Error('Cancelled');
        }
        if (plan.tool === 'image') output.note = `${Math.round((1 - output.bytes / input.info.bytes) * 100)}% smaller`;
        dispatch({ type: 'done', id: job.id, outputs: [output], at: Date.now() });
        return;
      }
      plan = next.plan;
      dispatch({ type: 'retry', id: job.id, plan });
    }
  } catch (err) {
    if (!cancelled.has(job.id)) dispatch({ type: 'fail', id: job.id, error: err.message, at: Date.now() });
  } finally {
    cancelled.delete(job.id);
    await fs.rm(tmp, { recursive: true, force: true });
  }
}

function checkOutput(plan, bytes) {
  if (plan.tool === 'size') return nextSizeAttempt(plan, bytes);
  if (plan.tool === 'gif') return nextGifAttempt(plan, bytes);
  return { ok: true, plan };
}

async function encodeImage(jobId, plan, input, out) {
  const bytes = await optimizeImage(new Uint8Array(await fs.readFile(input.path)), plan.format, ZLIB);
  await new Promise(resolve => setImmediate(resolve));
  if (cancelled.has(jobId)) throw new Error('Cancelled');
  if (!bytes) throw new Error('This image is already as small as it can get without changing how it looks.');
  await fs.writeFile(out, bytes);
}

async function encode(jobId, plan, input, out, tmp) {
  if (plan.tool === 'image') return encodeImage(jobId, plan, input, out);
  if (plan.tool === 'size' && plan.encoder === 'x264') {
    const passlog = path.join(tmp, 'x264');
    await runFfmpeg(jobId, ffmpegArgs(plan, input.path, out, { n: 1, log: passlog }), input.info.durationS, [0, 0.5]);
    await runFfmpeg(jobId, ffmpegArgs(plan, input.path, out, { n: 2, log: passlog }), input.info.durationS, [0.5, 1]);
  } else {
    await runFfmpeg(jobId, ffmpegArgs(plan, input.path, out), input.info.durationS, [0, 1]);
  }
}

// A cancel with no FFmpeg running (before the first pass, between the two passes) is seen here, so no new child starts.
function runFfmpeg(jobId, args, durationS, [from, to]) {
  return new Promise((resolve, reject) => {
    if (cancelled.has(jobId)) {
      reject(new Error('Cancelled'));
      return;
    }
    const child = spawn(FFMPEG, args, { stdio: ['pipe', 'pipe', 'pipe'] });
    children.set(jobId, child);
    child.stdin.on('error', () => {});
    let pending = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => {
      const lines = (pending + chunk).split('\n');
      pending = lines.pop();
      const { outTimeUs } = parseProgress(lines.join('\n'));
      if (outTimeUs !== undefined && durationS > 0) {
        dispatch({ type: 'progress', id: jobId, fraction: from + (to - from) * Math.min(1, outTimeUs / 1e6 / durationS) });
      }
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-4096); });
    child.on('error', reject);
    child.on('close', code => {
      children.delete(jobId);
      if (cancelled.has(jobId)) reject(new Error('Cancelled'));
      else if (code === 0) resolve();
      else reject(new Error(`FFmpeg couldn't finish this file: ${stderr.trim() || `exit ${code}`} ARGS ${args.join(' ')}`));
    });
  });
}

// .part: a half-copied file never takes the real name, even when the copy crosses volumes. A cancel during the copy leaves
// nothing in the folder; one before the move is caught by runJob's check just before this (no wait between the two).
async function publish(job, out, m) {
  const name = outputName(m.inputName, m.label, extOf(job.plan), n => existsSync(path.join(m.folder, n)) || path.join(m.folder, n) === m.input);
  const dest = path.join(m.folder, name);
  if (path.dirname(path.resolve(dest)) !== path.resolve(m.folder)) throw new Error('Invalid output name');
  try {
    await fs.rename(out, dest);
  } catch (err) {
    if (err.code !== 'EXDEV') throw err;
    try {
      await fs.copyFile(out, `${dest}.part`);
      if (cancelled.has(job.id)) throw new Error('Cancelled');
      await fs.rename(`${dest}.part`, dest);
    } catch (copyErr) {
      await fs.rm(`${dest}.part`, { force: true });
      throw copyErr;
    }
  }
  return { name, ref: dest, bytes: (await fs.stat(dest)).size };
}

function cancelJob(jobId) {
  const job = queue.find(j => j.id === jobId);
  if (!job || (job.state !== 'queued' && job.state !== 'running')) return;
  cancelled.add(jobId);
  dispatch({ type: 'cancel', id: jobId });
  const child = children.get(jobId);
  if (child) stopChild(child);
}

function cancelAll() {
  for (const j of queue) if (j.state === 'queued' || j.state === 'running') cancelled.add(j.id);
  dispatch({ type: 'cancel', id: 'all' });
  for (const child of children.values()) stopChild(child);
}

function stopChild(child) {
  child.stdin.write('q');
  const killer = setTimeout(() => child.kill('SIGKILL'), 3000);
  child.once('close', () => clearTimeout(killer));
}

function dispatch(event) {
  queue = reduce(queue, event);
  mediaWin?.webContents.send('media-event', { type: 'queue', jobs: queue });
}

function outputOf(jobId) {
  const ref = queue.find(j => j.id === jobId)?.outputs[0]?.ref;
  if (!ref) throw new Error('This job has no file yet.');
  return ref;
}

function requireInput(inputId) {
  const input = inputs.get(inputId);
  if (!input) throw new Error('The file changed since you picked it. Pick it again.');
  return input;
}

async function keyframeAt(file, timeS) {
  return parseKeyframe(await execText(FFPROBE, keyframeArgs(file, timeS), file), timeS);
}

function labelFor(plan, info) {
  if (plan.tool !== 'audio') return LABELS[plan.tool] ?? '';
  const audio = info.tracks.filter(t => t.kind === 'audio');
  const n = audio.findIndex(t => t.index === plan.trackIndex);
  const lang = audio[n]?.language ?? '';
  const tag = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8})*$/.test(lang) ? lang : '';
  return ['audio', n + 1, tag].filter(Boolean).join(' ');
}

function extOf(plan) {
  return { size: 'mp4', quality: 'mp4', clip: plan.ext, audio: plan.ext, gif: 'gif', convert: plan.ext, frame: plan.ext, volume: plan.ext, reverse: 'mp4', stabilize: 'mp4', image: plan.ext }[plan.tool];
}

function refusalText(r) {
  if (r.reason === 'too-long') return `This video can hold about ${Math.floor(r.maxDurationS / 60)} minutes at the lowest quality.`;
  if (r.reason === 'gave-up') return "Couldn't fit under the size after three tries.";
  if (r.reason === 'no-video') return 'This file has no video track.';
  return r.detail ?? 'This job could not be planned.';
}

function loadStats() {
  if (!stats) {
    try {
      stats = JSON.parse(readFileSync(STATS_PATH(), 'utf8'));
    } catch {
      stats = {};
    }
  }
  return stats;
}

async function recordRatio(plan, actualBytes) {
  const s = loadStats();
  const nonVideo = plan.plannedBytes - plan.plannedVideoBytes;
  const ratio = (actualBytes - nonVideo) / plan.plannedVideoBytes;
  if (!(ratio > 0)) return;
  s[plan.encoder] = [...(s[plan.encoder] ?? []), ratio].slice(-5);
  await fs.writeFile(STATS_PATH(), JSON.stringify(s));
}

function correctionFor(encoder) {
  const list = [...(loadStats()[encoder] ?? [])].sort((a, b) => a - b);
  if (!list.length) return 1;
  const mid = Math.floor(list.length / 2);
  return list.length % 2 ? list[mid] : (list[mid - 1] + list[mid]) / 2;
}

async function showOpen(options) {
  const win = BrowserWindow.getFocusedWindow();
  return win ? dialog.showOpenDialog(win, options) : dialog.showOpenDialog(options);
}

function showMessageSync(options) {
  const win = BrowserWindow.getFocusedWindow();
  return win ? dialog.showMessageBoxSync(win, options) : dialog.showMessageBoxSync(options);
}

// loudnorm's first pass prints its measurements to stderr, so this reads stderr. It decodes the whole file, so it is the job's
// child while it runs (a cancel stops it like an encode), and a job already cancelled never starts it.
function measureLoudness(jobId, file) {
  return new Promise((resolve, reject) => {
    if (cancelled.has(jobId)) {
      reject(new Error('Cancelled'));
      return;
    }
    const child = execFile(FFMPEG, loudnormMeasureArgs(file), { encoding: 'utf8', maxBuffer: 64 << 20 }, (err, _stdout, stderr) => {
      if (children.get(jobId) === child) children.delete(jobId);
      if (cancelled.has(jobId)) {
        reject(new Error('Cancelled'));
        return;
      }
      const measured = err ? undefined : parseLoudnorm(stderr);
      if (measured) resolve(measured);
      else reject(new Error("Couldn't measure this file's loudness."));
    });
    children.set(jobId, child);
  });
}

function execText(file, args, label) {
  return new Promise((resolve, reject) => {
    execFile(file, args, { encoding: 'utf8', maxBuffer: 64 << 20 }, (err, stdout, stderr) => {
      if (err) reject(new Error(`Couldn't read ${path.basename(label)}: ${stderr.trim().split('\n').pop() || err.message}`));
      else resolve(stdout);
    });
  });
}

function execBuffer(file, args, label) {
  return new Promise((resolve, reject) => {
    execFile(file, args, { encoding: 'buffer', maxBuffer: 8 << 20 }, (err, stdout) => {
      if (err) reject(new Error(`Couldn't read a frame of ${path.basename(label)}.`));
      else resolve(stdout);
    });
  });
}
