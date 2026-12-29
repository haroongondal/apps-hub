export interface RemovePorts {
  deleteItem(id: string): Promise<void>;
  removeFiles(id: string): void;
  /** Once, after the rows are gone. */
  tidy(): Promise<void>;
}

let running: Promise<unknown> = Promise.resolve();

/** Notes a delete the moment it starts, so a list that loads meanwhile can wait for it. */
export function trackRemoval<T>(removal: Promise<T>): Promise<T> {
  running = Promise.allSettled([running, removal]);
  const tell = () => listeners.forEach((listener) => listener());
  void removal.then(tell, tell);
  return removal;
}

const listeners = new Set<() => void>();

/** For a list that may already have loaded when a delete started: called each time one ends. */
export function onRemoved(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export const removalsDone = async (): Promise<void> => void (await running);

/** A delete waiting for Undo runs as soon as the app is left: its timer never fires if the app is then swiped away. */
export function flushOnLeave(app: { addEventListener(type: 'change', listener: (state: string) => void): { remove(): void } }, flush: () => void): () => void {
  const sub = app.addEventListener('change', (state) => {
    if (state !== 'active') flush();
  });
  return () => sub.remove();
}

/** Deletes each item; one that fails does not stop the others. Returns the ids still there. */
export async function removeItems(ids: readonly string[], ports: RemovePorts): Promise<string[]> {
  const failed: string[] = [];
  for (const id of ids) {
    try {
      await ports.deleteItem(id);
    } catch (err) {
      console.warn('Could not delete an item', err);
      failed.push(id);
      continue;
    }
    try {
      ports.removeFiles(id);
    } catch {
      // the start-up sweep removes a directory that outlives its row
    }
  }
  await ports.tidy();
  return failed;
}
