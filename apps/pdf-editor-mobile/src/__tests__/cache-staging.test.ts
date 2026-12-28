import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

// A file handed to the share sheet (a CV with the owner's name, phone and address; an edited PDF) has to sit somewhere
// the share target can read, but not for ever. Only cache/export is cleared on every start (sweepLibrary), so that is the
// one place for them. The only other file at the cache root is a transcription piece, deleted as soon as it is sent.

const root = join(import.meta.dirname, '..', '..');
const ALLOWED = new Map([
  // ImagePicker: Expo's own folder for camera and gallery copies, named only so the sweep can clear what was left in it
  ['src/library/paths.ts', /new Directory\(Paths\.cache, '(export|ImagePicker)'\)/],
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

// The camera writes its photo (a signature on paper, an ID) into the picker's folder; a Nexus killed with the camera open never
// deletes it. Cleared while the app's code loads, before any screen can open the camera, so a photo just taken is never touched.
test('every start removes all camera and gallery copies, whatever their age, before any screen is there', () => {
  const sweep = readFileSync(join(root, 'src', 'library', 'sweep.ts'), 'utf8');
  assert.match(sweep, /export function sweepPicked\(\): void \{\s*try \{\s*const picked = pickedDir\(\);\s*if \(picked\.exists\) picked\.delete\(\);\s*\} catch/);
  const layout = readFileSync(join(root, 'app', '_layout.tsx'), 'utf8');
  const at = layout.search(/^sweepPicked\(\);/m);
  assert.ok(at > 0 && at < layout.indexOf('export default function RootLayout'), 'at the top level, once, not in a render or an effect that can run again');
  assert.equal(layout.match(/sweepPicked\(\)/g)?.length, 1);
});

test('the start-up sweep removes the export folder', () => {
  const sweep = readFileSync(join(root, 'src', 'library', 'sweep.ts'), 'utf8');
  assert.match(sweep, /const exports = exportDir\(\);\s*if \(exports\.exists\) exports\.delete\(\);/);
});
