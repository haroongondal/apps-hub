import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// The one VACUUM (library-core tidyOnce) is started by openLibrary but never awaited there, so opening the library does not
// wait for it; its marker lives in the files folder and the free-space reading is the real one.
const src = (...p: string[]) => readFileSync(join(import.meta.dirname, '..', ...p), 'utf8');

test('openLibrary starts the tidy after the sweep without waiting for it', () => {
  const open = src('library', 'open-library.ts');
  assert.match(open, /await sweepLibrary\(lib\)[^\n]*\n\s*void tidyLibrary\(lib\)\.catch\(/);
  assert.doesNotMatch(open, /await tidyLibrary/);
});

test('the tidy keeps its marker in the files folder and reads the real free space', () => {
  const tidy = src('library', 'tidy.ts');
  assert.match(tidy, /new File\(Paths\.document, 'library_tidied'\)/);
  assert.match(tidy, /freeBytes: \(\) => Paths\.availableDiskSpace/);
  assert.match(tidy, /onStart: \(\) => set\(true\)/);
});

test('the Library tab says it is tidying while the VACUUM runs', () => {
  assert.match(readFileSync(join(import.meta.dirname, '..', '..', 'app', '(tabs)', 'library.tsx'), 'utf8'), /tidying \? <Notice tone="accent" title="Tidying your library">/);
});

test('openLibrary starts the search refold (library step 8) without waiting for it', () => {
  const open = src('library', 'open-library.ts');
  assert.match(open, /\n\s*void refoldSearch\(lib\.db\)\.catch\(/);
  assert.doesNotMatch(open, /await refoldSearch/);
});
