import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { flushOnLeave, onRemoved, removalsDone, removeItems, trackRemoval } from '../library/remove-items.ts';

function ports(fail: string[] = []) {
  const calls: string[] = [];
  return {
    calls,
    deleteItem: async (id: string) => {
      if (fail.includes(id)) throw new Error('busy');
      calls.push(`row ${id}`);
    },
    removeFiles: (id: string) => {
      calls.push(`files ${id}`);
      if (id === 'b') throw new Error('locked');
    },
    tidy: async () => void calls.push('tidy'),
  };
}

test('each item loses its row and then its files, and the leftovers are tidied once', async () => {
  const p = ports();
  assert.deepEqual(await removeItems(['a', 'b', 'c'], p), []);
  assert.deepEqual(p.calls, ['row a', 'files a', 'row b', 'files b', 'row c', 'files c', 'tidy']);
});

test('one that cannot be deleted keeps its files, does not stop the others, and is named', async () => {
  const p = ports(['a']);
  assert.deepEqual(await removeItems(['a', 'c'], p), ['a']);
  assert.deepEqual(p.calls, ['row c', 'files c', 'tidy']);
});

test('Stream deletes with Undo, says the Library loses it too, and Library deletes the same way', () => {
  const read = (f: string) => readFileSync(path.join(import.meta.dirname, '../..', f), 'utf8');
  const stream = read('app/(tabs)/index.tsx');
  assert.match(stream, /useDeferredDelete<string\[\]>/);
  assert.match(stream, /<UndoBar message=\{[^}]*from Stream and Library/);
  assert.match(read('app/(tabs)/library.tsx'), /removeStored\(\[item\.id\]\)/);
  assert.match(read('src/library/remove-stored.ts'), /pruneConcepts/);
});

test('a list that reloads waits for every delete still running, a failed one too', async () => {
  const seen: string[] = [];
  let finish = () => {};
  const first = trackRemoval(new Promise<void>((resolve) => (finish = resolve)).then(() => void seen.push('deleted')));
  const second = trackRemoval(Promise.reject(new Error('busy')));
  const reload = removalsDone().then(() => void seen.push('reloaded'));
  await assert.rejects(second, /busy/); // the caller still hears of it
  finish();
  await Promise.all([first, reload]);
  assert.deepEqual(seen, ['deleted', 'reloaded']);
});

test('both lists wait for deletes before reading, and a delete is tracked from the moment it starts', () => {
  const read = (f: string) => readFileSync(path.join(import.meta.dirname, '../..', f), 'utf8');
  assert.match(read('src/library/remove-stored.ts'), /removeStored = \(ids: readonly string\[\]\): Promise<void> => trackRemoval\(/);
  assert.match(read('src/library/use-library.ts'), /await removalsDone\(\);\s*const lib = await openLibrary\(\);/);
  assert.match(read('app/(tabs)/index.tsx'), /await removalsDone\(\);\s*const kn = await openKnowledge\(\);/);
});

test('leaving the app ends the Undo time, so swiping it away cannot bring the item back', () => {
  let change = (_: string) => {};
  let removed = false;
  let flushed = 0;
  const stop = flushOnLeave(
    { addEventListener: (_, listener) => ((change = listener), { remove: () => (removed = true) }) },
    () => flushed++,
  );
  change('active');
  assert.equal(flushed, 0);
  change('background');
  assert.equal(flushed, 1);
  stop();
  assert.equal(removed, true);
  const stream = readFileSync(path.join(import.meta.dirname, '../../app/(tabs)/index.tsx'), 'utf8');
  assert.match(stream, /flushOnLeave\(AppState, \(\) => flush\.current\(\)\)/);
});

// The first time Library opens, it mounts and loads before Stream's blur starts the delete.
test('a list that loaded just before a delete started is told to load again when it ends', async () => {
  const rows = new Set(['a', 'b']);
  const shown: string[][] = [];
  let loads: Promise<unknown> = Promise.resolve();
  const load = () => (loads = removalsDone().then(() => void shown.push([...rows])));
  const stop = onRemoved(load);
  await load();
  await trackRemoval(Promise.resolve().then(() => void rows.delete('a')));
  await loads;
  assert.deepEqual(shown.at(-1), ['b']);
  stop();
  await trackRemoval(Promise.resolve());
  assert.equal(shown.length, 2);
  const library = readFileSync(path.join(import.meta.dirname, '../library/use-library.ts'), 'utf8');
  assert.match(library, /useEffect\(\(\) => onRemoved\(\(\) => void reload\(\)\), \[reload\]\);/);
});

test('leaving the Stream tab runs the delete that is still waiting for Undo', () => {
  const stream = readFileSync(path.join(import.meta.dirname, '../../app/(tabs)/index.tsx'), 'utf8');
  assert.match(stream, /useFocusEffect\(useCallback\(\(\) => \(\) => flush\.current\(\), \[\]\)\);/);
});
