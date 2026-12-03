// FFmpeg and ffprobe stand-ins for media.js: tests set `fakeProcess.probe` (path -> ffprobe JSON) and read `fakeProcess.spawned`.
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import fs from 'node:fs';

// `onSpawn(args, finish)`, when set, decides when the child ends: finish(code, bytes) writes `bytes` (or a short file) at the
// output and closes it. Like FFmpeg, a 'q' on stdin ends a running child (exit 255).
// `onMeasure(args, finish)`, when set, decides when a loudness measure (execFile with loudnorm) ends: finish(stderr) succeeds,
// finish(null) fails; a 'q' on stdin or a kill fails it, as FFmpeg would. `measured` lists every measure started.
export const fakeProcess = { probe: new Map(), spawned: [], onSpawn: null, onMeasure: null, measured: [] };

export function execFile(file, args, options, callback) {
  const child = new EventEmitter();
  child.stdin = new PassThrough();
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  let closed = false;
  const end = (err, stdout, stderr) => {
    if (closed) return;
    closed = true;
    callback(err, stdout, stderr);
    child.emit('close', err ? 255 : 0);
  };
  child.kill = () => queueMicrotask(() => end(new Error('killed'), '', ''));
  if (args.some(a => String(a).startsWith('loudnorm='))) {
    fakeProcess.measured.push(args);
    child.stdin.on('data', d => { if (String(d).includes('q')) setImmediate(() => end(new Error('exit 255'), '', '')); });
    const finish = stderr => end(stderr == null ? new Error('failed') : null, '', stderr ?? '');
    if (fakeProcess.onMeasure) fakeProcess.onMeasure(args, finish);
    else queueMicrotask(() => finish('{"input_i":"-30","input_tp":"-5","input_lra":"4","input_thresh":"-40","target_offset":"0.1"}'));
    return child;
  }
  const input = args.at(-1);
  const json = fakeProcess.probe.get(input);
  queueMicrotask(() => (json ? end(null, JSON.stringify(json), '') : end(new Error('not probed'), '', 'not probed')));
  return child;
}

// Writes a small output file at the last argument and exits 0, like a finished encode.
export function spawn(file, args) {
  fakeProcess.spawned.push(args);
  const child = new EventEmitter();
  child.stdin = new PassThrough();
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  child.kill = () => {};
  if (fakeProcess.onSpawn) {
    let closed = false;
    const finish = (code, bytes) => {
      if (closed) return;
      closed = true;
      const out = args.at(-1);
      if (code === 0 && out !== '/dev/null') {
        fs.writeFileSync(out, 'encoded');
        if (bytes) fs.truncateSync(out, bytes);
      }
      child.emit('close', code);
    };
    child.stdin.on('data', d => { if (String(d).includes('q')) setImmediate(() => finish(255)); });
    fakeProcess.onSpawn(args, finish);
    return child;
  }
  setImmediate(() => {
    fs.writeFileSync(args.at(-1), 'encoded');
    child.emit('close', 0);
  });
  return child;
}
