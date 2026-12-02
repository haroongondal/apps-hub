// media.js in the main process, with Electron and FFmpeg faked (stubs/). Runs under plain node --test.
import { register } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

register('./stubs/hooks.mjs', import.meta.url);
const { fake } = await import('./stubs/electron.mjs');
const { fakeProcess } = await import('./stubs/child-process.mjs');
const { registerMedia } = await import('../media.js');
registerMedia();

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'de-media-'));
const video = path.join(dir, 'holiday.mp4');
fs.writeFileSync(video, 'not really a video');
fakeProcess.probe.set(video, {
  format: { duration: '10', size: '18' },
  streams: [
    { index: 0, codec_type: 'video', codec_name: 'h264', width: 1280, height: 720, avg_frame_rate: '30/1' },
    { index: 1, codec_type: 'audio', codec_name: 'aac', channels: 2, sample_rate: '48000' },
  ],
});

const pick = async (channel, file) => {
  fake.openDialog = async () => ({ canceled: false, filePaths: [file] });
  return fake.invoke(channel);
};
const finished = async id => {
  for (let i = 0; i < 200; i++) {
    const job = (await fake.invoke('media-queue')).find(j => j.id === id);
    if (job && job.state !== 'queued' && job.state !== 'running') return job;
    await new Promise(r => setTimeout(r, 5));
  }
  throw new Error('the job never finished');
};

test('a one-pass FFmpeg job (volume) runs and lands in the picked folder', async () => {
  const [input] = await pick('media-pick', video);
  const folder = await pick('media-pick-folder', dir);
  const [id] = await fake.invoke('media-enqueue', [{ folderId: folder.id, spec: { tool: 'volume', inputId: input.id, mode: 'gain', gainDb: 3 } }]);
  const job = await finished(id);
  assert.equal(job.state, 'done', job.error);
  assert.equal(path.dirname(job.outputs[0].ref), dir);
  assert.ok(fakeProcess.spawned.at(-1).includes(video));
});

test('picking a song opens an audio-only dialog and keeps the path in the main process', async () => {
  const song = path.join(dir, 'song.m4a');
  fs.writeFileSync(song, 'not really a song');
  fakeProcess.probe.set(song, { format: { duration: '30' }, streams: [{ index: 0, codec_type: 'audio', codec_name: 'aac' }] });
  let filters;
  fake.openDialog = async options => { filters = options.filters; return { canceled: false, filePaths: [song] }; };
  const info = await fake.invoke('media-pick-song');
  assert.equal(info.name, 'song.m4a');
  assert.equal(JSON.stringify(info).includes(dir), false);
  assert.ok(filters[0].extensions.includes('m4a'));
  assert.equal(filters[0].extensions.some(e => ['mp4', 'mov', 'png'].includes(e)), false);
});
