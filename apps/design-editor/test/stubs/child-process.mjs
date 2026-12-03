// FFmpeg and ffprobe stand-ins for media.js: tests set `fakeProcess.probe` (path -> ffprobe JSON) and read `fakeProcess.spawned`.
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import fs from 'node:fs';

// `onSpawn(args, finish)`, when set, decides when the child ends: finish(code, bytes) writes `bytes` (or a short file) at the
// output and closes it. Like FFmpeg, a 'q' on stdin ends a running child (exit 255).
export const fakeProcess = { probe: new Map(), spawned: [], onSpawn: null };

export function execFile(file, args, options, callback) {
  const input = args.at(-1);
  const json = fakeProcess.probe.get(input);
  queueMicrotask(() => (json ? callback(null, JSON.stringify(json), '') : callback(new Error('not probed'), '', 'not probed')));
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
