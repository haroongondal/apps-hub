import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

// probe.log is a file in Halo's own folder that keeps the last 2000 lines, and Diagnostics has a Share log button. A line
// naming the app that posted a notification, or the app in front, turns it into a timed diary of what the owner used and
// who reached them, kept on the phone and handed on whenever the log is shared. Lines carry counts and states only.

const roots = ['halo-engine', 'notch-island'].map((m) => join(import.meta.dirname, '..', '..', 'modules', m, 'android', 'src', 'main'));

function kotlinFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return kotlinFiles(path);
    return name.endsWith('.kt') ? [path] : [];
  });
}

test('no probe log line names an app', () => {
  const offenders: string[] = [];
  for (const file of roots.flatMap(kotlinFiles)) {
    readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
      if (!line.includes('ProbeLog.log(')) return;
      if (/\$\{?[\w.]*\b(pkg|foregroundPkg|packageName)\b/.test(line)) offenders.push(`${file.split('/').pop()}:${i + 1}`);
    });
  }
  assert.deepEqual(offenders, []);
});
