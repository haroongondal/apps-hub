import { tidyOnce, type Library } from '@apps-hub/library-core';
import { File, Paths } from 'expo-file-system';
import { useSyncExternalStore } from 'react';

// One VACUUM per install (tidyOnce): free pages left by deletes before secure_delete still hold their words. The marker
// sits in the app's files folder; with too little free space nothing is marked and the next start tries again.
const marker = () => new File(Paths.document, 'library_tidied');

let tidying = false;
const listeners = new Set<() => void>();
const set = (on: boolean) => {
  tidying = on;
  listeners.forEach((l) => l());
};

/** Started from openLibrary without awaiting, so no screen waits for it to begin; queued writes wait for it to end. */
export async function tidyLibrary(lib: Library): Promise<void> {
  try {
    await tidyOnce(lib.db, {
      isDone: () => marker().exists,
      markDone: () => marker().write(''),
      freeBytes: () => Paths.availableDiskSpace,
      onStart: () => set(true),
    });
  } finally {
    if (tidying) set(false);
  }
}

export function useTidying(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => tidying,
  );
}
