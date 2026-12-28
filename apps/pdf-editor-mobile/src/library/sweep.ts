import { orphanDirs, type Library } from '@apps-hub/library-core';
import { Directory } from 'expo-file-system';

import { entryName, exportDir, libraryRoot, pickedDir } from './paths';

export async function sweepLibrary(lib: Library): Promise<void> {
  const root = libraryRoot();
  if (root.exists) {
    for (const name of orphanDirs(root.list().map(entryName), await lib.allIds())) {
      new Directory(root, name).delete();
    }
  }
  const exports = exportDir();
  if (exports.exists) exports.delete();
}

/** Camera and gallery copies left by an app killed on the way. Call it only before the first screen: a picker still open writes here. */
export function sweepPicked(): void {
  try {
    const picked = pickedDir();
    if (picked.exists) picked.delete();
  } catch (err) {
    console.warn('Could not clear old camera copies', err);
  }
}
