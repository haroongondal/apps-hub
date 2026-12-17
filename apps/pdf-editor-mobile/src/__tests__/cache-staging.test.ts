import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

// A file handed to the share sheet (a CV with the owner's name, phone and address; an edited PDF) has to sit somewhere
// the share target can read, but not for ever. Only cache/export is cleared on every start (sweepLibrary), so that is the
// one place for them. The only other file at the cache root is a transcription piece, deleted as soon as it is sent.

const root = join(import.meta.dirname, '..', '..');
const ALLOWED = new Map([
  ['src/library/paths.ts', /new Directory\(Paths\.cache, 'export'\)/],
  ['src/nexus/content.ts', /new File\(Paths\.cache, `transcribe-\$\{itemId\}-\$\{i\}\.m4a`\)/],
]);

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (name === '__tests__' || name === 'node_modules') return [];
    if (statSync(path).isDirectory()) return sources(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

test('nothing but the export folder and transcription pieces is written to the cache root', () => {
  const found: string[] = [];
  for (const file of [...sources(join(root, 'src')), ...sources(join(root, 'app'))]) {
    const rel = relative(root, file);
    readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
      if (!/Paths\.cache\b|cacheDirectory\b/.test(line)) return;
      if (ALLOWED.get(rel)?.test(line)) return;
      found.push(`${rel}:${i + 1}`);
    });
  }
  assert.deepEqual(found, []);
});

test('the start-up sweep removes the export folder', () => {
  const sweep = readFileSync(join(root, 'src', 'library', 'sweep.ts'), 'utf8');
  assert.match(sweep, /const exports = exportDir\(\);\s*if \(exports\.exists\) exports\.delete\(\);/);
});
