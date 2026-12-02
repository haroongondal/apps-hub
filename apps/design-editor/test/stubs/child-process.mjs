// FFmpeg and ffprobe stand-ins for media.js: tests set `fakeProcess.probe` (path -> ffprobe JSON) and read `fakeProcess.spawned`.
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import fs from 'node:fs';

export const fakeProcess = { probe: new Map(), spawned: [] };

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
  setImmediate(() => {
    fs.writeFileSync(args.at(-1), 'encoded');
    child.emit('close', 0);
  });
  return child;
}
